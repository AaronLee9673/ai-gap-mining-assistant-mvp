// Test-only verification of real-pipeline outputs against the actual parsed PDF.
// Usage: node --experimental-strip-types tests/real-pipeline-check.ts <analyze.json> <topics.json> <pdf>
import { readFile } from "node:fs/promises";
import path from "node:path";
import { normalizeForMatch } from "../lib/evidence.ts";
import { parsePdfFile } from "../lib/pdf.ts";

const analyzePath = process.argv[2];
const topicsPath = process.argv[3];
const pdfPath = process.argv[4];
if (!analyzePath || !topicsPath || !pdfPath) {
  console.error("usage: real-pipeline-check.ts <analyze.json> <topics.json> <pdf>");
  process.exit(2);
}

let pass = 0;
let fail = 0;
const rows: string[] = [];
function check(name: string, condition: boolean, detail = "") {
  if (condition) {
    pass += 1;
    rows.push(`PASS | ${name}${detail ? ` | ${detail}` : ""}`);
  } else {
    fail += 1;
    rows.push(`FAIL | ${name}${detail ? ` | ${detail}` : ""}`);
  }
}
const norm = (value: string) => normalizeForMatch(value, true).text;

const run = JSON.parse(await readFile(analyzePath, "utf8"));
const topics = JSON.parse(await readFile(topicsPath, "utf8"));
const bytes = new Uint8Array(await readFile(pdfPath));
const parsed = await parsePdfFile(path.basename(pdfPath), bytes);
const pageById = new Map(parsed.pages.map((page) => [page.pdf_page, page.text]));

check("mode=real", run.mode === "real", String(run.mode));
check("parse_live=true", run.parse_live === true);
check("cache_only=false", run.cache_only === false);
check("run status=completed", run.status === "completed", String(run.status));
check("one paper parsed", run.papers.length === 1 && run.papers[0].parse_status === "parsed");
check("file record status=parsed", run.files[0]?.status === "parsed", run.files[0]?.status);
check(
  "file meta records dropped unmatched quote",
  /丢弃 1 条未匹配引用/.test(run.files[0]?.meta ?? ""),
  run.files[0]?.meta,
);

const paper = run.papers[0];
const extractedFields = ["research_question", "method", "data", "findings", "limitations", "future_work"];
check(
  "paper has 6 extracted fields (not 未抽取)",
  extractedFields.every((field) => typeof paper[field] === "string" && paper[field] !== "未抽取"),
  extractedFields.map((field) => `${field}=${paper[field] === "未抽取" ? "EMPTY" : "ok"}`).join(" "),
);

check("evidence count=3 after dropping fabricated quote", run.evidence.length === 3, `actual=${run.evidence.length}`);
check(
  "fabricated quote absent",
  !run.evidence.some((entry) => /fabricated by the mock server/.test(entry.quote)),
);
check(
  "all evidence validator_result=exact_match",
  run.evidence.every((entry) => entry.validator_result === "exact_match"),
);

for (const entry of run.evidence) {
  const pageText = pageById.get(entry.locator.pdf_page);
  check(`${entry.evidence_id}: page exists`, typeof pageText === "string", `page=${entry.locator.pdf_page}`);
  if (typeof pageText !== "string") continue;
  const slice = pageText.slice(entry.locator.char_start, entry.locator.char_end);
  check(
    `${entry.evidence_id}: char offsets inside page and slice matches quote`,
    entry.locator.char_start >= 0 &&
      entry.locator.char_end > entry.locator.char_start &&
      entry.locator.char_end <= pageText.length &&
      slice.length > 0 &&
      norm(slice) === norm(entry.quote),
    `chars=${entry.locator.char_start}-${entry.locator.char_end} slice="${slice.slice(0, 50)}..."`,
  );
  check(`${entry.evidence_id}: paragraph >= 1`, entry.locator.paragraph >= 1, `paragraph=${entry.locator.paragraph}`);
}
check("ev_1_1 page_verified=true (page 2 hint correct)", run.evidence.find((e) => e.evidence_id === "ev_1_1")?.page_verified === true);
check("ev_1_2 page_verified=true (page 7 hint correct)", run.evidence.find((e) => e.evidence_id === "ev_1_2")?.page_verified === true);
const ev13 = run.evidence.find((e) => e.evidence_id === "ev_1_3");
check(
  "ev_1_3 wrong page hint corrected to page 7 and page_verified=false",
  ev13?.locator?.pdf_page === 7 && ev13?.page_verified === false,
  ev13 ? `page=${ev13.locator.pdf_page} verified=${ev13.page_verified}` : "missing",
);

