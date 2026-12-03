import type { EvidenceLocator } from "./schema";

export interface PdfPageText {
  pdf_page: number;
  text: string;
}

interface NormalizedText {
  text: string;
  starts: number[];
  ends: number[];
}

export interface QuoteMatch {
  locator: EvidenceLocator;
  pageVerified: boolean;
}

interface PageIndex {
  page: PdfPageText;
  exact: NormalizedText;
  compact: NormalizedText;
}

const ZERO_WIDTH = /[­​-‍﻿⁠]/g;
const DASHES = /[‐-―−﹘﹣－]/g;
const SINGLE_QUOTES = /[‘’‚‛]/g;
const DOUBLE_QUOTES = /[“”„‟]/g;

function appendMapped(
  chars: string[],
  starts: number[],
  ends: number[],
  value: string,
  originalStart: number,
  originalEnd: number,
) {
  for (const char of value) {
    chars.push(char);
    starts.push(originalStart);
    ends.push(originalEnd);
  }
}

/**
 * Normalizes PDF text and quotes for exact-match validation:
 * - NFKC handles ligatures/full-width forms.
 * - zero-width characters and soft hyphens are removed.
 * - dash variants are unified.
 * - whitespace is collapsed (or removed for the compact fallback).
 * - line-break hyphenation is rejoined.
 * The returned index maps point back into the original page text.
 */
export function normalizeForMatch(input: string, compact = false): NormalizedText {
  const chars: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];

  let index = 0;
  for (const originalChar of input) {
    const originalStart = index;
    const originalEnd = index + originalChar.length;
    index = originalEnd;

    let normalized = originalChar.normalize("NFKC");
    normalized = normalized.replace(ZERO_WIDTH, "");
    normalized = normalized.replace(DASHES, "-");
    normalized = normalized.replace(SINGLE_QUOTES, "'").replace(DOUBLE_QUOTES, '"');
    if (!normalized) continue;

    for (const char of normalized) {
      if (/\s/.test(char)) {
        if (compact) {
          if (chars[chars.length - 1] === "-") {
            chars.pop();
            starts.pop();
            ends.pop();
          }
          continue;
        }
        const isLineBreak = char === "\n" || char === "\r" || originalChar === "\n" || originalChar === "\r";
        if (isLineBreak && chars[chars.length - 1] === "-") {
          chars.pop();
          starts.pop();
          ends.pop();
          continue;
        }
        if (!chars.length || chars[chars.length - 1] === " ") continue;
        appendMapped(chars, starts, ends, " ", originalStart, originalEnd);
        continue;
      }
      appendMapped(chars, starts, ends, char, originalStart, originalEnd);
    }
  }

  while (chars.length && chars[0] === " ") {
    chars.shift();
    starts.shift();
    ends.shift();
  }
  while (chars.length && chars[chars.length - 1] === " ") {
    chars.pop();
    starts.pop();
    ends.pop();
  }

  return { text: chars.join(""), starts, ends };
}

function compactNormalized(normalized: NormalizedText): string {
  return normalized.text.replace(/\s+/g, "");
}

function findRange(
  haystack: NormalizedText,
  needle: string,
  compact: boolean,
): { start: number; end: number } | null {
  if (!needle) return null;
  const target = compact ? needle.replace(/\s+/g, "") : needle;
  if (!target) return null;
  const index = compact
    ? compactNormalized(haystack).indexOf(target)
    : haystack.text.indexOf(target);
  if (index < 0) return null;
  return { start: index, end: index + target.length - 1 };
}

function paragraphAt(text: string, charStart: number): number {
  const before = text.slice(0, Math.max(0, charStart));
  const blocks = before.split(/\n\s*\n/).filter((block) => block.trim().length > 0);
  return Math.max(1, blocks.length);
}

function buildLocator(
  pageText: string,
  pageNumber: number,
  start: number,
  endExclusive: number,
): EvidenceLocator {
  const raw = pageText.slice(start, endExclusive);
  return {
    pdf_page: pageNumber,
    paragraph: paragraphAt(pageText, start),
    char_start: start,
    char_end: endExclusive,
    quote: raw.replace(/\s+/g, " ").trim(),
    printed_page: null,
  };
}

/**
 * Caches normalized page indexes per paper. This keeps validation fast when a
 * paper contributes many model-generated quotes.
 */
export class EvidenceMatcher {
  private readonly pagesByPaper: Map<string, PdfPageText[]>;
  private readonly cache = new Map<string, PageIndex[]>();

  constructor(pagesByPaper: Map<string, PdfPageText[]>) {
    this.pagesByPaper = pagesByPaper;
  }

  private indexes(paperId: string): PageIndex[] {
    const cached = this.cache.get(paperId);
    if (cached) return cached;
    const pages = this.pagesByPaper.get(paperId) ?? [];
    const indexes = pages.map((page) => ({
      page,
      exact: normalizeForMatch(page.text, false),
      compact: normalizeForMatch(page.text, true),
    }));
    this.cache.set(paperId, indexes);
    return indexes;
  }

  match(paperId: string, quote: string, preferredPage?: number | null): QuoteMatch | null {
    const indexes = this.indexes(paperId);
    if (!indexes.length || !quote.trim()) return null;
    const quoteExact = normalizeForMatch(quote, false).text;
    const quoteCompact = normalizeForMatch(quote, true).text;
    if (!quoteExact && !quoteCompact) return null;

    const ordered = [...indexes].sort((a, b) => {
      if (preferredPage == null) return 0;
      if (a.page.pdf_page === preferredPage) return -1;
      if (b.page.pdf_page === preferredPage) return 1;
      return 0;
    });

    for (const index of ordered) {
      let range = findRange(index.exact, quoteExact, false);
      let source = index.exact;
      if (!range) {
        range = findRange(index.compact, quoteCompact, true);
        source = index.compact;
      }
      if (!range) continue;
      const mappedStart = source.starts[range.start] ?? 0;
      const mappedEnd = source.ends[range.end] ?? mappedStart;
      const locator = buildLocator(index.page.text, index.page.pdf_page, mappedStart, mappedEnd);
      return {
        locator,
        pageVerified: preferredPage != null && preferredPage === index.page.pdf_page,
      };
    }
    return null;
  }
}

export function dedupeEvidence<T extends { paper_id: string; quote: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.paper_id}:${normalizeForMatch(item.quote, true).text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
