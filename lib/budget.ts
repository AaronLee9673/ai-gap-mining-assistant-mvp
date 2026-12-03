import { LlmError } from "./llm";
import type { LlmUsage } from "./llm";
import type { PromptMessage } from "./prompts";

export interface BudgetConfig {
  maxCostCnyPerRun: number;
  maxCostCnyPerDay: number;
  maxTokensPerRun: number;
  maxTokensPerDay: number;
  pricingConfigured: boolean;
  inputPricePerM: number | null;
  outputPricePerM: number | null;
}

export interface BudgetUsageSnapshot {
  input: number;
  output: number;
  total: number;
}

export interface BudgetSnapshot {
  pricingConfigured: boolean;
  maxCostCnyPerRun: number;
  maxCostCnyPerDay: number;
  maxTokensPerRun: number;
  maxTokensPerDay: number;
  runCostCny: number | null;
  dailyCostCny: number | null;
  runTokens: number;
  dailyTokens: number;
}

export class BudgetExceededError extends LlmError {
  readonly budgetReason: "run_cost" | "daily_cost" | "run_tokens" | "daily_tokens";

  constructor(
    message: string,
    reason: BudgetExceededError["budgetReason"],
  ) {
    super(message, { status: 429, code: "budget_exceeded", retryable: false });
    this.name = "BudgetExceededError";
    this.budgetReason = reason;
  }
}

