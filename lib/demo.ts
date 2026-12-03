import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AnalysisRun, FileRecord, ResearchProfile } from "./schema";
import { isAnalysisRun } from "./schema";

interface Demo58Source {
  schema_version: string;
  label: string;
  cache_note: string;
  source_run: string;
  file_names: string[];
}

let demo10Promise: Promise<AnalysisRun> | null = null;
let demo58Promise: Promise<Demo58Source> | null = null;

function dataPath(fileName: string): string {
  return path.join(process.cwd(), "data", fileName);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function loadDemo10(): Promise<AnalysisRun> {
  if (!demo10Promise) {
    demo10Promise = (async () => {
      const raw = await readFile(dataPath("demo-10.json"), "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (!isAnalysisRun(parsed)) {
        throw new Error("演示数据 demo-10.json 结构无效。");
      }
      if (parsed.papers.length < 11 || parsed.gaps.length !== 5 || parsed.topics.length < 15) {
        throw new Error("演示数据 demo-10.json 条目不完整（需要 10 篇 + 1 失败、5 缺口、每缺口 3 选题）。");
      }
      return clone(parsed);
    })();
  }
  return demo10Promise;
}

async function loadDemo58Source(): Promise<Demo58Source> {
  if (!demo58Promise) {
    demo58Promise = (async () => {
      const raw = await readFile(dataPath("demo-58.json"), "utf8");
      const parsed = JSON.parse(raw) as Demo58Source;
      if (!Array.isArray(parsed.file_names) || parsed.file_names.length !== 58) {
        throw new Error("演示数据 demo-58.json 必须包含 58 个文件名。");
      }
      return parsed;
    })();
  }
  return demo58Promise;
}

export async function loadDemoRun(size: 10 | 58): Promise<AnalysisRun> {
  const base = await loadDemo10();
  if (size === 10) return base;

  const source = await loadDemo58Source();
  const profile = clone(base.profile);
  const cachedPapers = clone(base.papers.filter((paper) => paper.parse_status !== "failed"));
  const cachedEvidence = clone(base.evidence);
  const cachedGaps = clone(base.gaps);
  const cachedTopics = clone(base.topics);
  const files: FileRecord[] = source.file_names.map((name, index) => ({
    file_id: `f58_${String(index + 1).padStart(2, "0")}`,
    name,
    size: null,
    status: "listed",
    meta: "58 篇课程语料 · 仅清单 / 缓存（未解析正文）",
  }));
  const timestamp = "2026-12-03T08:00:03.000Z";
  return {
    ...clone(base),
    run_id: "demo58_20261203",
    mode: "demo58",
    label: source.label,
    is_demo: true,
    cache_only: true,
    parse_live: false,
    status: "completed",
    created_at: timestamp,
    finished_at: timestamp,
    profile,
    files,
    papers: cachedPapers.map((paper) => ({
      ...paper,
      demo_note: "58 篇演示仅展示缓存结果；此论文来自 10 篇演示子集，未在 58 篇清单中现场解析。",
    })),
    evidence: cachedEvidence,
    gaps: cachedGaps,
    topics: cachedTopics,
    errors: [],
    model: "demo-cache",
    prompt_version: base.prompt_version,
    token_usage: { input: 0, output: 0, total: 0 },
    cost_estimate: 0,
    cache_key: "demo58:v0.4.0:corpus-demo58",
    stats: {
      total_files: 58,
      parsed_files: 0,
      failed_files: 0,
      listed_files: 58,
      evidence_count: cachedEvidence.length,
      gap_count: cachedGaps.length,
      topic_count: cachedTopics.length,
      duration_ms: 0,
    },
  };
}

export function parseDemoSize(value: string | null): 10 | 58 | null {
  if (value === "10") return 10;
  if (value === "58") return 58;
  return null;
}

export interface UploadedCacheFile {
  name: string;
  size: number | null;
}

/**
 * 11–100 uploaded PDFs use the demo-58 cache. The uploaded files are never
 * parsed and no LLM is called. Names/sizes are listed verbatim; papers,
 * evidence, gaps and topics come from the verified 10-paper cache.
 */
export async function loadDemo58UploadRun(
  files: UploadedCacheFile[],
  profile: ResearchProfile,
): Promise<AnalysisRun> {
  const base = await loadDemo10();
  const cachedPapers = clone(base.papers.filter((paper) => paper.parse_status !== "failed"));
  const cachedEvidence = clone(base.evidence);
  const cachedGaps = clone(base.gaps);
  const cachedTopics = clone(base.topics);
  const uploadedFiles: FileRecord[] = files.map((file, index) => ({
    file_id: `upload_${String(index + 1).padStart(3, "0")}`,
    name: file.name,
    size: file.size,
    status: "listed",
    meta: "上传清单 · 仅缓存（未解析正文）",
  }));
  const label = files.length <= 58
    ? "58 篇上传清单 / 缓存结果"
    : `${files.length} 篇上传清单 / 缓存结果`;
  const now = new Date().toISOString();
  const hash = createHash("sha256")
    .update(files.map((file) => `${file.name}:${file.size ?? "unknown"}`).join("|"))
    .digest("hex")
    .slice(0, 24);
  return {
    ...clone(base),
    run_id: `demo58_upload_${randomUUID()}`,
    mode: "demo58",
    label,
    is_demo: true,
    cache_only: true,
    parse_live: false,
    status: "completed",
    created_at: now,
    finished_at: now,
    profile: clone(profile),
    files: uploadedFiles,
    papers: cachedPapers.map((paper) => ({
      ...paper,
      demo_note:
        "上传清单仅使用缓存；此论文来自 10 篇源 PDF 校验缓存，上传文件正文未被解析。",
    })),
    evidence: cachedEvidence,
    gaps: cachedGaps,
    topics: cachedTopics,
    errors: [],
    model: "demo-cache",
    prompt_version: base.prompt_version,
    token_usage: { input: 0, output: 0, total: 0 },
    cost_estimate: 0,
    cache_key: `demo58-upload:v0.4.0:${hash}`,
    stats: {
      total_files: files.length,
      parsed_files: 0,
      failed_files: 0,
      listed_files: files.length,
      evidence_count: cachedEvidence.length,
      gap_count: cachedGaps.length,
      topic_count: cachedTopics.length,
      duration_ms: 0,
    },
  };
}
