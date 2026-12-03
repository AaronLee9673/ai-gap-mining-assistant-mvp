import { SchemaError } from "./schema";
import type { PromptMessage } from "./prompts";

export interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export interface LlmUsage {
  input: number;
  output: number;
  total: number;
}

export interface JsonCallResult<T> {
  data: T;
  usage: LlmUsage;
  model: string;
  attempts: number;
}

export interface LlmBudgetLike {
  beforeCall(messages: PromptMessage[]): void;
  record(usage: LlmUsage): void;
}

export class LlmConfigError extends Error {
  readonly code = "llm_not_configured";

  constructor(message = "未配置 LLM API Key，真实分析不可用；演示模式不需要 Key。") {
    super(message);
    this.name = "LlmConfigError";
  }
}

export class LlmError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(message: string, options: { status?: number; code?: string; retryable?: boolean } = {}) {
    super(message);
    this.name = "LlmError";
    this.status = options.status ?? 502;
    this.code = options.code ?? "llm_error";
    this.retryable = options.retryable ?? false;
  }
}

function normalizeBaseUrl(raw: string): string {
  let base = raw.trim();
  if (!base) return "https://api.deepseek.com";
  base = base.replace(/\/+$/, "");
  base = base.replace(/\/anthropic$/i, "");
  base = base.replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(base)) return base;
  return `${base}/chat/completions`;
}

export function getLlmConfig(): LlmConfig | null {
  const apiKey = (process.env.DEEPSEEK_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || "").trim();
  if (!apiKey) return null;
  const base = process.env.DEEPSEEK_BASE_URL || process.env.ANTHROPIC_BASE_URL || "https://api.deepseek.com";
  const configuredTimeout = Number(process.env.DEEPSEEK_TIMEOUT_MS || "");
  return {
    apiKey,
    baseUrl: normalizeBaseUrl(base),
    model: (process.env.DEEPSEEK_MODEL || "deepseek-flash").trim(),
    timeoutMs:
      Number.isFinite(configuredTimeout) && configuredTimeout >= 5000
        ? configuredTimeout
        : 90000,
  };
}

export function getLlmConfigOrThrow(): LlmConfig {
  const config = getLlmConfig();
  if (!config) throw new LlmConfigError();
  return config;
}

function extractJsonText(content: string): unknown {
  let text = content.trim();
  if (!text) throw new LlmError("LLM 返回了空内容。", { code: "empty_output" });
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new LlmError("LLM 输出不是合法 JSON。", { code: "invalid_json" });
  }
}

function usageFrom(raw: unknown): LlmUsage {
  if (typeof raw !== "object" || raw === null) {
    return { input: 0, output: 0, total: 0 };
  }
  const record = raw as Record<string, unknown>;
  const input = typeof record.prompt_tokens === "number" ? record.prompt_tokens : 0;
  const output = typeof record.completion_tokens === "number" ? record.completion_tokens : 0;
  const total = typeof record.total_tokens === "number" ? record.total_tokens : input + output;
  return { input, output, total };
}