check("gaps=5", run.gaps.length === 5, `actual=${run.gaps.length}`);
check("gap types=5", new Set(run.gaps.map((gap) => gap.type)).size === 5);
const evidenceIds = new Set(run.evidence.map((entry) => entry.evidence_id));
check(
  "every gap evidence_id exists and is non-empty",
  run.gaps.every((gap) => gap.evidence_ids.length > 0 && gap.evidence_ids.every((id) => evidenceIds.has(id))),
);
check(
  "gaps with no/fabricated evidence were dropped",
  !run.gaps.some((gap) => /伪造证据缺口|空证据缺口/.test(gap.statement)),
);
check(
  "gap rank_score formula holds",
  run.gaps.every(
    (gap) =>
      gap.rank_score ===
      2 * gap.rank_factors.evidence + gap.rank_factors.profile + gap.rank_factors.feasibility,
  ),
  run.gaps.map((gap) => `${gap.gap_id}:${gap.rank_score}`).join(" "),
);
check(
  "every gap has rank reason and paper ids",
  run.gaps.every((gap) => gap.rank_reason.length > 0 && gap.paper_ids.length > 0),
);

check("topics exactly 3", Array.isArray(topics) && topics.length === 3, `actual=${topics?.length}`);
const topicScores = topics.map((topic: { rank_score: number }) => topic.rank_score);
check(
  "topics sorted by rank_score desc",
  topicScores.every(
    (value: number, index: number) => index === 0 || topicScores[index - 1] >= value,
  ),
  JSON.stringify(topicScores),
);
check(
  "topics have at least two distinct scores (sort is observable)",
  new Set(topicScores).size >= 2,
  JSON.stringify(topicScores),
);
const fields = ["title", "research_question", "gap_link", "method", "data_plan", "feasibility", "risks"];
check(
  "topics have 7 non-empty fields",
  topics.every(
    (topic: Record<string, unknown>) =>
      fields.every((field) => {
        const value = topic[field];
        return value != null && value !== "" && (!Array.isArray(value) || value.length > 0);
      }),
  ),
);
check(
  "topic feasibility has 4 valid colors",
  topics.every((topic: { feasibility: Record<string, string> }) =>
    ["data", "skills", "time", "advisor"].every((key) =>
      ["green", "yellow", "red"].includes(topic.feasibility[key]),
    ),
  ),
);
const gap1Ids = new Set(run.gaps.find((gap) => gap.gap_id === "gap_1")?.evidence_ids ?? []);
check(
  "topic evidence IDs filtered to the gap's evidence (ev_999 dropped)",
  topics.every(
    (topic: { evidence_ids: string[] }) =>
      topic.evidence_ids.length > 0 && topic.evidence_ids.every((id) => gap1Ids.has(id)),
  ),
  JSON.stringify(topics.map((topic: { evidence_ids: string[] }) => topic.evidence_ids)),
);
check(
  "each topic has >=2 profile constraints",
  topics.every((topic: { profile_constraints: string[] }) => (topic.profile_constraints ?? []).length >= 2),
);

const allText = JSON.stringify(run) + JSON.stringify(topics);
check("fake key not present in API responses", !allText.includes("mvp-test-key-8f3a"));
check("run model/prompt/schema/cache_key recorded", Boolean(run.model && run.prompt_version && run.schema_version && run.cache_key), `${run.model} / ${run.prompt_version} / ${run.schema_version} / ${run.cache_key.slice(0, 30)}`);
check("token usage recorded", run.token_usage?.total > 0, `total=${run.token_usage?.total}`);
check("no run errors", run.errors.length === 0, `errors=${run.errors.length}`);

console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
