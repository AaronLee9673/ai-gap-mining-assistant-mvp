// Test-only helper: parse a PDF with the app's real parser and print page text.
// Usage: node --experimental-strip-types tests/inspect-pdf.ts <pdf> [maxCharsPerPage]
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parsePdfFile } from "../lib/pdf.ts";

const file = process.argv[2];
const maxChars = Number(process.argv[3] ?? 400);
if (!file) {
  console.error("usage: node --experimental-strip-types tests/inspect-pdf.ts <pdf> [maxChars]");
  process.exit(2);
}
const bytes = new Uint8Array(await readFile(file));
const parsed = await parsePdfFile(path.basename(file), bytes);
console.log(
  JSON.stringify(
    {
      fileName: parsed.fileName,
      title: parsed.title,
      authors: parsed.authors,
      year: parsed.year,
      language: parsed.language,
      pageCount: parsed.pageCount,
      textQuality: parsed.textQuality,
      sections: parsed.sections,
      warning: parsed.warning,
      pages: parsed.pages.map((page) => ({
        pdf_page: page.pdf_page,
        chars: page.text.length,
        head: page.text.slice(0, maxChars),
      })),
    },
    null,
    2,
  ),
);
