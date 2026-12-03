// Test-only check: demo-10 evidence quotes vs the actual course PDF corpus.
// Usage: node --experimental-strip-types tests/demo-evidence-check.ts
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { EvidenceMatcher, normalizeForMatch } from "../lib/evidence.ts";
import { parsePdfFile } from "../lib/pdf.ts";

const demoPath = "/Users/lee/Projects/my-project/06-MVP/data/demo-10.json";
const corpusDir = "/Users/lee/Projects/my-project/参考文件/AI就业文献PDF";

const demo = JSON.parse(await readFile(demoPath, "utf8"));
const corpusFiles = new Set(await readdir(corpusDir));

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

function resolveCorpusFile(fileName: string): string | null {
  if (corpusFiles.has(fileName)) return fileName;
  const token = fileName.match(/^([A-Z]\d+)_/)?.[1];
  if (token) {
    const candidates = [...corpusFiles].filter((name) => name.startsWith(`${token}_`));
    if (candidates.length === 1) return candidates[0];
  }
  return null;
}

function normalizeTitle(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[?？!！。.]+$/g, "")
    .toLowerCase();
}

check("demo-10 has 20 evidence entries (v0.4 claim)", demo.evidence.length === 20, `actual=${demo.evidence.length}`);
check("demo-10 has 5 gaps", demo.gaps.length === 5, `actual=${demo.gaps.length}`);
check("demo-10 has 15 topics", demo.topics.length === 15, `actual=${demo.topics.length}`);
const allEvidenceIds = new Set(demo.evidence.map((entry: { evidence_id: string }) => entry.evidence_id));
check(
  "every gap evidence ID exists and every gap has >=1 evidence",
  demo.gaps.every(
    (gap: { evidence_ids: string[] }) =>
      gap.evidence_ids.length > 0 && gap.evidence_ids.every((id) => allEvidenceIds.has(id)),
  ),
);
check(
  "every gap has exactly 4 evidence entries",
  demo.gaps.every((gap: { evidence_ids: string[] }) => gap.evidence_ids.length === 4),
  demo.gaps.map((gap: { evidence_ids: string[] }) => gap.evidence_ids.length).join(","),
);
check(
  "20 evidence quotes are unique",
  new Set(demo.evidence.map((entry: { quote: string }) => entry.quote)).size === 20,
);
const perGap = new Map<string, number>();
for (const topic of demo.topics) perGap.set(topic.gap_id, (perGap.get(topic.gap_id) ?? 0) + 1);
check(
  "exactly 3 topics per gap",
  demo.gaps.every((gap: { gap_id: string }) => perGap.get(gap.gap_id) === 3),
  [...perGap.entries()].map(([gapId, count]) => `${gapId}=${count}`).join(" "),
);
check(
  "every topic evidence ID belongs to its gap",
  demo.topics.every((topic: { gap_id: string; evidence_ids: string[] }) => {
    const gap = demo.gaps.find((entry: { gap_id: string }) => entry.gap_id === topic.gap_id);
    return Boolean(gap) && topic.evidence_ids.length > 0 && topic.evidence_ids.every((id: string) => gap.evidence_ids.includes(id));
  }),
);

