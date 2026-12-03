import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { BudgetExceededError, RunBudget } from "@/lib/budget";
import { loadDemo58UploadRun } from "@/lib/demo";
import { EvidenceMatcher, dedupeEvidence } from "@/lib/evidence";
import type { PdfPageText } from "@/lib/evidence";
import { LlmConfigError, LlmError, callJson, getLlmConfig } from "@/lib/llm";
import { PdfParseError, parsePdfFile } from "@/lib/pdf";
import type { ParsedPdf } from "@/lib/pdf";
import { buildExtractionMessages, buildGapMessages } from "@/lib/prompts";
import type { GapPromptEvidence, GapPromptPaper } from "@/lib/prompts";
import {
  PROMPT_VERSION,
  SCHEMA_VERSION,
  SchemaError,
  normalizeExtraction,
  sanitizeProfile,
  validateGaps,
} from "@/lib/schema";
import type {
  AnalysisRun,
  Evidence,
  FileRecord,
  Gap,
  Paper,
  ResearchProfile,
  RunError,
} from "@/lib/schema";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const REAL_MAX_FILES = 10;
const MAX_FILES = 100;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 250 * 1024 * 1024;

interface ParsedWork {
  ordinal: number;
  fileIndex: number;
  paper: Paper;
  pages: PdfPageText[];
  fallbackTitle: string;
}

