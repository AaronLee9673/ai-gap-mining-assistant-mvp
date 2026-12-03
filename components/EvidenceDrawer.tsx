"use client";

import { useEffect, useRef } from "react";
import type { Evidence, Paper } from "@/lib/schema";
import { SupportBadge } from "./ui";

interface EvidenceDrawerProps {
  evidence: Evidence | null;
  paper: Paper | null;
  onClose: () => void;
  onViewPaper: (paperId: string) => void;
}

export default function EvidenceDrawer({
  evidence,
  paper,
  onClose,
  onViewPaper,
}: EvidenceDrawerProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!evidence) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 0);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus.current?.focus();
    };
  }, [evidence, onClose]);

  if (!evidence) return null;

  return (
    <div className="drawer-layer">
      <button
        type="button"
        className="drawer-backdrop"
        aria-label="关闭证据抽屉"
        onClick={onClose}
      />
      <aside
        className="evidence-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="evidence-drawer-title"
        ref={panelRef}
      >
        <div className="drawer-head">
          <div>
            <div className="eyebrow">原文证据 · {evidence.evidence_id}</div>
            <h2 id="evidence-drawer-title">引用与定位</h2>
          </div>
          <button
            type="button"
            className="btn ghost small drawer-close"
            onClick={onClose}
            ref={closeRef}
            aria-label="关闭证据抽屉"
          >
            关闭
          </button>
        </div>

        <div className="drawer-body">
          <blockquote className="drawer-quote">“{evidence.quote}”</blockquote>

          <dl className="kv">
            <dt>文献</dt>
            <dd>{paper?.title ?? evidence.paper_id}</dd>
            <dt>作者 / 年份</dt>
            <dd>
              {paper?.authors.join("、") || "未抽取"} / {paper?.year ?? "未知"}
            </dd>
            <dt>PDF 定位</dt>
            <dd>
              PDF 第 {evidence.locator.pdf_page} 页 · 第 {evidence.locator.paragraph} 段
              <span className="small muted">
                {" "}
                （字符 {evidence.locator.char_start}–{evidence.locator.char_end}）
              </span>
            </dd>
            <dt>章节</dt>
            <dd>{evidence.section || "未标注"}</dd>
            <dt>支持度</dt>
            <dd>
              <SupportBadge support={evidence.support} />
            </dd>
            <dt>校验结果</dt>
            <dd>
              <span className="chip ok">精确匹配</span>
              {!evidence.page_verified ? (
                <span className="small muted"> 模型页码与原文位置不一致，已按原文页校正。</span>
              ) : (
                <span className="small muted"> 页码与 quote 均已按解析文本校验。</span>
              )}
            </dd>
            <dt>支持的主张</dt>
            <dd>{evidence.claim || "未标注"}</dd>
          </dl>

          <div className="note">
            段落号与字符偏移来自解析文本的近似定位；最终请以 PDF 原文为准。低置信度缺口务必人工核对。
          </div>
        </div>

        <div className="drawer-actions">
          <button
            type="button"
            className="btn secondary"
            onClick={() => onViewPaper(evidence.paper_id)}
          >
            查看论文卡片
          </button>
          <button type="button" className="btn primary" onClick={onClose}>
            已核对，关闭
          </button>
        </div>
      </aside>
    </div>
  );
}