function parseNonNegative(raw: string | undefined, fallback: number): number {
  if (raw == null || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function parseOptionalNonNegative(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function getBudgetConfig(): BudgetConfig {
  const inputPricePerM = parseOptionalNonNegative(process.env.DEEPSEEK_INPUT_PRICE_PER_M);
  const outputPricePerM = parseOptionalNonNegative(process.env.DEEPSEEK_OUTPUT_PRICE_PER_M);
  return {
    maxCostCnyPerRun: parseNonNegative(
      process.env.DEEPSEEK_MAX_COST_CNY_PER_RUN,
      10,
    ),
    maxCostCnyPerDay: parseNonNegative(
      process.env.DEEPSEEK_MAX_COST_CNY_PER_DAY,
      30,
    ),
    // Conservative fallback used only when prices are unavailable.
    maxTokensPerRun: parseNonNegative(
      process.env.DEEPSEEK_MAX_TOKENS_PER_RUN,
      120_000,
    ),
    maxTokensPerDay: parseNonNegative(
      process.env.DEEPSEEK_MAX_TOKENS_PER_DAY,
      360_000,
    ),
    pricingConfigured: inputPricePerM != null && outputPricePerM != null,
    inputPricePerM,
    outputPricePerM,
  };
}

export function costFromUsage(usage: LlmUsage, config: BudgetConfig): number | null {
  if (!config.pricingConfigured) return null;
  const inputPrice = config.inputPricePerM ?? 0;
  const outputPrice = config.outputPricePerM ?? 0;
  return (
    (usage.input / 1_000_000) * inputPrice +
    (usage.output / 1_000_000) * outputPrice
  );
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

interface DailySpend {
  date: string;
  costCny: number;
  tokens: number;
}

// Next.js may compile each route into a separate module graph. Store the
// daily counter on globalThis so analyze/topics requests share one in-memory
// counter within the same Node process.
const DAILY_STATE_KEY = "__aiGapMinerDailyBudgetV1";
const globalState = globalThis as unknown as Record<string, unknown>;

function currentDailySpend(): DailySpend {
  const today = todayUtc();
  const existing = globalState[DAILY_STATE_KEY] as DailySpend | undefined;
  if (!existing || existing.date !== today) {
    const fresh: DailySpend = { date: today, costCny: 0, tokens: 0 };
    globalState[DAILY_STATE_KEY] = fresh;
    return fresh;
  }
  return existing;
}

function formatCny(value: number): string {
  return `¥${value.toFixed(4)}`;
}

function estimatePromptTokens(messages: PromptMessage[]): number {
  const chars = messages.reduce((total, message) => total + message.content.length, 0);
  return Math.max(1, Math.ceil(chars / 2));
}

export class RunBudget {
  readonly config: BudgetConfig;
  private runCostCny = 0;
  private runTokens = 0;
  private runInputTokens = 0;
  private runOutputTokens = 0;

  constructor(config: BudgetConfig = getBudgetConfig()) {
    this.config = config;
  }

  private budgetMessage(reason: BudgetExceededError["budgetReason"], phase: "before" | "after"): string {
    const when = phase === "before" ? "预计下一次 LLM 调用将超过" : "本次 LLM 调用后已超过";
    const dailySpend = currentDailySpend();
    if (reason === "run_cost") {
      return `${when}单次运行预算上限。本次已花费约 ${formatCny(this.runCostCny)}，单次上限 ${formatCny(
        this.config.maxCostCnyPerRun,
      )}。已停止后续 LLM 调用；请减少文献数量，或调整 DEEPSEEK_MAX_COST_CNY_PER_RUN。`;
    }
    if (reason === "daily_cost") {
      return `${when}每日预算上限。今日已累计约 ${formatCny(dailySpend.costCny)}，日上限 ${formatCny(
        this.config.maxCostCnyPerDay,
      )}。已停止 LLM 调用；请明日再试，或调整 DEEPSEEK_MAX_COST_CNY_PER_DAY。`;
    }
    if (reason === "run_tokens") {
      return `${when}未配置价格时可用的保守 token 上限。本次已使用 ${this.runTokens} tokens，单次上限 ${this.config.maxTokensPerRun}。成本无法计算（未同时设置 DEEPSEEK_INPUT_PRICE_PER_M 与 DEEPSEEK_OUTPUT_PRICE_PER_M）；请调整文献数量或 DEEPSEEK_MAX_TOKENS_PER_RUN。`;
    }
    return `${when}未配置价格时可用的保守每日 token 上限。今日已使用 ${dailySpend.tokens} tokens，日上限 ${this.config.maxTokensPerDay}。成本无法计算；请明日再试或调整 DEEPSEEK_MAX_TOKENS_PER_DAY。`;
  }

  beforeCall(messages: PromptMessage[]): void {
    const dailySpend = currentDailySpend();
    const estimatedTokens = estimatePromptTokens(messages);
    if (this.config.pricingConfigured) {
      const inputPrice = this.config.inputPricePerM ?? 0;
      const estimatedCost = (estimatedTokens / 1_000_000) * inputPrice;
      if (this.runCostCny + estimatedCost > this.config.maxCostCnyPerRun) {
        throw new BudgetExceededError(this.budgetMessage("run_cost", "before"), "run_cost");
      }
      if (dailySpend.costCny + estimatedCost > this.config.maxCostCnyPerDay) {
        throw new BudgetExceededError(this.budgetMessage("daily_cost", "before"), "daily_cost");
      }
      return;
    }
    if (this.runTokens + estimatedTokens > this.config.maxTokensPerRun) {
      throw new BudgetExceededError(this.budgetMessage("run_tokens", "before"), "run_tokens");
    }
    if (dailySpend.tokens + estimatedTokens > this.config.maxTokensPerDay) {
      throw new BudgetExceededError(this.budgetMessage("daily_tokens", "before"), "daily_tokens");
    }
  }

  record(usage: LlmUsage): void {
    const dailySpend = currentDailySpend();
    const total = Math.max(usage.total, usage.input + usage.output);
    this.runInputTokens += usage.input;
    this.runOutputTokens += usage.output;
    this.runTokens += total;
    dailySpend.tokens += total;

    if (this.config.pricingConfigured) {
      const cost = costFromUsage(usage, this.config) ?? 0;
      this.runCostCny += cost;
      dailySpend.costCny += cost;
      if (this.runCostCny > this.config.maxCostCnyPerRun) {
        throw new BudgetExceededError(this.budgetMessage("run_cost", "after"), "run_cost");
      }
      if (dailySpend.costCny > this.config.maxCostCnyPerDay) {
        throw new BudgetExceededError(this.budgetMessage("daily_cost", "after"), "daily_cost");
      }
      return;
    }

    if (this.runTokens > this.config.maxTokensPerRun) {
      throw new BudgetExceededError(this.budgetMessage("run_tokens", "after"), "run_tokens");
    }
    if (dailySpend.tokens > this.config.maxTokensPerDay) {
      throw new BudgetExceededError(this.budgetMessage("daily_tokens", "after"), "daily_tokens");
    }
  }

  usageSnapshot(): BudgetUsageSnapshot {
    return {
      input: this.runInputTokens,
      output: this.runOutputTokens,
      total: this.runTokens,
    };
  }

  snapshot(): BudgetSnapshot {
    const dailySpend = currentDailySpend();
    return {
      pricingConfigured: this.config.pricingConfigured,
      maxCostCnyPerRun: this.config.maxCostCnyPerRun,
      maxCostCnyPerDay: this.config.maxCostCnyPerDay,
      maxTokensPerRun: this.config.maxTokensPerRun,
      maxTokensPerDay: this.config.maxTokensPerDay,
      runCostCny: this.config.pricingConfigured ? this.runCostCny : null,
      dailyCostCny: this.config.pricingConfigured ? dailySpend.costCny : null,
      runTokens: this.runTokens,
      dailyTokens: dailySpend.tokens,
    };
  }
}