function noStore<T>(data: T, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

function errorBody(message: string, code: string, extra: Record<string, unknown> = {}) {
  return { error: message, code, ...extra };
}

type ProfileParseResult =
  | { ok: true; profile: ResearchProfile }
  | { ok: false; error: string; code: "missing_profile" | "invalid_profile" };

function profileFromForm(formData: FormData): ProfileParseResult {
  const rawProfile = formData.get("profile");
  if (typeof rawProfile !== "string" || !rawProfile.trim()) {
    return { ok: false, error: "缺少 profile 字段。", code: "missing_profile" };
  }
  try {
    const parsedProfile: unknown = JSON.parse(rawProfile);
    return {
      ok: true,
      profile: sanitizeProfile(parsedProfile, `p_${randomUUID()}`),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "研究画像不合法。";
    return {
      ok: false,
      error: `研究画像校验失败：${message}`,
      code: "invalid_profile",
    };
  }
}

function isPdfFile(file: File): boolean {
  const hasPdfExtension = /\.pdf$/i.test(file.name);
  const mime = (file.type || "").toLowerCase();
  return (
    hasPdfExtension &&
    (!mime || mime === "application/pdf" || mime === "application/octet-stream")
  );
}

function displayBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function makePaper(ordinal: number, parsed: ParsedPdf): Paper {
  return {
    paper_id: `paper_${ordinal}`,
    file_name: parsed.fileName,
    title: parsed.title,
    authors: parsed.authors,
    year: parsed.year,
    language: parsed.language,
    parse_status: parsed.textQuality === "good" ? "parsed" : "partial",
    text_quality: parsed.textQuality,
    page_count: parsed.pageCount,
    sections: parsed.sections,
    research_question: "未抽取",
    method: "未抽取",
    data: "未抽取",
    findings: "未抽取",
    limitations: "未抽取",
    future_work: "未抽取",
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const runners = Array.from(
    { length: Math.min(concurrency, Math.max(1, items.length)) },
    async () => {
      while (true) {
        const current = nextIndex;
        nextIndex += 1;
        if (current >= items.length) return;
        results[current] = await worker(items[current], current);
      }
    },
  );
  await Promise.all(runners);
  return results;
}

function countUniqueTypes(gaps: Gap[]): number {
  return new Set(gaps.map((gap) => gap.type)).size;
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const createdAt = new Date().toISOString();
  const config = getLlmConfig();

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    if (!config) {
      return noStore(
        errorBody(
          "未配置 LLM API Key，无法进行真实分析。请设置 DEEPSEEK_API_KEY 或 ANTHROPIC_AUTH_TOKEN；演示模式不需要 Key。",
          "llm_not_configured",
        ),
        503,
      );
    }
    return noStore(errorBody("无法读取上传表单，请重试。", "invalid_form"), 400);
  }

  const allFileValues = [...formData.getAll("files"), ...formData.getAll("files[]")];
  const files = allFileValues.filter((value): value is File => value instanceof File);
  if (!files.length) {
    if (!config) {
      return noStore(
        errorBody(
          "未配置 LLM API Key，无法进行真实分析。请设置 DEEPSEEK_API_KEY 或 ANTHROPIC_AUTH_TOKEN；演示模式不需要 Key。",
          "llm_not_configured",
        ),
        503,
      );
    }
    return noStore(errorBody("至少需要上传 1 个 PDF 文件。", "missing_files"), 400);
  }

  if (files.length > MAX_FILES) {
    return noStore(
      errorBody(
        `单次最多上传 ${MAX_FILES} 个文件，本次收到 ${files.length} 个。请减少文件数；1–10 篇真实解析，11–58 篇使用上传清单/缓存。`,
        "too_many_files",
        {
          received: files.length,
          max_files: MAX_FILES,
          real_max_files: REAL_MAX_FILES,
        },
      ),
      413,
    );
  }

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > MAX_TOTAL_BYTES) {
    return noStore(
      errorBody(
        `本次上传共 ${displayBytes(totalBytes)}，超过 250 MB 限制。请分批上传。`,
        "payload_too_large",
      ),
      413,
    );
  }

  // 11–100 uploads never touch PDF parsing or the LLM: return the verified
  // demo-58 cache with the user's filenames, explicitly cache-only.
  if (files.length > REAL_MAX_FILES) {
    const parsedProfile = profileFromForm(formData);
    if (!parsedProfile.ok) {
      return noStore(errorBody(parsedProfile.error, parsedProfile.code), 400);
    }
    try {
      const run = await loadDemo58UploadRun(
        files.map((file) => ({ name: file.name, size: file.size })),
        parsedProfile.profile,
      );
      console.info(
        JSON.stringify({
          scope: "analyze",
          event: "upload_cache_completed",
          run_id: run.run_id,
          files: files.length,
          parsed: 0,
          evidence: run.evidence.length,
          gaps: run.gaps.length,
          mode: run.mode,
        }),
      );
      return noStore(run, 200, { "X-Run-Mode": "upload-cache" });
    } catch (error) {
      console.error(
        JSON.stringify({
          scope: "analyze",
          event: "upload_cache_failed",
          files: files.length,
          message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
        }),
      );
      return noStore(
        errorBody("58 篇上传缓存加载失败，请稍后重试。", "upload_cache_failed"),
        500,
      );
    }
  }

  if (!config) {
    return noStore(
      errorBody(
        "未配置 LLM API Key，无法进行真实分析。请设置 DEEPSEEK_API_KEY 或 ANTHROPIC_AUTH_TOKEN；演示模式不需要 Key。",
        "llm_not_configured",
      ),
      503,
    );
  }

  const parsedProfile = profileFromForm(formData);
  if (!parsedProfile.ok) {
    return noStore(errorBody(parsedProfile.error, parsedProfile.code), 400);
  }
  const profile = parsedProfile.profile;
  const budget = new RunBudget();

  const fileRecords: FileRecord[] = files.map((file, index) => ({
    file_id: `file_${index + 1}`,
    name: file.name,
    size: file.size,
    status: "selected",
    meta: `${displayBytes(file.size)} · 待解析`,
  }));
  const errors: RunError[] = [];
  const parsedWorks: ParsedWork[] = [];
  const pagesByPaper = new Map<string, PdfPageText[]>();
  const seenHashes = new Map<string, string>();
  const corpusParts: string[] = [];

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const record = fileRecords[index];
    if (!isPdfFile(file)) {
      record.status = "failed";
      record.error = "不是 PDF 文件：需要 .pdf 扩展名与 PDF MIME 类型。";
      record.meta = `${displayBytes(file.size)} · 已拒绝`;
      errors.push({ scope: "upload", file_name: file.name, message: record.error });
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      record.status = "failed";
      record.error = `单个文件超过 50 MB（${displayBytes(file.size)}）。`;
      record.meta = `${displayBytes(file.size)} · 已拒绝`;
      errors.push({ scope: "upload", file_name: file.name, message: record.error });
      continue;
    }

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      record.status = "failed";
      record.error = "无法读取文件内容。";
      errors.push({ scope: "upload", file_name: file.name, message: record.error });
      continue;
    }
    const hash = createHash("sha256").update(bytes).digest("hex");
    corpusParts.push(`${file.name}:${hash}`);
    const duplicateOf = seenHashes.get(hash);
    if (duplicateOf) {
      record.status = "failed";
      record.error = `与已上传的「${duplicateOf}」内容重复，已跳过。`;
      record.meta = `${displayBytes(file.size)} · 重复文件`;
      errors.push({ scope: "upload", file_name: file.name, message: record.error });
      continue;
    }
    seenHashes.set(hash, file.name);

    try {
      const parsed = await parsePdfFile(file.name, bytes);
      const ordinal = parsedWorks.length + 1;
      const paper = makePaper(ordinal, parsed);
      parsedWorks.push({
        ordinal,
        fileIndex: index,
        paper,
        pages: parsed.pages,
        fallbackTitle: parsed.title,
      });
      pagesByPaper.set(paper.paper_id, parsed.pages);
      record.status = parsed.textQuality === "good" ? "parsed" : "partial";
      record.page_count = parsed.pageCount;
      record.meta = `${displayBytes(file.size)} · ${parsed.pageCount} 页 · 文本质量 ${parsed.textQuality}`;
      if (parsed.warning) record.error = parsed.warning;
    } catch (error) {
      const message =
        error instanceof PdfParseError
          ? error.message
          : "PDF 解析失败，请确认文件是文本型 PDF。";
      record.status = "failed";
      record.error = message;
      record.meta = `${displayBytes(file.size)} · 解析失败`;
      errors.push({ scope: "parse", file_name: file.name, message });
    }
  }

  if (!parsedWorks.length) {
    return noStore(
      errorBody(
        "所有 PDF 均解析失败，无法生成有证据的缺口。请换用文本型 PDF，或使用演示模式。",
        "all_pdfs_failed",
        { files: fileRecords, errors },
      ),
      422,
    );
  }

  const evidenceMatcher = new EvidenceMatcher(pagesByPaper);
  const allEvidence: Evidence[] = [];
  let extractionSuccesses = 0;
  let firstExtractionError: Error | null = null;
  let budgetAbort: BudgetExceededError | null = null;
  const extractionErrors: RunError[] = [];

  await mapWithConcurrency(parsedWorks, 3, async (work) => {
    if (budgetAbort) return;
    const { paper, pages } = work;
    try {
      const result = await callJson(
        buildExtractionMessages({
          fileName: paper.file_name,
          title: work.fallbackTitle,
          pageCount: paper.page_count,
          pages,
        }),
        normalizeExtraction,
        `extract:${paper.paper_id}`,
        budget,
      );
      const extraction = result.data;
      extractionSuccesses += 1;

      paper.title = extraction.title || work.fallbackTitle || paper.file_name;
      paper.authors = extraction.authors.length ? extraction.authors : paper.authors;
      paper.year = extraction.year ?? paper.year;
      paper.language =
        extraction.language === "unknown" ? paper.language : extraction.language;
      paper.research_question = extraction.research_question;
      paper.method = extraction.method;
      paper.data = extraction.data;
      paper.findings = extraction.findings;
      paper.limitations = extraction.limitations;
      paper.future_work = extraction.future_work;
      paper.extraction_error = undefined;
      if (paper.text_quality !== "good") paper.parse_status = "partial";

      let acceptedForPaper = 0;
      const seenQuotes = new Set<string>();
      for (const candidate of extraction.evidence) {
        if (acceptedForPaper >= 8) break;
        const match = evidenceMatcher.match(
          paper.paper_id,
          candidate.quote,
          candidate.pdf_page,
        );
        if (!match) continue;
        const dedupeKey = match.locator.quote.replace(/\s+/g, "").toLowerCase();
        if (seenQuotes.has(dedupeKey)) continue;
        seenQuotes.add(dedupeKey);
        acceptedForPaper += 1;
        allEvidence.push({
          evidence_id: `ev_${work.ordinal}_${acceptedForPaper}`,
          paper_id: paper.paper_id,
          section: candidate.section,
          locator: match.locator,
          quote: match.locator.quote,
          claim: candidate.claim,
          support: candidate.support,
          validator_result: "exact_match",
          page_verified: match.pageVerified,
        });
      }

      const fileRecord = fileRecords[work.fileIndex];
      if (fileRecord) {
        const dropped = extraction.evidence.length - acceptedForPaper;
        if (acceptedForPaper === 0) {
          fileRecord.status = "partial";
          fileRecord.error = "未找到可通过原文精确匹配的引用；该篇不参与缺口证据。";
        } else {
          fileRecord.status =
            paper.text_quality === "good" && !fileRecord.error ? "parsed" : "partial";
          fileRecord.meta = `${displayBytes(fileRecord.size ?? 0)} · ${paper.page_count} 页 · 证据 ${acceptedForPaper} 条${dropped > 0 ? `（丢弃 ${dropped} 条未匹配引用）` : ""}`;
        }
      }
      if (acceptedForPaper === 0) {
        paper.extraction_error = "未找到可通过原文精确匹配的引用。";
      }
    } catch (error) {
      if (error instanceof BudgetExceededError) {
        if (!budgetAbort) budgetAbort = error;
        return;
      }
      const message = error instanceof Error ? error.message : "字段抽取失败。";
      if (!firstExtractionError) {
        firstExtractionError = error instanceof Error ? error : new Error(message);
      }
      extractionErrors.push({ scope: "extract", file_name: paper.file_name, message });
      paper.extraction_error = message;
      paper.parse_status = "partial";
      const fileRecord = fileRecords[work.fileIndex];
      if (fileRecord) {
        fileRecord.status = "partial";
        fileRecord.error = `字段抽取失败：${message}`;
      }
    }
  });

  errors.push(...extractionErrors);

  const extractionBudgetError = budgetAbort as BudgetExceededError | null;
  if (extractionBudgetError) {
    return noStore(
      errorBody(extractionBudgetError.message, extractionBudgetError.code, {
        budget: budget.snapshot(),
        files: fileRecords,
        errors: extractionErrors,
      }),
      429,
    );
  }

  if (extractionSuccesses === 0) {
    const first = firstExtractionError as Error | null;
    if (first instanceof LlmConfigError) {
      return noStore(errorBody(first.message, first.code), 503);
    }
    const message =
      first instanceof LlmError
        ? first.message
        : "LLM 字段抽取全部失败，请检查 API 配置或稍后重试。演示模式不需要 API Key。";
    const status =
      first instanceof LlmError && first.status === 429
        ? 429
        : first instanceof LlmError && first.status === 504
          ? 504
          : 502;
    return noStore(
      errorBody(message, "extraction_failed", {
        files: fileRecords,
        errors: extractionErrors,
      }),
      status,
    );
  }

  const dedupedEvidence = dedupeEvidence(allEvidence);
  const evidenceById = new Map(dedupedEvidence.map((entry) => [entry.evidence_id, entry]));
  const paperById = new Map(parsedWorks.map((work) => [work.paper.paper_id, work.paper]));
  let gaps: Gap[] = [];
  let gapGenerationFailed: Error | null = null;

  if (dedupedEvidence.length) {
    const evidenceForPrompt: GapPromptEvidence[] = dedupedEvidence
      .slice(0, 50)
      .map((entry) => ({
        evidence_id: entry.evidence_id,
        paper_id: entry.paper_id,
        paper_title: paperById.get(entry.paper_id)?.title ?? entry.paper_id,
        quote: entry.quote,
        claim: entry.claim,
        section: entry.section,
        support: entry.support,
      }));
    const papersForPrompt: GapPromptPaper[] = parsedWorks.map((work) => ({
      paper_id: work.paper.paper_id,
      title: work.paper.title,
      year: work.paper.year,
      research_question: work.paper.research_question.slice(0, 800),
      method: work.paper.method.slice(0, 800),
      findings: work.paper.findings.slice(0, 900),
      limitations: work.paper.limitations.slice(0, 900),
      future_work: work.paper.future_work.slice(0, 600),
    }));
    try {
      const result = await callJson(
        buildGapMessages({
          profile,
          papers: papersForPrompt,
          evidence: evidenceForPrompt,
        }),
        (value) =>
          validateGaps(value, {
            evidenceById,
            profile,
            paperById,
          }),
        "gaps",
        budget,
      );
      gaps = result.data;
    } catch (error) {
      gapGenerationFailed =
        error instanceof Error ? error : new Error("缺口生成失败。");
    }
  }

  const gapError = gapGenerationFailed as Error | null;
  if (gapError) {
    if (gapError instanceof LlmError) {
      const status =
        gapError.status === 429 ? 429 : gapError.status === 504 ? 504 : 502;
      return noStore(
        errorBody(gapError.message, gapError.code, {
          files: fileRecords,
          errors,
        }),
        status,
      );
    }
    return noStore(
      errorBody(
        `缺口生成未通过结构校验：${gapError.message}`,
        "gap_generation_failed",
        { files: fileRecords, errors },
      ),
      502,
    );
  }

  const failedFiles = fileRecords.filter((record) => record.status === "failed").length;
  const totalTypes = countUniqueTypes(gaps);
  const hasPartialFiles = fileRecords.some(
    (record) => record.status === "partial" || record.status === "failed",
  );
  const status: AnalysisRun["status"] =
    failedFiles > 0 || hasPartialFiles || gaps.length < 5 || totalTypes < 3
      ? "partial"
      : "completed";
  const finishedAt = new Date().toISOString();
  const corpusHash = createHash("sha256")
    .update(corpusParts.sort().join("|"))
    .digest("hex");
  const model = config.model;
  const cacheKey = `${model}:${PROMPT_VERSION}:${SCHEMA_VERSION}:${corpusHash.slice(0, 24)}`;
  const runId = `run_${randomUUID()}`;
  const budgetSnapshot = budget.snapshot();
  const cost = budgetSnapshot.runCostCny;

  const run: AnalysisRun = {
    schema_version: SCHEMA_VERSION,
    run_id: runId,
    profile_id: profile.profile_id,
    mode: "real",
    label: `真实分析 · ${parsedWorks.length}/${fileRecords.length} 篇解析成功`,
    is_demo: false,
    cache_only: false,
    parse_live: true,
    status,
    created_at: createdAt,
    finished_at: finishedAt,
    profile,
    files: fileRecords,
    papers: parsedWorks.map((work) => work.paper),
    evidence: dedupedEvidence,
    gaps,
    topics: [],
    errors,
    model,
    prompt_version: PROMPT_VERSION,
    token_usage: budget.usageSnapshot(),
    cost_estimate: cost,
    cache_key: cacheKey,
    stats: {
      total_files: fileRecords.length,
      parsed_files: parsedWorks.length,
      failed_files: failedFiles,
      listed_files: 0,
      evidence_count: dedupedEvidence.length,
      gap_count: gaps.length,
      topic_count: 0,
      duration_ms: Date.now() - startedAt,
    },
  };

  console.info(
    JSON.stringify({
      scope: "analyze",
      event: "analysis_completed",
      run_id: runId,
      model,
      files: fileRecords.length,
      parsed: parsedWorks.length,
      failed: failedFiles,
      evidence: dedupedEvidence.length,
      gaps: gaps.length,
      gap_types: totalTypes,
      duration_ms: run.stats.duration_ms,
      tokens: budget.usageSnapshot(),
      budget: budgetSnapshot,
      cost_estimate: cost,
      status,
    }),
  );

  return noStore(run, 200, { "X-Run-Mode": "real" });
}
