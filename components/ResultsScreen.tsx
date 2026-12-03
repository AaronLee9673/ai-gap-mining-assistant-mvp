"use client";

import { useCallback, useMemo, useState } from "react";
import type {
  AnalysisRun,
  Confidence,
  Evidence,
  Gap,
  GapType,
  Topic,
} from "@/lib/schema";
import {
  GAP_TYPES,
  GAP_TYPE_KEYS,
  SCHEMA_VERSION,
} from "@/lib/schema";
import { buildMarkdown, exportFileName } from "@/lib/markdown";
import EvidenceDrawer from "./EvidenceDrawer";
import { ConfidenceBadge, FeasibilityChips, SupportBadge } from "./ui";

type ResultTab = "gaps" | "topics" | "papers" | "export";

interface ResultsScreenProps {
  run: AnalysisRun;
  acceptedGaps: Set<string>;
  rejectedGaps: Set<string>;
  acceptedTopics: Set<string>;
  rejectedTopics: Set<string>;
  onAcceptGap: (gapId: string) => void;
  onRejectGap: (gapId: string) => void;
  onAcceptTopic: (topicId: string) => void;
  onRejectTopic: (topicId: string) => void;
  onGenerateTopics: (gapId: string) => Promise<Topic[]>;
  onReset: () => void;
  onBackToLiterature: () => void;
  showToast: (message: string, type?: "success" | "error" | "warn" | "info") => void;
}

const TABS: Array<[ResultTab, string]> = [
  ["gaps", "① 缺口看板"],
  ["topics", "② 选题建议"],
  ["papers", "支撑 · 论文与证据"],
  ["export", "③ 导出"],
];

function evidenceByIdMap(evidence: Evidence[]): Map<string, Evidence> {
  return new Map(evidence.map((entry) => [entry.evidence_id, entry]));
}

function gapsWithTopics(topics: Topic[]): Set<string> {
  return new Set(topics.map((topic) => topic.gap_id));
}

function byRankScoreDesc<T extends { rank_score: number }>(left: T, right: T): number {
  return right.rank_score - left.rank_score;
}