async function chatCompletion(
  config: LlmConfig,
  messages: PromptMessage[],
): Promise<{ content: string; usage: LlmUsage }> {
  let response: Response;
  try {
    response = await fetch(config.baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
        "User-Agent": "ai-gap-miner-mvp/0.4",
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: 0.2,
        stream: false,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (/abort|timeout/i.test(name)) {
      throw new LlmError("LLM 请求超时，请稍后重试或使用演示模式。", {
        status: 504,
        code: "llm_timeout",
        retryable: true,
      });
    }
    throw new LlmError("无法连接 LLM 服务，请检查网络或服务地址配置。", {
      status: 502,
      code: "llm_network",
      retryable: true,
    });
  }

  if (!response.ok) {
    const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
    const statusHint =
      response.status === 401 || response.status === 403
        ? "鉴权失败，请检查 DEEPSEEK_API_KEY/ANTHROPIC_AUTH_TOKEN 是否有效。"
        : response.status === 429
          ? "LLM 服务限流，请稍后重试。"
          : response.status >= 500
            ? "LLM 服务暂时不可用，请稍后重试。"
            : "LLM 请求被拒绝，请检查模型名与服务地址。";
    throw new LlmError(`LLM 服务返回 ${response.status}。${statusHint}`, {
      status: response.status === 429 ? 429 : 502,
      code: `llm_http_${response.status}`,
      retryable,
    });
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new LlmError("LLM 服务返回了无法解析的响应。", {
      status: 502,
      code: "llm_bad_response",
    });
  }
  if (typeof payload !== "object" || payload === null) {
    throw new LlmError("LLM 服务响应格式异常。", { code: "llm_bad_response" });
  }
  const record = payload as Record<string, unknown>;
  const choices = record.choices;
  if (!Array.isArray(choices) || !choices.length) {
    throw new LlmError("LLM 服务响应缺少 choices。", { code: "llm_bad_response" });
  }
  const first = choices[0];
  const message =
    typeof first === "object" && first !== null
      ? (first as Record<string, unknown>).message
      : null;
  const content =
    typeof message === "object" && message !== null
      ? (message as Record<string, unknown>).content
      : null;
  if (typeof content !== "string" || !content.trim()) {
    throw new LlmError("LLM 没有返回文本内容。", { code: "llm_empty_content" });
  }
  return { content, usage: usageFrom(record.usage) };
}

/**
 * Calls the OpenAI-compatible endpoint and validates JSON. A schema/JSON
 * failure gets exactly one corrective retry. API key values are never logged
 * or included in thrown messages.
 */
export async function callJson<T>(
  messages: PromptMessage[],
  validate: (value: unknown) => T,
  scope: string,
  budget?: LlmBudgetLike,
): Promise<JsonCallResult<T>> {
  const config = getLlmConfigOrThrow();
  let usage: LlmUsage = { input: 0, output: 0, total: 0 };
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const startedAt = Date.now();
    try {
      budget?.beforeCall(messages);
      const result = await chatCompletion(config, messages);
      budget?.record(result.usage);
      usage = {
        input: usage.input + result.usage.input,
        output: usage.output + result.usage.output,
        total: usage.total + result.usage.total,
      };
      const parsed = extractJsonText(result.content);
      const data = validate(parsed);
      console.info(
        JSON.stringify({
          scope,
          event: "llm_json_ok",
          model: config.model,
          attempt,
          duration_ms: Date.now() - startedAt,
          tokens: result.usage,
        }),
      );
      return { data, usage, model: config.model, attempts: attempt };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      const isSchemaFailure = error instanceof SchemaError;
      const isJsonFailure = error instanceof LlmError && error.code === "invalid_json";
      const retryableApiFailure = error instanceof LlmError && error.retryable;
      console.warn(
        JSON.stringify({
          scope,
          event: "llm_attempt_failed",
          model: config.model,
          attempt,
          duration_ms: Date.now() - startedAt,
          code: error instanceof LlmError ? error.code : isSchemaFailure ? "schema_invalid" : "unknown",
        }),
      );
      if (attempt === 2 || (!isSchemaFailure && !isJsonFailure && !retryableApiFailure)) {
        break;
      }
      if (!isSchemaFailure && !isJsonFailure) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      messages = [
        ...messages,
        {
          role: "assistant",
          content: "上一次输出未通过校验，正在按严格 JSON schema 修正。",
        },
        {
          role: "user",
          content: `上一次输出未通过校验：${(error.message || "未知错误").slice(
            0,
            500,
          )}。请重新输出，确保是单个合法 JSON 对象、字段完整、枚举值合法，不要 Markdown 或额外文字。`,
        },
      ];
    }
  }

  if (lastError instanceof LlmError) throw lastError;
  if (lastError instanceof SchemaError) {
    throw new LlmError(`LLM 输出未通过结构校验：${lastError.message}`, {
      status: 502,
      code: "schema_invalid",
    });
  }
  throw new LlmError("LLM 分析未完成，请稍后重试。", { code: "llm_failed" });
}
