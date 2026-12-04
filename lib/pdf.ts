import path from "node:path";
import type { PDFDocumentProxy } from "pdfjs-dist";

export interface ParsedPage {
  pdf_page: number;
  text: string;
}

export interface ParsedPdf {
  fileName: string;
  title: string;
  authors: string[];
  year: number | null;
  language: "zh" | "en" | "mixed" | "unknown";
  pageCount: number;
  pages: ParsedPage[];
  textQuality: "good" | "partial" | "garbled";
  sections: string[];
  warning?: string;
}

export class PdfParseError extends Error {
  readonly code: string;

  constructor(message: string, code = "pdf_parse_failed") {
    super(message);
    this.name = "PdfParseError";
    this.code = code;
  }
}

type PdfInfo = Record<string, unknown>;

interface TextItemLike {
  str?: unknown;
  hasEOL?: unknown;
}

function createTitleFromFileName(fileName: string): string {
  let base = fileName.replace(/\.pdf$/i, "").trim();
  base = base.replace(/^[A-Z]\d{1,3}[_-]/, "");
  base = base.replace(/[_-]?(19|20)\d{2}$/, "");
  return base.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim() || fileName;
}

const JOURNAL_HEADER = /(?:第\s*\d+\s*卷\s*第\s*\d+\s*期|^\s*劳动经济研究\s*\d{4}\s*年)/i;
const GENERIC_TITLE = /^(标题|无标题|untitled|title|document|pdf|内容提要|摘要|abstract|关键词|keywords)$/i;
const RUNNING_HEADER = /^[\u4e00-\u9fff·]{2,12}\s*等\s*[：:]\s*(.+)$/;
const PAGE_NOISE = /^(nber working paper series|working paper|discussion paper|doi|http|www\.|issn|isbn|©|内容提要|摘要|abstract|关键词|keywords)/i;

function cleanTitleCandidate(value: string): string {
  let title = value.replace(/\s+/g, " ").trim();
  if (!title) return "";
  if (JOURNAL_HEADER.test(title) || GENERIC_TITLE.test(title)) return "";
  const runningHeader = title.match(RUNNING_HEADER);
  if (runningHeader?.[1]) title = runningHeader[1].trim();
  if (title.length < 4 || title.length > 500) return "";
  if (GENERIC_TITLE.test(title)) return "";
  return title;
}

function meaningfulTitle(value: unknown): string {
  if (typeof value !== "string") return "";
  return cleanTitleCandidate(value);
}

function inferTitle(fileName: string, info: PdfInfo, firstPage: string): string {
  const metadataTitle = meaningfulTitle(info.Title);
  const firstPageTitle = firstPage
    .split(/\n/)
    .map((line) => cleanTitleCandidate(line))
    .filter(Boolean)
    .filter((line) => !PAGE_NOISE.test(line))
    .filter((line) => !/^\d{1,4}$/.test(line))
    .filter((line) => line.length >= 6 && line.length <= 220)[0] ?? "";

  if (metadataTitle) {
    const page = firstPage.replace(/\s+/g, " ").toLowerCase();
    const metadataInPage = page.includes(metadataTitle.replace(/\s+/g, " ").toLowerCase());
    if (firstPageTitle && !metadataInPage) return firstPageTitle;
    return metadataTitle;
  }
  if (firstPageTitle) return firstPageTitle;
  return createTitleFromFileName(fileName);
}

function inferAuthors(info: PdfInfo): string[] {
  const raw =
    typeof info.Author === "string"
      ? info.Author
      : typeof info.Creator === "string"
        ? ""
        : "";
  if (!raw.trim()) return [];
  return raw
    .split(/[,，;；\n]/)
    .map((name) => name.replace(/\s+/g, " ").trim())
    .filter((name) => name.length > 0 && name.length < 120)
    .slice(0, 12);
}

