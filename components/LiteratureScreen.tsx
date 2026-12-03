"use client";

import { useRef } from "react";
import type { AnalysisRun, FileRecord, ResearchProfile, RunError } from "@/lib/schema";
import { FileStatusBadge } from "./ui";

type SourceMode = "own" | "demo10" | "demo58" | null;

interface LiteratureScreenProps {
  profile: ResearchProfile;
  files: FileRecord[];
  sourceMode: SourceMode;
  analyzing: boolean;
  stage: number;
  elapsedSec: number;
  loadingDemo: 10 | 58 | null;
  error: string | null;
  errors: RunError[];
  run: AnalysisRun | null;
  onBack: () => void;
  onViewResults: () => void;
  onFilesSelected: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
  onUseDemo: (size: 10 | 58) => void;
  onStart: () => void;
  onCancel: () => void;
}

const STAGES = ["解析文献", "抽取证据", "主题聚类", "生成缺口"];

const SOURCE_LABEL: Record<Exclude<SourceMode, null>, string> = {
  own: "自备 PDF",
  demo10: "演示 10 篇缓存",
  demo58: "58 篇文件清单 / 缓存",
};

function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes.toString().padStart(2, "0")}:${rest.toString().padStart(2, "0")}`;
}

export default function LiteratureScreen({
  profile,
  files,
  sourceMode,
  analyzing,
  stage,
  elapsedSec,
  loadingDemo,
  error,
  errors,
  run,
  onBack,
  onViewResults,
  onFilesSelected,
  onRemoveFile,
  onUseDemo,
  onStart,
  onCancel,
}: LiteratureScreenProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tooMany = sourceMode === "own" && files.length > 100;
  const cacheUpload =
    sourceMode === "own" && !run && files.length > 10 && files.length <= 100;
  const noFiles = !analyzing && !files.length;
  const demo10Busy = loadingDemo === 10;
  const demo58Busy = loadingDemo === 58;
  const progressPercent = analyzing
    ? Math.min(96, Math.round((stage / STAGES.length) * 100))
    : stage >= STAGES.length
      ? 100
      : Math.round((stage / STAGES.length) * 100);
  const completedWithStage = stage >= STAGES.length;

  function chooseFiles() {
    if (analyzing || loadingDemo) return;
    fileInputRef.current?.click();
  }

  return (
    <section>
      <div className="row between page-head">
        <div>
          <div className="eyebrow">步骤 2 / 3</div>
          <h1>上传文献</h1>
          <p className="lede">
            1–10 篇文本型 PDF 走真实解析；11–58 篇仅生成上传清单并返回缓存结果，不解析正文、不调用 LLM；单次最多 100 个文件。也可以载入静态 58 篇演示清单。
          </p>
        </div>
        <div className="row">
          <button type="button" className="btn secondary" onClick={onBack} disabled={analyzing}>
            返回画像
          </button>
          {run ? (
            <button type="button" className="btn primary" onClick={onViewResults}>
              查看结果
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              onClick={onStart}
              disabled={analyzing || noFiles || tooMany || Boolean(loadingDemo)}
            >
              {analyzing ? "分析中…" : "开始分析"}
            </button>
          )}
        </div>
      </div>

      {sourceMode === "demo58" && (
        <div className="banner" role="note">
          <span className="badge demo">58 文件清单 / 缓存</span>
          <div>
            <strong>58 个文件名仅用于验证上传与列表，不会解析 58 篇正文。</strong>
            点击开始分析会加载预置的 10 篇演示缓存结果；结果页会继续标注“58 篇仅清单/缓存”。
          </div>
        </div>
      )}
      {sourceMode === "demo10" && (
        <div className="banner" role="note">
          <span className="badge demo">演示缓存</span>
          <div>
            <strong>演示语料为预置缓存，运行时不实际解析文件，也不调用 LLM。</strong>
            缓存由课堂语料源 PDF 离线解析生成，元数据与引用已通过精确匹配；包含 10 篇演示文献与 1 个文本不可提取的 PDF 样例，用于验证容错。
          </div>
        </div>
      )}

      {error && (
        <div className="banner danger" role="alert">
          <span className="badge failed">分析失败</span>
          <div>
            <strong>{error}</strong>
            {errors.length > 0 && (
              <ul className="error-list">
                {errors.slice(0, 6).map((entry, index) => (
                  <li key={`${entry.file_name ?? entry.scope}-${index}`}>
                    {entry.file_name ? `${entry.file_name}：` : ""}
                    {entry.message}
                  </li>
                ))}
                {errors.length > 6 && <li>另有 {errors.length - 6} 条错误，请查看文件状态。</li>}
              </ul>
            )}
            <div className="row banner-actions">
              <button
                type="button"
                className="btn secondary small"
                onClick={() => onUseDemo(10)}
                disabled={Boolean(loadingDemo) || analyzing}
              >
                改用演示 10 篇
              </button>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => onUseDemo(58)}
                disabled={Boolean(loadingDemo) || analyzing}
              >
                载入 58 篇缓存
              </button>
              {run === null && (
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={analyzing}
                >
                  重新选择 PDF
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {tooMany && !analyzing && (
        <div className="banner danger" role="alert">
          <span className="badge failed">超过上限</span>
          <div>
            本次选择了 {files.length} 个文件。单次最多 100 个；1–10 篇真实解析，11–58 篇使用上传清单/缓存。
          </div>
        </div>
      )}

      {analyzing && (
        <div className="card progress-card section-gap">
          <div className="row between">
            <div>
              <div className="eyebrow">分析中 · {SOURCE_LABEL[sourceMode ?? "own"]}</div>
              <h2>正在把文献变成证据与缺口</h2>
              <p className="lede">
                {sourceMode === "own"
                ? files.length > 10
                  ? `本次上传 ${files.length} 个文件：将返回上传清单/缓存结果，不解析正文、不调用 LLM。完成前请勿关闭页面。`
                  : "真实分析会解析 PDF、调用 LLM、校验原文引用并生成缺口。进度为阶段性估计，完成前请勿关闭页面。"
                : "正在载入演示缓存并模拟四个阶段；不会调用 LLM。"}
              </p>
            </div>
            <span className="badge">{files.length} 个文件</span>
          </div>
          <div
            className="progress-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            aria-label="分析进度"
          >
            <div className="progress-fill" style={{ width: `${progressPercent}%` }} />
          </div>
          <div className="stage-list">
            {STAGES.map((label, index) => {
              const done = index < stage;
              const current = analyzing && index === stage;
              return (
                <div
                  className={`stage ${done ? "done" : ""} ${current ? "current" : ""}`}
                  key={label}
                >
                  {index + 1}. {label}
                </div>
              );
            })}
          </div>
          <div className="row between">
            <span className="small muted">
              已进行 {formatElapsed(elapsedSec)} · 已完成 {Math.min(stage, STAGES.length)} / 4 阶段
            </span>
            <button type="button" className="btn secondary" onClick={onCancel}>
              取消分析
            </button>
          </div>
        </div>
      )}

      <div className="note session-note" role="note">
        刷新或关闭页面会丢失当前会话、未导出的分析结果与接受/驳回状态。需要保留时请先在结果页导出 Markdown。
      </div>

      {cacheUpload && !analyzing && (
        <div className="banner" role="note">
          <span className="badge demo">上传清单 / 缓存</span>
          <div>
            <strong>本次选择了 {files.length} 个文件。</strong>
            11–100 篇只返回上传清单与缓存结果，不解析正文、不调用 LLM；验收缓存范围为 11–58 篇，单次最多 100 个文件。结果页会明确标注“未解析正文”。
          </div>
        </div>
      )}

      <div className="grid-2 section-gap">
        <div className="card">
          <div className="row between">
            <div>
              <h2>文献清单</h2>
              <p className="small muted">
                当前画像：{profile.direction}
                {sourceMode ? ` · ${SOURCE_LABEL[sourceMode]}` : ""}
              </p>
            </div>
            <span className="chip">{files.length} 个文件</span>
          </div>

          <div className="upload-zone section-gap-sm">
            <div>
              <strong>
                {sourceMode === "own" ? "已选择自备 PDF" : "选择自备 PDF，或载入演示语料"}
              </strong>
              <div className="help">
                支持文本型 PDF，可多选；1–10 篇真实解析，11–100 篇仅缓存/清单，单次最多 100 个文件。扫描版、加密或图片型 PDF 会逐文件失败。
              </div>
              <div className="help">
                文件在服务端内存中处理，不写入磁盘；真实分析会把必要文本片段发送至第三方 LLM API。
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              hidden
              onChange={(event) => {
                const selected = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (selected.length) onFilesSelected(selected);
              }}
            />
            <div className="actions">
              <button
                type="button"
                className="btn primary"
                onClick={chooseFiles}
                disabled={analyzing || Boolean(loadingDemo)}
              >
                选择 PDF 文件
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => onUseDemo(10)}
                disabled={analyzing || Boolean(loadingDemo)}
              >
                {demo10Busy ? "载入演示中…" : "使用演示 10 篇（含 1 无文本）"}
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => onUseDemo(58)}
                disabled={analyzing || Boolean(loadingDemo)}
              >
                {demo58Busy ? "载入清单中…" : "载入 58 篇课程语料清单"}
              </button>
            </div>
          </div>

          <div className={`file-list ${files.length > 12 ? "scroll" : ""}`}>
            {files.length ? (
              files.map((file, index) => {
                const statusClass =
                  file.status === "failed"
                    ? "failed"
                    : file.status === "partial"
                      ? "partial"
                      : file.status === "listed"
                        ? "listed"
                        : "";
                const removable =
                  sourceMode === "own" && !analyzing && !run && file.status !== "listed";
                return (
                  <div className={`file-row ${statusClass}`} key={`${file.file_id}-${file.name}`}>
                    <div className="file-main">
                      <div className="file-name" title={file.name}>
                        {file.name}
                      </div>
                      <div className="file-meta">
                        {file.meta}
                        {file.error ? <span className="file-error"> · {file.error}</span> : null}
                      </div>
                    </div>
                    <FileStatusBadge status={file.status} />
                    {removable ? (
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => onRemoveFile(index)}
                        aria-label={`移除 ${file.name}`}
                      >
                        移除
                      </button>
                    ) : (
                      <span className="file-index">{index + 1}</span>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="empty">
                <strong>还没有文献</strong>
                <span className="small">
                  选择自备 PDF，或载入演示 10 篇 / 58 篇清单。演示文件不会现场解析正文。
                </span>
              </div>
            )}
          </div>

          {sourceMode === "demo58" && files.length > 0 && (
            <p className="help section-gap-sm">
              下方 {files.length} 个文件均为“仅清单”；真实解析只对 1–10 篇自备 PDF 生效，11–100 篇只返回清单/缓存。
            </p>
          )}
        </div>

        <aside className="card soft">
          <h2>分析会做什么？</h2>
          <ul className="side-list">
            <li>解析文本 → 抽取问题/方法/数据/发现/局限/未来工作 → 生成 5 类缺口。</li>
            <li>每条缺口必须带可精确匹配的原文证据；无证据的推断不会进入结果。</li>
            <li>每个缺口可按需生成 3 个选题，覆盖方法与设计、数据计划、可行性、风险。</li>
            <li>所有选择由你接受/驳回；Markdown 只导出接受项，并附证据附录。</li>
          </ul>
          <div className="spacer-14" />
          <div className="info-box">
            <strong>演示与真实分析的边界</strong>
            <p>
              演示 10 篇：10 篇源 PDF 缓存 + 1 个文本不可提取样例；元数据与证据已按源 PDF 校验，不调用 LLM。
            </p>
            <p>
              演示 58 篇：只返回 58 个真实文件名与缓存结果；不会现场解析 58 篇正文。
            </p>
            <p>真实上传：1–10 篇需要配置 API Key；11–100 篇只列出上传清单并返回缓存结果，不解析正文、不需要 Key。</p>
          </div>
          <div className="note">
            隐私：上传文件只在本机服务进程内临时处理，不落盘；但真实分析会把必要文献片段发送到第三方 LLM API。请勿上传涉密或未授权文献。
          </div>
        </aside>
      </div>

      <footer className="inline-note">
        {completedWithStage && !analyzing
          ? "分析已完成，可查看结果。"
          : "会话仅保存在当前页面内存中；刷新、关闭或重置会清空画像、文件清单、结果与接受/驳回状态。"}
      </footer>
    </section>
  );
}