const parsedPapers = demo.papers.filter((paper: { parse_status: string }) => paper.parse_status !== "failed");
for (const paper of parsedPapers) {
  const fileName = resolveCorpusFile(paper.file_name);
  check(`${paper.paper_id}: source PDF exists in course corpus`, Boolean(fileName), fileName ?? `missing ${paper.file_name}`);
  if (!fileName) continue;
  const bytes = new Uint8Array(await readFile(path.join(corpusDir, fileName)));
  let parsed;
  try {
    parsed = await parsePdfFile(fileName, bytes);
  } catch (error) {
    check(`${paper.paper_id}: PDF parses`, false, String(error).slice(0, 160));
    continue;
  }
  check(`${paper.paper_id}: PDF parses`, parsed.pageCount > 0, `pages=${parsed.pageCount} quality=${parsed.textQuality}`);
  check(
    `${paper.paper_id}: demo page_count matches parsed PDF`,
    paper.page_count === parsed.pageCount,
    `demo=${paper.page_count} parsed=${parsed.pageCount}`,
  );
  check(
    `${paper.paper_id}: demo title matches source title (normalized)`,
    normalizeTitle(paper.title) === normalizeTitle(parsed.title),
    `demo="${paper.title}" parsed="${parsed.title}"`,
  );
  const pageById = new Map(parsed.pages.map((page) => [page.pdf_page, page.text]));
  const matcher = new EvidenceMatcher(new Map([[paper.paper_id, parsed.pages]]));
  for (const evidence of demo.evidence.filter((entry: { paper_id: string }) => entry.paper_id === paper.paper_id)) {
    const match = matcher.match(paper.paper_id, evidence.quote, evidence.locator.pdf_page);
    check(
      `${evidence.evidence_id}: quote exact-matches parsed PDF`,
      Boolean(match),
      match
        ? `page=${match.locator.pdf_page} declared=${evidence.locator.pdf_page} verified=${match.pageVerified}`
        : `NOT FOUND; declared p.${evidence.locator.pdf_page}; quote="${evidence.quote.slice(0, 48)}"`,
    );
    if (match) {
      check(
        `${evidence.evidence_id}: validator_result=exact_match`,
        evidence.validator_result === "exact_match",
        evidence.validator_result,
      );
      check(
        `${evidence.evidence_id}: page_verified=true`,
        evidence.page_verified === true,
        String(evidence.page_verified),
      );
      check(
        `${evidence.evidence_id}: declared page matches actual page`,
        match.locator.pdf_page === evidence.locator.pdf_page,
        `declared=${evidence.locator.pdf_page} actual=${match.locator.pdf_page}`,
      );
      check(
        `${evidence.evidence_id}: declared paragraph matches recomputed paragraph`,
        match.locator.paragraph === evidence.locator.paragraph,
        `declared=${evidence.locator.paragraph} recomputed=${match.locator.paragraph}`,
      );
      check(
        `${evidence.evidence_id}: declared char offsets match recomputed locator`,
        match.locator.char_start === evidence.locator.char_start &&
          match.locator.char_end === evidence.locator.char_end,
        `declared=${evidence.locator.char_start}-${evidence.locator.char_end} recomputed=${match.locator.char_start}-${match.locator.char_end}`,
      );
      const pageText = pageById.get(evidence.locator.pdf_page) ?? "";
      const slice = pageText.slice(evidence.locator.char_start, evidence.locator.char_end);
      check(
        `${evidence.evidence_id}: declared offsets slice to quote text`,
        slice.length > 0 &&
          normalizeForMatch(slice, true).text === normalizeForMatch(evidence.quote, true).text,
        `slice="${slice.slice(0, 50)}..." quote="${evidence.quote.slice(0, 50)}..."`,
      );
      check(
        `${evidence.evidence_id}: locator quote equals quote field`,
        evidence.locator.quote === evidence.quote,
      );
    }
  }
}

const failedPapers = demo.papers.filter((paper: { parse_status: string }) => paper.parse_status === "failed");
check("demo-10 has exactly 1 failed paper", failedPapers.length === 1, `actual=${failedPapers.length}`);
for (const paper of failedPapers) {
  const fileName = resolveCorpusFile(paper.file_name);
  check(`${paper.paper_id}: failed-sample source PDF exists`, Boolean(fileName), fileName ?? paper.file_name);
  if (fileName) {
    const bytes = new Uint8Array(await readFile(path.join(corpusDir, fileName)));
    let parseError = "";
    try {
      await parsePdfFile(fileName, bytes);
    } catch (error) {
      parseError = String(error);
    }
    check(
      `${paper.paper_id}: source PDF actually has no extractable text`,
      /未提取到可读文本|扫描版|图片型/.test(parseError),
      parseError.slice(0, 140) || "unexpectedly parsed",
    );
    check(
      `${paper.paper_id}: demo failure_reason matches parser behavior`,
      /未提取到可读文本|扫描版|图片型/.test(paper.failure_reason ?? ""),
      paper.failure_reason,
    );
    check(
      `${paper.paper_id}: failed paper not referenced by any gap/topic evidence`,
      demo.gaps.every((gap: { evidence_ids: string[] }) => gap.evidence_ids.every((id) => !demo.evidence.some((entry: { evidence_id: string; paper_id: string }) => entry.evidence_id === id && entry.paper_id === paper.paper_id))) &&
        demo.topics.every((topic: { evidence_ids: string[] }) => topic.evidence_ids.every((id) => !demo.evidence.some((entry: { evidence_id: string; paper_id: string }) => entry.evidence_id === id && entry.paper_id === paper.paper_id))),
    );
  }
}

console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