function inferYear(fileName: string, info: PdfInfo, text: string): number | null {
  const fromName = fileName.match(/(?:19|20)\d{2}/)?.[0];
  if (fromName) return Number(fromName);
  const creation = typeof info.CreationDate === "string" ? info.CreationDate : "";
  const fromDate = creation.match(/(?:19|20)\d{2}/)?.[0];
  if (fromDate) return Number(fromDate);
  const fromText = text.slice(0, 5000).match(/(?:19|20)\d{2}/)?.[0];
  return fromText ? Number(fromText) : null;
}

function inferLanguage(text: string, fallback: "zh" | "en" | "mixed" | "unknown"): "zh" | "en" | "mixed" | "unknown" {
  const sample = text.slice(0, 30000);
  if (!sample.trim()) return fallback;
  const cjk = (sample.match(/[㐀-鿿]/g) ?? []).length;
  const latin = (sample.match(/[A-Za-z]/g) ?? []).length;
  const ratio = cjk / Math.max(1, cjk + latin / 2);
  if (ratio > 0.45) return "zh";
  if (ratio < 0.08) return "en";
  return "mixed";
}

function detectSections(text: string): string[] {
  const patterns: Array<[string, RegExp]> = [
    ["摘要", /(?:^|\n)\s*(?:摘要|摘 要)\s*(?:\n|$)/i],
    ["abstract", /(?:^|\n)\s*abstract\s*(?:\n|$)/i],
    ["introduction", /(?:^|\n)\s*(?:1\.?\s*)?introduction\s*(?:\n|$)/i],
    ["引言", /(?:^|\n)\s*(?:一、|1\.?\s*)?(?:引言|绪论)\s*(?:\n|$)/i],
    ["method", /(?:^|\n)\s*(?:\d\.?\s*)?(?:method(?:ology)?|data and method)\s*(?:\n|$)/i],
    ["研究方法", /(?:^|\n)\s*(?:三、|3\.?\s*)?(?:研究方法|研究设计|数据与方法)\s*(?:\n|$)/i],
    ["results", /(?:^|\n)\s*(?:\d\.?\s*)?(?:results?|findings?)\s*(?:\n|$)/i],
    ["结果", /(?:^|\n)\s*(?:四、|4\.?\s*)?(?:实证结果|结果与分析|研究结果)\s*(?:\n|$)/i],
    ["discussion", /(?:^|\n)\s*(?:\d\.?\s*)?discussion\s*(?:\n|$)/i],
    ["limitations", /(?:^|\n)\s*(?:\d\.?\s*)?limitations?\s*(?:\n|$)/i],
    ["局限", /(?:^|\n)\s*(?:研究局限|局限性|不足与展望)\s*(?:\n|$)/i],
    ["conclusion", /(?:^|\n)\s*(?:\d\.?\s*)?(?:conclusions?|concluding remarks)\s*(?:\n|$)/i],
    ["结论", /(?:^|\n)\s*(?:五、|5\.?\s*)?(?:结论|结语|结论与启示)\s*(?:\n|$)/i],
    ["references", /(?:^|\n)\s*(?:references|bibliography|参考文献)\s*(?:\n|$)/i],
  ];
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

function pageTextFromContent(items: unknown[]): string {
  let text = "";
  for (const raw of items) {
    if (typeof raw !== "object" || raw === null) continue;
    const item = raw as TextItemLike;
    if (typeof item.str !== "string") continue;
    const piece = item.str.replace(/ /g, " ").replace(/\s+/g, " ");
    if (piece) {
      if (text && !text.endsWith("\n") && !text.endsWith(" ")) text += " ";
      text += piece;
    }
    if (item.hasEOL === true) {
      text = `${text.replace(/[ \t]+$/g, "")}\n`;
    }
  }
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function countRealCharacters(text: string): number {
  return (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
}

export async function parsePdfFile(fileName: string, bytes: Uint8Array): Promise<ParsedPdf> {
  let doc: PDFDocumentProxy | null = null;

  try {
    const pdfjs = await importPdfJs();
    if (typeof globalThis.DOMMatrix === "undefined") {
      const { DOMMatrix } = await import("@napi-rs/canvas");
      globalThis.DOMMatrix = DOMMatrix as unknown as typeof globalThis.DOMMatrix;
    }
    const assetRoot = path.join(process.cwd(), "node_modules", "pdfjs-dist");
    const loadingTask = pdfjs.getDocument({
      data: Uint8Array.from(bytes),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      useWorkerFetch: false,
      isOffscreenCanvasSupported: false,
      verbosity: 0,
      cMapUrl: `${path.join(assetRoot, "cmaps")}${path.sep}`,
      cMapPacked: true,
      standardFontDataUrl: `${path.join(assetRoot, "standard_fonts")}${path.sep}`,
    });
    doc = await loadingTask.promise;
    const info = (await doc.getMetadata().catch(() => null))?.info as PdfInfo | undefined;
    const pdfInfo = info ?? {};
    const pageCount = doc.numPages;
    const pages: ParsedPage[] = [];
    let pageFailures = 0;

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      try {
        const page = await doc.getPage(pageNumber);
        const content = await page.getTextContent();
        pages.push({
          pdf_page: pageNumber,
          text: pageTextFromContent(content.items as unknown[]),
        });
        page.cleanup();
      } catch {
        pageFailures += 1;
        pages.push({ pdf_page: pageNumber, text: "" });
      }
    }

    const combined = pages.map((page) => page.text).join("\n\n");
    const realChars = countRealCharacters(combined);
    if (realChars < 40) {
      throw new PdfParseError(
        "未提取到可读文本，可能是扫描版、图片型或受保护的 PDF；本 MVP 不提供 OCR。",
        "no_text",
      );
    }

    const emptyPages = pages.filter((page) => countRealCharacters(page.text) < 30).length;
    const averageChars = realChars / Math.max(1, pageCount);
    const replacementRatio =
      (combined.match(/[�□■]/g) ?? []).length / Math.max(1, combined.length);
    let textQuality: ParsedPdf["textQuality"] = "good";
    if (emptyPages > pageCount * 0.45 || averageChars < 260 || replacementRatio > 0.03) {
      textQuality = "partial";
    }
    if (replacementRatio > 0.08 || realChars < 200) {
      textQuality = "garbled";
    }

    const language = inferLanguage(combined, "unknown");
    const warningParts: string[] = [];
    if (pageFailures > 0) warningParts.push(`${pageFailures} 页文本提取失败`);
    if (emptyPages > 0) warningParts.push(`${emptyPages} 页几乎没有可读文本`);
    if (textQuality !== "good") warningParts.push("文本质量一般，引用可能不完整，请核对原文");
    if (pageCount > 80) warningParts.push("页数较多，抽取时只发送部分页面文本");

    return {
      fileName,
      title: inferTitle(fileName, pdfInfo, pages[0]?.text ?? ""),
      authors: inferAuthors(pdfInfo),
      year: inferYear(fileName, pdfInfo, combined),
      language,
      pageCount,
      pages,
      textQuality,
      sections: detectSections(combined),
      warning: warningParts.join("；") || undefined,
    };
  } catch (error) {
    if (error instanceof PdfParseError) throw error;
    const name = error instanceof Error ? error.name : "";
    const message = error instanceof Error ? error.message : String(error);
    if (/password/i.test(name) || /password/i.test(message)) {
      throw new PdfParseError("PDF 已加密或需要密码，无法解析。", "password_protected");
    }
    if (/invalidpdf/i.test(name) || /invalid pdf/i.test(message)) {
      throw new PdfParseError("文件不是有效的 PDF 或文件已损坏。", "invalid_pdf");
    }
    throw new PdfParseError(`PDF 解析失败：${message.slice(0, 240)}`, "parse_error");
  } finally {
    try {
      await doc?.destroy();
    } catch {
      // Cleanup should not hide the parse result.
    }
  }
}

async function importPdfJs() {
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}