export default function ResultsScreen({
  run,
  acceptedGaps,
  rejectedGaps,
  acceptedTopics,
  rejectedTopics,
  onAcceptGap,
  onRejectGap,
  onAcceptTopic,
  onRejectTopic,
  onGenerateTopics,
  onReset,
  onBackToLiterature,
  showToast,
}: ResultsScreenProps) {
  const [activeTab, setActiveTab] = useState<ResultTab>("gaps");
  const [filterType, setFilterType] = useState<"all" | GapType>("all");
  const [filterConfidence, setFilterConfidence] = useState<"all" | Confidence>("all");
  const [selectedGapId, setSelectedGapId] = useState<string | null>(
    () => [...run.gaps].sort(byRankScoreDesc)[0]?.gap_id ?? null,
  );
  const [expandedPaperId, setExpandedPaperId] = useState<string | null>(null);
  const [drawerEvidenceId, setDrawerEvidenceId] = useState<string | null>(null);
  const [generatingGapId, setGeneratingGapId] = useState<string | null>(null);
  const [topicErrors, setTopicErrors] = useState<Record<string, string>>({});

  const evidenceMap = useMemo(() => evidenceByIdMap(run.evidence), [run.evidence]);
  const paperMap = useMemo(
    () => new Map(run.papers.map((paper) => [paper.paper_id, paper])),
    [run.papers],
  );
  const sortedGaps = useMemo(() => [...run.gaps].sort(byRankScoreDesc), [run.gaps]);
  const topicsByGap = useMemo(() => {
    const map = new Map<string, Topic[]>();
    run.topics.forEach((topic) => {
      const list = map.get(topic.gap_id) ?? [];
      list.push(topic);
      map.set(topic.gap_id, list);
    });
    map.forEach((list) => list.sort(byRankScoreDesc));
    return map;
  }, [run.topics]);
  const gapIdsWithTopics = useMemo(() => gapsWithTopics(run.topics), [run.topics]);
  const allGapTypes = new Set(run.gaps.map((gap) => gap.type));
  const acceptedGapList = sortedGaps.filter((gap) => acceptedGaps.has(gap.gap_id));
  const acceptedTopicList = run.topics
    .filter((topic) => acceptedTopics.has(topic.topic_id))
    .sort(byRankScoreDesc);
  const rejectedGapList = sortedGaps.filter((gap) => rejectedGaps.has(gap.gap_id));
  const rejectedTopicList = run.topics
    .filter((topic) => rejectedTopics.has(topic.topic_id))
    .sort(byRankScoreDesc);
  const acceptedCount = acceptedGapList.length + acceptedTopicList.length;

  const filteredGaps = sortedGaps.filter(
    (gap) =>
      (filterType === "all" || gap.type === filterType) &&
      (filterConfidence === "all" || gap.confidence === filterConfidence),
  );
  const activeGap =
    filteredGaps.find((gap) => gap.gap_id === selectedGapId) ?? filteredGaps[0] ?? null;
  const activeTopics = activeGap ? topicsByGap.get(activeGap.gap_id) ?? [] : [];
  const drawerEvidence = drawerEvidenceId ? evidenceMap.get(drawerEvidenceId) ?? null : null;
  const drawerPaper = drawerEvidence ? paperMap.get(drawerEvidence.paper_id) ?? null : null;

  const selection = {
    acceptedGaps: Array.from(acceptedGaps),
    acceptedTopics: Array.from(acceptedTopics),
    rejectedGaps: Array.from(rejectedGaps),
    rejectedTopics: Array.from(rejectedTopics),
  };
  const markdown = useMemo(
    () => buildMarkdown(run, selection),
    // Set values are represented via the sorted arrays below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      run,
      acceptedCount,
      acceptedGapList.map((gap) => gap.gap_id).join("|"),
      acceptedTopicList.map((topic) => topic.topic_id).join("|"),
      rejectedGapList.map((gap) => gap.gap_id).join("|"),
      rejectedTopicList.map((topic) => topic.topic_id).join("|"),
    ],
  );

  const closeDrawer = useCallback(() => setDrawerEvidenceId(null), []);

  function openEvidence(id: string) {
    setDrawerEvidenceId(id);
  }

  function viewPaper(paperId: string) {
    setDrawerEvidenceId(null);
    setExpandedPaperId(paperId);
    setActiveTab("papers");
    window.setTimeout(() => {
      document.getElementById("result-tab-panel")?.scrollIntoView({ block: "start" });
    }, 0);
  }

  function tabCount(tab: ResultTab): number {
    if (tab === "gaps") return run.gaps.length;
    if (tab === "topics") return run.topics.length;
    if (tab === "papers") return run.papers.length;
    return acceptedCount;
  }

  async function generateTopicsForGap(gapId: string) {
    if (generatingGapId) return;
    setGeneratingGapId(gapId);
    setTopicErrors((previous) => {
      const next = { ...previous };
      delete next[gapId];
      return next;
    });
    try {
      const topics = await onGenerateTopics(gapId);
      setSelectedGapId(gapId);
      setActiveTab("topics");
      showToast(`已生成 ${topics.length} 个选题，可逐条接受或驳回。`, "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "选题生成失败，请稍后重试。";
      setTopicErrors((previous) => ({ ...previous, [gapId]: message }));
      showToast(message, "error");
    } finally {
      setGeneratingGapId(null);
    }
  }

  function copyMarkdown() {
    if (!markdown) {
      showToast("请先接受至少 1 条缺口或选题，再复制。", "warn");
      return;
    }
    const done = () => showToast("Markdown 已复制。", "success");
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(markdown).then(done).catch(() => fallbackCopy(markdown, done));
    } else {
      fallbackCopy(markdown, done);
    }
  }

  function fallbackCopy(text: string, done: () => void) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand("copy");
      done();
    } catch {
      showToast("复制失败，请手动选择预览文本。", "error");
    }
    textarea.remove();
  }

  function downloadMarkdown() {
    if (!markdown) {
      showToast("请先接受至少 1 条缺口或选题，再导出。", "warn");
      return;
    }
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = exportFileName(run);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Markdown 已开始下载，仅包含接受的项。", "success");
  }

  function renderGapEvidence(gap: Gap) {
    const evidence = gap.evidence_ids
      .map((id) => evidenceMap.get(id))
      .filter((entry): entry is Evidence => Boolean(entry));
    if (!evidence.length) {
      return <div className="empty small">该缺口没有通过校验的证据，因此不会进入结果。</div>;
    }
    return (
      <div className="evidence-list">
        {evidence.map((entry) => {
          const paper = paperMap.get(entry.paper_id);
          return (
            <button
              type="button"
              className="evidence-item evidence-button"
              key={entry.evidence_id}
              onClick={() => openEvidence(entry.evidence_id)}
            >
              <div className="quote">“{entry.quote}”</div>
              <div className="evidence-meta">
                <span>{paper?.title ?? entry.paper_id}</span>
                <span>·</span>
                <span>
                  PDF p.{entry.locator.pdf_page} · 第 {entry.locator.paragraph} 段
                </span>
                <span>·</span>
                <SupportBadge support={entry.support} />
                <span className="evidence-open-hint">查看证据抽屉 →</span>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  function gapDetail(gap: Gap) {
    const accepted = acceptedGaps.has(gap.gap_id);
    const rejected = rejectedGaps.has(gap.gap_id);
    const topics = topicsByGap.get(gap.gap_id) ?? [];
    const generating = generatingGapId === gap.gap_id;
    const topicError = topicErrors[gap.gap_id];
    return (
      <div className="detail-block">
        <div>
          <div className="row between">
            <h2>{gap.statement}</h2>
            <span className="score">{gap.rank_score} 分</span>
          </div>
          <div className="gap-meta section-gap-sm">
            <span className="badge type">{gap.type_label}</span>
            <ConfidenceBadge confidence={gap.confidence} withReview />
            {accepted && <span className="badge accepted">已接受</span>}
            {rejected && <span className="badge rejected">已驳回</span>}
          </div>
          <p className="small muted section-gap-sm">{GAP_TYPES[gap.type].meaning}</p>
          {gap.confidence === "low" && (
            <p className="low-note">低置信度：仅单篇/弱证据，请打开原文核对后再决定是否采用。</p>
          )}
        </div>

        <div>
          <h3>为什么是缺口</h3>
          <p className="muted">{gap.rationale}</p>
        </div>

        <div>
          <h3>排序三因子</h3>
          <div className="row">
            <span className="chip">证据 {gap.rank_factors.evidence}/3</span>
            <span className="chip">画像 {gap.rank_factors.profile}/4</span>
            <span className="chip">可行性 {gap.rank_factors.feasibility}/3</span>
          </div>
          <p className="small muted section-gap-sm">{gap.rank_reason}</p>
        </div>

        <div>
          <h3>涉及文献</h3>
          <div className="row">
            {gap.paper_ids.map((paperId) => (
              <button
                type="button"
                className="chip paper-chip"
                key={paperId}
                onClick={() => viewPaper(paperId)}
              >
                {paperMap.get(paperId)?.title ?? paperId}
              </button>
            ))}
          </div>
        </div>

        <div>
          <h3>原文证据</h3>
          {renderGapEvidence(gap)}
        </div>

        {topicError && (
          <div className="banner danger" role="alert">
            <span className="badge failed">生成失败</span>
            <div>{topicError}</div>
          </div>
        )}

        <p className="small muted">只有接受的缺口/选题会进入导出；驳回项会单独列出。</p>
        <div className="actions-bar">
          <button
            type="button"
            className={`btn ${accepted ? "secondary" : "primary"}`}
            onClick={() => onAcceptGap(gap.gap_id)}
          >
            {accepted ? "取消接受缺口" : "接受缺口"}
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => onRejectGap(gap.gap_id)}
          >
            {rejected ? "取消驳回" : "驳回缺口"}
          </button>
          {topics.length ? (
            <button
              type="button"
              className={`btn ${accepted ? "primary" : "secondary"}`}
              onClick={() => {
                setSelectedGapId(gap.gap_id);
                setActiveTab("topics");
              }}
            >
              查看 {topics.length} 个选题
            </button>
          ) : (
            <button
              type="button"
              className={`btn ${accepted ? "primary" : "secondary"}`}
              onClick={() => generateTopicsForGap(gap.gap_id)}
              disabled={Boolean(generatingGapId)}
            >
              {generating ? "生成选题中…" : "生成 3 个选题"}
            </button>
          )}
        </div>
      </div>
    );
  }

  function renderGapsTab() {
    if (!sortedGaps.length) {
      return (
        <div className="empty">
          <strong>证据不足，未形成研究缺口</strong>
          <span className="small">
            当前文献没有生成通过精确引用校验的缺口。可补充文献、放宽主题或修改研究画像后重试。
          </span>
          <div className="row">
            <button type="button" className="btn secondary small" onClick={onBackToLiterature}>
              返回文献页补充
            </button>
            <button type="button" className="btn ghost small" onClick={() => setActiveTab("papers")}>
              查看论文与证据
            </button>
          </div>
        </div>
      );
    }

    let gapList;
    if (filteredGaps.length) {
      gapList = filteredGaps.map((gap) => {
        const accepted = acceptedGaps.has(gap.gap_id);
        const rejected = rejectedGaps.has(gap.gap_id);
        const topicCount = topicsByGap.get(gap.gap_id)?.length ?? 0;
        return (
          <button
            type="button"
            className={`gap-item ${activeGap?.gap_id === gap.gap_id ? "selected" : ""}`}
            key={gap.gap_id}
            onClick={() => setSelectedGapId(gap.gap_id)}
          >
            <div className="gap-title">{gap.statement}</div>
            <div className="gap-meta">
              <span className="badge type">{gap.type_label}</span>
              <ConfidenceBadge confidence={gap.confidence} />
              {accepted && <span className="badge accepted">已接受</span>}
              {rejected && <span className="badge rejected">已驳回</span>}
              <span className="small muted">证据 {gap.evidence_ids.length} 条</span>
              {topicCount > 0 && <span className="small muted">选题 {topicCount} 个</span>}
              <span className="score">{gap.rank_score} 分</span>
            </div>
          </button>
        );
      });
    } else {
      gapList = (
        <div className="empty">
          <strong>没有匹配的缺口</strong>
          <span className="small">试试清除类型/置信度筛选。</span>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => {
              setFilterType("all");
              setFilterConfidence("all");
            }}
          >
            清除筛选
          </button>
        </div>
      );
    }

    return (
      <>
        <details className="info-box">
          <summary>什么是研究缺口？置信度怎么判？</summary>
          <p>
            研究缺口 = 现有文献<strong>尚未回答 / 回答不足 / 方法有局限 / 结论冲突</strong>的问题。它既可能是“这个问题还没被研究”，也可能是“研究方法有缺陷”。
          </p>
          <ul>
            {GAP_TYPE_KEYS.map((key) => (
              <li key={key}>
                <strong>{GAP_TYPES[key].label}</strong>：{GAP_TYPES[key].meaning}
              </li>
            ))}
          </ul>
          <p>
            <strong>置信度口径</strong>：高 = 至少 2 篇独立文献明确证据且结论一致；中 = 1 篇明确或 2 篇间接；低 = 单篇弱证据。仅模型推断、无原文证据的结论不会显示。
          </p>
        </details>

        <div className="filters">
          <label>
            类型
            <select
              value={filterType}
              onChange={(event) => setFilterType(event.target.value as "all" | GapType)}
            >
              <option value="all">全部类型</option>
              {GAP_TYPE_KEYS.map((key) => (
                <option value={key} key={key}>
                  {GAP_TYPES[key].label}
                </option>
              ))}
            </select>
          </label>
          <label>
            置信度
            <select
              value={filterConfidence}
              onChange={(event) =>
                setFilterConfidence(event.target.value as "all" | Confidence)
              }
            >
              <option value="all">全部置信度</option>
              <option value="high">高</option>
              <option value="medium">中</option>
              <option value="low">低</option>
            </select>
          </label>
          <span className="small muted">共 {filteredGaps.length} 条；无证据的缺口不会出现。</span>
        </div>

        <div className="grid-result">
          <div className="gap-list">{gapList}</div>
          <div className="card">{activeGap ? gapDetail(activeGap) : (
            <div className="empty">
              <strong>选择一条缺口</strong>
              <span className="small">左侧列表中的缺口可打开详情与证据。</span>
            </div>
          )}</div>
        </div>
      </>
    );
  }

  function renderTopicsTab() {
    if (!sortedGaps.length) {
      return (
        <div className="empty">
          <strong>还没有可生成选题的缺口</strong>
          <span className="small">先补充文献并生成有证据的缺口，再为缺口生成 3 个选题。</span>
          <button type="button" className="btn secondary small" onClick={onBackToLiterature}>
            返回文献页
          </button>
        </div>
      );
    }

    const gap = sortedGaps.find((entry) => entry.gap_id === selectedGapId) ?? sortedGaps[0];
    const topics = topicsByGap.get(gap.gap_id) ?? [];
    const generating = generatingGapId === gap.gap_id;
    const topicError = topicErrors[gap.gap_id];
    return (
      <>
        <div className="row between page-subhead">
          <div>
            <h2>选题建议</h2>
            <p className="small muted">
              每个缺口生成恰好 3 个选题，含 7 个字段；接受/驳回随时可改。可行性按数据/技能/时间/导师四维判断。
            </p>
          </div>
          <div className="row">
            {acceptedTopics.size > 0 && (
              <button
                type="button"
                className="btn primary small"
                onClick={() => setActiveTab("export")}
              >
                下一步：导出（{acceptedTopics.size}）
              </button>
            )}
            <button
              type="button"
              className="btn secondary small"
              onClick={() => setActiveTab("gaps")}
            >
              返回缺口
            </button>
          </div>
        </div>

        <div className="gap-picker" role="group" aria-label="选择缺口查看选题">
          {sortedGaps.map((entry) => {
            const count = topicsByGap.get(entry.gap_id)?.length ?? 0;
            return (
              <button
                type="button"
                className={`chip-btn ${entry.gap_id === gap.gap_id ? "active" : ""}`}
                key={entry.gap_id}
                onClick={() => setSelectedGapId(entry.gap_id)}
              >
                {entry.short}
                <span className="chip-count">
                  {count ? `${count} 个选题` : "未生成"}
                </span>
              </button>
            );
          })}
        </div>

        <div className="card section-gap-sm">
          <div className="row between">
            <div>
              <div className="eyebrow">当前缺口 · {gap.type_label}</div>
              <h3>{gap.statement}</h3>
              <div className="gap-meta section-gap-sm">
                <ConfidenceBadge confidence={gap.confidence} withReview />
                <span className="chip">证据 {gap.evidence_ids.length} 条</span>
                {gapIdsWithTopics.has(gap.gap_id) && <span className="chip ok">已有选题</span>}
              </div>
            </div>
            {!topics.length && (
              <button
                type="button"
                className="btn primary"
                onClick={() => generateTopicsForGap(gap.gap_id)}
                disabled={Boolean(generatingGapId)}
              >
                {generating ? "生成选题中…" : "生成 3 个选题"}
              </button>
            )}
          </div>

          {topicError && (
            <div className="banner danger section-gap-sm" role="alert">
              <span className="badge failed">生成失败</span>
              <div>{topicError}</div>
            </div>
          )}

          {topics.length ? (
            <div className="topic-grid section-gap-sm">
              {topics.map((topic, topicIndex) => {
                const accepted = acceptedTopics.has(topic.topic_id);
                const rejected = rejectedTopics.has(topic.topic_id);
                return (
                  <article
                    className={`topic-card ${accepted ? "accepted" : ""} ${rejected ? "rejected" : ""}`}
                    key={topic.topic_id}
                  >
                    <div className="row between">
                      <div className="topic-title">{topic.title}</div>
                      <span className="score">{topic.rank_score} 分</span>
                    </div>
                    <div className="gap-meta">
                      {accepted && <span className="badge accepted">已接受</span>}
                      {rejected && <span className="badge rejected">已驳回</span>}
                      <span className="badge">选题 {topicIndex + 1}/3</span>
                    </div>
                    <div className="topic-fields">
                      <div className="field-block">
                        <div className="label">研究问题</div>
                        <div className="value">{topic.research_question}</div>
                      </div>
                      <div className="field-block">
                        <div className="label">与缺口/证据的对应</div>
                        <div className="value">{topic.gap_link}</div>
                      </div>
                      <div className="field-block">
                        <div className="label">方法与设计</div>
                        <div className="value">{topic.method}</div>
                      </div>
                      <div className="field-block">
                        <div className="label">数据计划</div>
                        <div className="value">{topic.data_plan}</div>
                      </div>
                      <div className="field-block">
                        <div className="label">可行性</div>
                        <FeasibilityChips feasibility={topic.feasibility} />
                      </div>
                      <div className="field-block">
                        <div className="label">风险与应对</div>
                        <div className="value">{topic.risks.join("；")}</div>
                      </div>
                    </div>
                    <div className="topic-meta">
                      <p className="small muted">排序理由：{topic.rank_reason}</p>
                      {topic.profile_constraints.length > 0 && (
                        <p className="small muted">
                          画像约束：{topic.profile_constraints.join("；")}
                        </p>
                      )}
                      <div className="row">
                        <span className="small muted">证据：</span>
                        {topic.evidence_ids.map((id) => {
                          const entry = evidenceMap.get(id);
                          return entry ? (
                            <button
                              type="button"
                              className="chip evidence-chip"
                              key={id}
                              onClick={() => openEvidence(id)}
                            >
                              {id}
                            </button>
                          ) : (
                            <span className="chip" key={id}>
                              {id}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <div className="actions-bar">
                      <button
                        type="button"
                        className={`btn small ${accepted ? "secondary" : "primary"}`}
                        onClick={() => onAcceptTopic(topic.topic_id)}
                      >
                        {accepted ? "取消接受" : "接受选题"}
                      </button>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => onRejectTopic(topic.topic_id)}
                      >
                        {rejected ? "取消驳回" : "驳回选题"}
                      </button>
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => {
                          setSelectedGapId(gap.gap_id);
                          setActiveTab("gaps");
                        }}
                      >
                        查看缺口证据
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : generating ? (
            <div className="topic-skeleton section-gap-sm" aria-live="polite">
              <div className="skeleton-line" />
              <div className="skeleton-line short" />
              <p className="small muted">正在为当前缺口生成恰好 3 个选题，并校验证据引用…</p>
            </div>
          ) : (
            <div className="empty section-gap-sm">
              <strong>还没有生成选题</strong>
              <span className="small">点击上方按钮，为该缺口生成 3 个有证据依据的选题。</span>
            </div>
          )}
        </div>
      </>
    );
  }

  function renderPapersTab() {
    return (
      <>
        <div className="row between page-subhead">
          <div>
            <h2>论文与证据</h2>
            <p className="small muted">
              {run.mode === "demo58"
                ? `展示 10 篇演示缓存的论文抽取结果；本次清单 ${run.stats.total_files} 个文件未被解析正文。`
                : "点击展开查看问题/方法/数据/发现/局限/未来工作；缺失字段显示“未抽取”，不编造。"}
            </p>
          </div>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => setActiveTab("gaps")}
          >
            返回缺口
          </button>
        </div>
        {run.papers.length ? (
          <div className="paper-grid">
            {run.papers.map((paper) => {
              const expanded = expandedPaperId === paper.paper_id;
              const paperEvidence = run.evidence.filter(
                (entry) => entry.paper_id === paper.paper_id,
              );
              if (paper.parse_status === "failed") {
                return (
                  <article className="paper-card failed" key={paper.paper_id}>
                    <div className="row between">
                      <div>
                        <div className="paper-title">{paper.title}</div>
                        <div className="paper-meta">{paper.file_name}</div>
                      </div>
                      <span className="badge failed">解析失败</span>
                    </div>
                    <p className="small">
                      {paper.failure_reason || "该文件解析失败，未进入证据与缺口分析。"}
                    </p>
                    {paper.demo_note && <p className="small muted">{paper.demo_note}</p>}
                  </article>
                );
              }
              return (
                <article className="paper-card" key={paper.paper_id}>
                  <div className="row between">
                    <div>
                      <div className="paper-title">{paper.title}</div>
                      <div className="paper-meta">
                        {paper.authors.join("、") || "作者未知"} · {paper.year ?? "年份未知"} ·{" "}
                        {paper.language === "zh"
                          ? "中文"
                          : paper.language === "en"
                            ? "英文"
                            : paper.language === "mixed"
                              ? "中英混合"
                              : "语言未知"}
                      </div>
                    </div>
                    <span
                      className={`badge ${
                        paper.parse_status === "partial" ? "medium" : "high"
                      }`}
                    >
                      {paper.parse_status === "partial" ? "部分成功" : "解析成功"}
                    </span>
                  </div>
                  <div className="row">
                    <span className="chip">证据 {paperEvidence.length} 条</span>
                    <span className="chip">文本质量 {paper.text_quality}</span>
                    {paperEvidence[0] && (
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => openEvidence(paperEvidence[0].evidence_id)}
                      >
                        查看首条证据
                      </button>
                    )}
                  </div>
                  {paper.extraction_error && (
                    <p className="small file-error">{paper.extraction_error}</p>
                  )}
                  {paper.demo_note && <p className="small muted">{paper.demo_note}</p>}
                  <button
                    type="button"
                    className="btn secondary small"
                    onClick={() => setExpandedPaperId(expanded ? null : paper.paper_id)}
                  >
                    {expanded ? "收起详情" : "展开详情"}
                  </button>
                  {expanded && (
                    <div className="paper-fields">
                      {[
                        ["研究问题", paper.research_question],
                        ["方法", paper.method],
                        ["数据/样本", paper.data],
                        ["主要发现", paper.findings],
                        ["局限", paper.limitations],
                        ["作者未来工作", paper.future_work],
                      ].map(([label, value]) => (
                        <div className="field-block" key={label}>
                          <div className="label">{label}</div>
                          <div className="value">{value}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="empty">
            <strong>没有论文卡片</strong>
            <span className="small">解析成功的文献才会出现在这里。</span>
          </div>
        )}
      </>
    );
  }

  function renderExportTab() {
    return (
      <>
        <div className="row between page-subhead">
          <div>
            <h2>导出</h2>
            <p className="small muted">
              Markdown 只包含你接受的缺口与选题；被驳回项单独列出，证据附录可离线核对。
            </p>
          </div>
          <div className="row">
            <span className="small muted">仅导出接受项</span>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => setActiveTab("gaps")}
            >
              继续审阅
            </button>
            <button
              type="button"
              className="btn secondary small"
              onClick={copyMarkdown}
              disabled={!acceptedCount}
            >
              复制 Markdown
            </button>
            <button
              type="button"
              className="btn primary small"
              onClick={downloadMarkdown}
              disabled={!acceptedCount}
            >
              下载 Markdown
            </button>
          </div>
        </div>

        <div className="grid-2 export-grid">
          <div className="card">
            <div className="row between">
              <h3>已接受</h3>
              <span className="badge accepted">{acceptedCount} 项</span>
            </div>
            <div className="row section-gap-sm">
              <span className="chip">缺口 {acceptedGapList.length}</span>
              <span className="chip">选题 {acceptedTopicList.length}</span>
              <span className="chip">驳回缺口 {rejectedGapList.length}</span>
              <span className="chip">驳回选题 {rejectedTopicList.length}</span>
            </div>
            {acceptedCount ? (
              <ul className="side-list">
                {acceptedGapList.map((gap) => (
                  <li key={gap.gap_id}>{gap.statement}</li>
                ))}
                {acceptedTopicList.map((topic) => (
                  <li key={topic.topic_id}>{topic.title}</li>
                ))}
              </ul>
            ) : (
              <div className="empty section-gap-sm">
                <strong>还没有接受任何缺口或选题</strong>
                <span className="small">
                  去缺口看板接受至少 1 条缺口，或在选题页接受一个选题后，才能导出。
                </span>
                <div className="row">
                  <button
                    type="button"
                    className="btn secondary small"
                    onClick={() => setActiveTab("gaps")}
                  >
                    去缺口看板
                  </button>
                  <button
                    type="button"
                    className="btn secondary small"
                    onClick={() => setActiveTab("topics")}
                  >
                    去选题
                  </button>
                </div>
              </div>
            )}
            <div className="spacer-14" />
            <p className="help">
              导出包含：画像摘要、数据与方法/局限、接受缺口、接受选题、证据附录、被驳回项与版本信息。
            </p>
            <div className="spacer-10" />
            <div className="row">
              <button
                type="button"
                className="btn secondary small"
                onClick={copyMarkdown}
                disabled={!acceptedCount}
              >
                复制 Markdown
              </button>
              <button
                type="button"
                className="btn primary small"
                onClick={downloadMarkdown}
                disabled={!acceptedCount}
              >
                下载 Markdown
              </button>
            </div>
            {!acceptedCount && (
              <p className="help section-gap-sm">按钮会在接受至少 1 项后可用；不会出现无反馈的死按钮。</p>
            )}
          </div>

          <div className="card">
            <div className="row between">
              <h3>Markdown 预览</h3>
              <span className="badge">自包含</span>
            </div>
            <div className="spacer-10" />
            {markdown ? (
              <pre className="export-preview">{markdown}</pre>
            ) : (
              <div className="empty">
                <strong>暂无导出内容</strong>
                <span className="small">接受一条缺口或一个选题后，这里会显示 Markdown 预览。</span>
              </div>
            )}
          </div>
        </div>
      </>
    );
  }

  return (
    <section>
      <div className="card result-head">
        <div>
          <div className="eyebrow">步骤 3 / 3</div>
          <h1>结果工作台</h1>
          <div className="profile-line">
            <span className="chip brand">{run.profile.direction}</span>
            <span className="chip">{run.profile.interests.join(" · ")}</span>
            <span className={`chip ${run.is_demo ? "warn" : "ok"}`}>{run.label}</span>
            <span className="chip">证据 {run.stats.evidence_count} 条</span>
            <span className="chip">缺口 {run.stats.gap_count} 条</span>
            <span className="chip">选题 {run.stats.topic_count} 个</span>
            <span className="chip">
              {run.mode === "real" ? "真实分析" : "演示缓存"}
            </span>
          </div>
        </div>
        <div className="row result-head-actions">
          <button type="button" className="btn secondary small" onClick={onBackToLiterature}>
            返回文献
          </button>
          <button type="button" className="btn ghost small" onClick={onReset}>
            重新开始
          </button>
        </div>
      </div>

      <div className="note session-note" role="note">
        刷新或关闭页面会丢失当前会话、未导出的分析结果与接受/驳回状态。需要保留时请先下载 Markdown。
      </div>

      {run.mode === "demo58" && (
        <div className="banner" role="note">
          <span className="badge demo">
            {run.label.includes("上传") ? "上传清单 / 缓存" : "仅清单 / 缓存"}
          </span>
          <div>
            <strong>
              {run.label.includes("上传")
                ? run.label
                : "58 篇仅清单 / 缓存结果"}
              ：
            </strong>
            {run.label.includes("上传")
              ? `本次上传清单共 ${run.stats.total_files} 个文件。`
              : `本运行清单共 ${run.stats.total_files} 个文件。`}
            未解析正文、未调用 LLM；下方缺口、选题与证据来自 10 篇源 PDF 校验缓存，仅供演示。
          </div>
        </div>
      )}
      {run.mode === "demo10" && (
        <div className="banner" role="note">
          <span className="badge demo">演示缓存</span>
          <div>
            <strong>演示结果未调用 LLM，也不代表真实上传文件的解析。</strong>
            缓存由课堂语料源 PDF 离线解析生成，元数据与引用已通过精确匹配；包含 10 篇演示文献与 1 个文本不可提取的 PDF 样例。结果页使用预置画像，真实上传分析才使用你本次填写的画像。
          </div>
        </div>
      )}
      {run.mode === "real" && (
        <div className={`banner ${run.status === "partial" ? "" : "neutral"}`} role="note">
          <span className={`badge ${run.status === "partial" ? "medium" : "high"}`}>
            {run.status === "partial" ? "部分成功" : "分析完成"}
          </span>
          <div>
            文件 {run.stats.total_files} 个，解析成功 {run.stats.parsed_files} 个，失败{" "}
            {run.stats.failed_files} 个；模型 {run.model}，schema {SCHEMA_VERSION}。未通过原文精确匹配的证据已丢弃。
            {run.errors.length > 0 && (
              <ul className="error-list">
                {run.errors.slice(0, 4).map((entry, index) => (
                  <li key={index}>
                    {entry.file_name ? `${entry.file_name}：` : ""}
                    {entry.message}
                  </li>
                ))}
                {run.errors.length > 4 && <li>另有 {run.errors.length - 4} 条，详见论文与证据。</li>}
              </ul>
            )}
          </div>
        </div>
      )}

      {(run.gaps.length < 5 || allGapTypes.size < 3) && (
        <div className="info-box warning">
          <strong>语料不足提示</strong>
          <p>
            当前得到 {run.gaps.length} 条缺口、{allGapTypes.size} 种类型
            {run.gaps.length < 5 || allGapTypes.size < 3
              ? "，低于演示目标（≥5 条、≥3 类）"
              : ""}
            。系统不会伪造缺口；建议补充文献、放宽主题或修改画像后重试。
          </p>
        </div>
      )}

      <div className="workflow" aria-label="结果工作流">
        <button
          type="button"
          className={`wf-step ${activeTab === "gaps" ? "active" : ""} ${
            acceptedGaps.size ? "done" : ""
          }`}
          onClick={() => setActiveTab("gaps")}
        >
          ① 审阅缺口 <b>{acceptedGaps.size}</b>
        </button>
        <span className="wf-arrow" aria-hidden="true">
          →
        </span>
        <button
          type="button"
          className={`wf-step ${activeTab === "topics" ? "active" : ""} ${
            acceptedTopics.size ? "done" : ""
          }`}
          onClick={() => setActiveTab("topics")}
        >
          ② 生成/接受选题 <b>{acceptedTopics.size}</b>
        </button>
        <span className="wf-arrow" aria-hidden="true">
          →
        </span>
        <button
          type="button"
          className={`wf-step ${activeTab === "export" ? "active" : ""} ${
            acceptedCount ? "done" : ""
          }`}
          onClick={() => setActiveTab("export")}
        >
          ③ 导出
        </button>
      </div>
      <p className="section-note">
        先审阅缺口，再生成/接受选题；只有接受的缺口和选题会进入导出，驳回项单独列出。
      </p>

      <div className="tabs" role="tablist" aria-label="结果视图" id="results-tabs">
        {TABS.map(([tab, label]) => (
          <button
            type="button"
            role="tab"
            id={`result-tab-${tab}`}
            aria-selected={activeTab === tab}
            aria-controls="result-tab-panel"
            tabIndex={activeTab === tab ? 0 : -1}
            className="tab"
            key={tab}
            onClick={() => setActiveTab(tab)}
          >
            {label}
            {tabCount(tab) > 0 && <span className="count">{tabCount(tab)}</span>}
          </button>
        ))}
      </div>

      <div
        id="result-tab-panel"
        role="tabpanel"
        aria-labelledby={`result-tab-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === "gaps" && renderGapsTab()}
        {activeTab === "topics" && renderTopicsTab()}
        {activeTab === "papers" && renderPapersTab()}
        {activeTab === "export" && renderExportTab()}
      </div>

      <footer className="inline-note">
        所有缺口与选题都需要人工复核。引用来自上传文献的解析文本；本工具不替代导师判断，也不保证全球首创。
      </footer>

      <EvidenceDrawer
        evidence={drawerEvidence}
        paper={drawerPaper}
        onClose={closeDrawer}
        onViewPaper={viewPaper}
      />
    </section>
  );
}
