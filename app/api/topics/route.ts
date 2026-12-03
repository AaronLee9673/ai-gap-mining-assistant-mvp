import { NextResponse } from "next/server";
import { RunBudget } from "@/lib/budget";
import { buildTopicMessages } from "@/lib/prompts";
import {
  SchemaError,
  isRecord,
  sanitizeEvidence,
  sanitizeGap,
  sanitizeProfile,
  validateTopics,
} from "@/lib/schema";
import type { Evidence } from "@/lib/schema";
import {
  LlmConfigError,
  LlmError,
  callJson,
  getLlmConfig,
} from "@/lib/llm";

export const runtime = "nodejs";
export const maxDuration = 120;

function jsonError(message: string, status: number, code?: string) {
  return NextResponse.json(
    { error: message, ...(code ? { code } : {}) },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const config = getLlmConfig();
  if (!config) {
    return jsonError(
      "未配置 LLM API Key，无法生成真实选题。请设置 DEEPSEEK_API_KEY 或 ANTHROPIC_AUTH_TOKEN，或使用演示模式。",
      503,
      "llm_not_configured",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("请求体必须是合法 JSON。", 400, "invalid_body");
  }
  if (!isRecord(body)) {
    return jsonError("请求体必须是 JSON 对象。", 400, "invalid_body");
  }

  let profile;
  let gap;
  let evidence: Evidence[];
  try {
    profile = sanitizeProfile(body.profile);
    gap = sanitizeGap(body.gap);
    if (!Array.isArray(body.evidence) || !body.evidence.length) {
      throw new SchemaError("evidence 必须是非空数组。");
    }
    evidence = body.evidence.map(sanitizeEvidence);
  } catch (error) {
    const message = error instanceof Error ? error.message : "请求参数不合法。";
    return jsonError(message, 400, "invalid_request");
  }

  const evidenceById = new Map(evidence.map((entry) => [entry.evidence_id, entry]));
  const allowedIds = gap.evidence_ids.filter((id) => evidenceById.has(id));
  if (!allowedIds.length) {
    return jsonError("请求中没有包含该缺口可用的已验证证据。", 400, "missing_evidence");
  }
  const gapForPrompt = {
    ...gap,
    evidence_ids: allowedIds,
    paper_ids: Array.from(
      new Set(
        allowedIds
          .map((id) => evidenceById.get(id)?.paper_id)
          .filter((paperId): paperId is string => Boolean(paperId)),
      ),
    ),
  };

  try {
    const budget = new RunBudget();
    const result = await callJson(
      buildTopicMessages({
        profile,
        gap: gapForPrompt,
        evidence: allowedIds.map((id) => {
          const entry = evidenceById.get(id)!;
          return {
            evidence_id: entry.evidence_id,
            paper_id: entry.paper_id,
            paper_title: entry.paper_id,
            quote: entry.quote,
            claim: entry.claim,
            section: entry.section,
            support: entry.support,
          };
        }),
      }),
      (value) =>
        validateTopics(value, {
          gap: gapForPrompt,
          profile,
          evidenceById,
          paperById: new Map(),
        }),
      "topics",
      budget,
    );
    const sortedTopics = [...result.data].sort(
      (left, right) => right.rank_score - left.rank_score,
    );
    console.info(
      JSON.stringify({
        scope: "topics",
        event: "topics_generated",
        gap_id: gap.gap_id,
        topic_count: sortedTopics.length,
        model: result.model,
        attempts: result.attempts,
        tokens: result.usage,
        budget: budget.snapshot(),
      }),
    );
    return NextResponse.json(sortedTopics, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-Model": result.model,
      },
    });
  } catch (error) {
    if (error instanceof LlmConfigError) {
      return jsonError(error.message, 503, error.code);
    }
    if (error instanceof LlmError) {
      const status = error.status === 429 ? 429 : error.status === 504 ? 504 : 502;
      return jsonError(error.message, status, error.code);
    }
    if (error instanceof SchemaError) {
      return jsonError(`选题结果未通过结构校验：${error.message}`, 502, "schema_invalid");
    }
    console.error(
      JSON.stringify({
        scope: "topics",
        event: "topics_failed",
        gap_id: gap.gap_id,
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      }),
    );
    return jsonError("选题生成失败，请稍后重试。", 502, "topics_failed");
  }
}
