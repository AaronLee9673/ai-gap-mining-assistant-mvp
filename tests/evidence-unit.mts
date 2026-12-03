// Test-only unit checks for lib/evidence.ts (actual implementation, no copies).
// Usage: node --experimental-strip-types tests/evidence-unit.ts
import { readFile } from "node:fs/promises";
import path from "node:path";
import { EvidenceMatcher, dedupeEvidence, normalizeForMatch } from "../lib/evidence.ts";
import { parsePdfFile } from "../lib/pdf.ts";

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

function normText(value: string): string {
  return normalizeForMatch(value, true).text;
}

const pageText =
  "The ﬁnal results—shown in 表 1—are clear.\n" +
  "Second line with hyphen-\n" +
  "ated word and  multiple   spaces.\n" +
  "研究　缺口　需要　证据。";
const pages = new Map([["p1", [{ pdf_page: 1, text: pageText }]]]);
const matcher = new EvidenceMatcher(pages);

// 1. Whitespace + line-break hyphenation on the page side.
const m1 = matcher.match("p1", "Second line with hyphenated word and multiple spaces.");
check("whitespace collapse + page line-break hyphen rejoin", Boolean(m1));
if (m1) {
  check(
    "locator quote slice matches quote after normalization",
    normText(m1.locator.quote) === normText("Second line with hyphenated word and multiple spaces."),
    `locator=${m1.locator.pdf_page}p ${m1.locator.char_start}-${m1.locator.char_end}`,
  );
}

// 2. Ligature (NFKC) and dash variants.
const quoteLigature = "The final results–shown in 表 1–are clear.";
const m2 = matcher.match("p1", quoteLigature);
check("NFKC ligature + en/em dash normalization", Boolean(m2));
if (m2) {
  const rawSlice = pageText.slice(m2.locator.char_start, m2.locator.char_end);
  check(
    "char_start/char_end slice maps back to original page text",
    normText(rawSlice) === normText(quoteLigature) || normText(rawSlice).includes(normText(quoteLigature)),
    `slice="${rawSlice}"`,
  );
}

// 3. CJK whitespace (ideographic space) via compact fallback.
const m3 = matcher.match("p1", "研究缺口需要证据");
check("CJK quote matches with ideographic spaces in page", Boolean(m3));
if (m3) {
  const rawSlice = pageText.slice(m3.locator.char_start, m3.locator.char_end);
  check(
    "CJK locator slice maps to page text",
    normText(rawSlice).includes(normText("研究缺口需要证据")),
    `slice="${rawSlice}"`,
  );
}

// 4. Unsupported (fabricated) quote is rejected.
check(
  "fabricated quote is rejected",
  matcher.match("p1", "This sentence is not present in the page at all.") === null,
);

// 5. Full-width and ligature normalization at string level.
check(
  "normalizeForMatch: full-width AI + ligature + whitespace",
  normalizeForMatch("  ＡＩ\tﬁnal  ", false).text === "AI final",
  JSON.stringify(normalizeForMatch("  ＡＩ\tﬁnal  ", false).text),
);

// 6. Hyphen false-negative probe: quote keeps hyphen but page removed it at line break.
const hyphenQuote = matcher.match("p1", "Second line with hyphen-ated word");
rows.push(
  `INFO | hyphen quoted as "hyphen-ated" while page has line-break hyphen | ${
    hyphenQuote ? "MATCHED" : "NOT MATCHED (false negative candidate)"
  }`,
);
const hyphenNewline = matcher.match("p1", "Second line with hyphen-\nated word");
check("hyphen + newline quote matches rejoined page text", Boolean(hyphenNewline));

// 7. Dedupe: whitespace/ligature variants collapse; different paper preserved.
const deduped = dedupeEvidence([
  { paper_id: "p1", quote: "The ﬁnal results" },
  { paper_id: "p1", quote: "The final   results" },
  { paper_id: "p2", quote: "The final results" },
]);
check("dedupeEvidence whitespace/ligature variants", deduped.length === 2, `kept=${deduped.length}`);

// 8. Real PDF from the course corpus: actual parsed text, exact matches, page locators.
const pdfPath =
  "/Users/lee/Projects/my-project/参考文件/AI就业文献PDF/W07_AcemogluRestrepo_The_Wrong_Kind_of_AI_NBER25682_2019.pdf";
const bytes = new Uint8Array(await readFile(pdfPath));
const parsed = await parsePdfFile(path.basename(pdfPath), bytes);
const realMatcher = new EvidenceMatcher(new Map([["paper_1", parsed.pages]]));

const q1 =
  "Artificial Intelligence is set to influence every aspect of our lives, not least the way production is organized.";
const q2 =
  "The future of work will be much brighter if we can mobilize more of the technologies that increase labor demand and ensure vigorous productivity growth.";
const q3 =
  "Most AI researchers and economists studying its consequences view it as a way of automating yet more tasks.";
const fabricated =
  "This quotation is fabricated by the mock server and cannot be found in the parsed PDF text.";

const r1 = realMatcher.match("paper_1", q1, 2);
const r2 = realMatcher.match("paper_1", q2, 7);
const r3 = realMatcher.match("paper_1", q3, 12); // deliberately wrong page hint
const r4 = realMatcher.match("paper_1", fabricated, 7);
check("W07 parsed as good text", parsed.textQuality === "good", `pages=${parsed.pageCount}`);
check("W07 quote 1 exact match on page 2", Boolean(r1) && r1.locator.pdf_page === 2, r1 ? `page=${r1.locator.pdf_page} verified=${r1.pageVerified}` : "null");
check("W07 quote 2 exact match on page 7", Boolean(r2) && r2.locator.pdf_page === 7, r2 ? `page=${r2.locator.pdf_page} verified=${r2.pageVerified}` : "null");
check(
  "W07 quote 3 wrong page hint corrected to page 7 and flagged",
  Boolean(r3) && r3.locator.pdf_page === 7 && r3.pageVerified === false,
  r3 ? `page=${r3.locator.pdf_page} verified=${r3.pageVerified}` : "null",
);
check("W07 fabricated quote rejected", r4 === null);

for (const [label, match] of [
  ["q1", r1],
  ["q2", r2],
  ["q3", r3],
] as const) {
  if (!match) continue;
  const pageText = parsed.pages.find((page) => page.pdf_page === match.locator.pdf_page)?.text ?? "";
  const slice = pageText.slice(match.locator.char_start, match.locator.char_end);
  check(
    `${label} locator char slice is non-empty and normalizes inside page text`,
    slice.length > 0 && normText(pageText).includes(normText(slice)),
    `page=${match.locator.pdf_page} chars=${match.locator.char_start}-${match.locator.char_end} slice="${slice.slice(0, 60)}..."`,
  );
}

console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail} info=1`);
process.exit(fail ? 1 : 0);
