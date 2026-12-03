"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LiteratureScreen from "@/components/LiteratureScreen";
import ResultsScreen from "@/components/ResultsScreen";
import SetupScreen from "@/components/SetupScreen";
import type { ProfileInput } from "@/components/SetupScreen";
import type {
  AnalysisRun,
  Evidence,
  FileRecord,
  ResearchProfile,
  RunError,
  Topic,
} from "@/lib/schema";
import { isAnalysisRun, sanitizeProfile } from "@/lib/schema";

type Screen = 1 | 2 | 3;
type SourceMode = "own" | "demo10" | "demo58" | null;
type ToastType = "success" | "error" | "warn" | "info";

interface ToastState {
  id: number;
  message: string;
  type: ToastType;
}

const STEPS: Array<{ n: Screen; label: string }> = [
  { n: 1, label: "研究画像" },
  { n: 2, label: "上传与分析" },
  { n: 3, label: "结果与导出" },
];

function displayBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function ownFileRecords(files: File[]): FileRecord[] {
  return files.map((file, index) => ({
    file_id: `local_${index + 1}`,
    name: file.name,
    size: file.size,
    status: "selected",
    meta: `${displayBytes(file.size)} · 已选择（尚未解析）`,
  }));
}

function toggleDecision(
  accepted: Set<string>,
  rejected: Set<string>,
  id: string,
  accept: boolean,
): { accepted: Set<string>; rejected: Set<string>; active: boolean } {
  const nextAccepted = new Set(accepted);
  const nextRejected = new Set(rejected);
  const currentlyActive = accept ? nextAccepted.has(id) : nextRejected.has(id);
  if (currentlyActive) {
    if (accept) nextAccepted.delete(id);
    else nextRejected.delete(id);
    return { accepted: nextAccepted, rejected: nextRejected, active: false };
  }
  if (accept) {
    nextAccepted.add(id);
    nextRejected.delete(id);
  } else {
    nextRejected.add(id);
    nextAccepted.delete(id);
  }
  return { accepted: nextAccepted, rejected: nextRejected, active: true };
}

export default function HomePage() {
  const [screen, setScreen] = useState<Screen>(1);
  const [profile, setProfile] = useState<ResearchProfile | null>(null);
  const [ownFiles, setOwnFiles] = useState<File[]>([]);
  const [sourceMode, setSourceMode] = useState<SourceMode>(null);
  const [pendingDemo, setPendingDemo] = useState<AnalysisRun | null>(null);
  const [loadingDemo, setLoadingDemo] = useState<10 | 58 | null>(null);
  const [run, setRun] = useState<AnalysisRun | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [stage, setStage] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<RunError[]>([]);
  const [errorFiles, setErrorFiles] = useState<FileRecord[] | null>(null);
  const [acceptedGaps, setAcceptedGaps] = useState<Set<string>>(new Set());
  const [rejectedGaps, setRejectedGaps] = useState<Set<string>>(new Set());
  const [acceptedTopics, setAcceptedTopics] = useState<Set<string>>(new Set());
  const [rejectedTopics, setRejectedTopics] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<ToastState | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const stageTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const demoFinishRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const demoRequestIdRef = useRef(0);
  const toastIdRef = useRef(0);

  const clearAnalysisTimers = useCallback(() => {
    if (stageTimerRef.current != null) {
      window.clearInterval(stageTimerRef.current);
      stageTimerRef.current = null;
    }
    if (elapsedTimerRef.current != null) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    if (demoFinishRef.current != null) {
      window.clearTimeout(demoFinishRef.current);
      demoFinishRef.current = null;
    }
  }, []);

  const showToast = useCallback((message: string, type: ToastType = "info") => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message, type });
    if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  useEffect(() => {
    return () => {
      clearAnalysisTimers();
      abortRef.current?.abort();
      if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
    };
  }, [clearAnalysisTimers]);

  useEffect(() => {
    if (!run && !analyzing) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "刷新或关闭页面会丢失当前会话与未导出的结果。";
      return event.returnValue;
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [run, analyzing]);

  const resetDecisions = useCallback(() => {
    setAcceptedGaps(new Set());
    setRejectedGaps(new Set());
    setAcceptedTopics(new Set());
    setRejectedTopics(new Set());
  }, []);

  const clearAnalysisState = useCallback(() => {
    setRun(null);
    setAnalyzing(false);
    setStage(0);
    setElapsedSec(0);
    setAnalysisError(null);
    setErrorDetails([]);
    setErrorFiles(null);
    resetDecisions();
  }, [resetDecisions]);

  const displayFiles = useMemo<FileRecord[]>(() => {
    if (run) return run.files;
    if (pendingDemo) return pendingDemo.files;
    if (errorFiles) return errorFiles;
    return ownFileRecords(ownFiles);
  }, [run, pendingDemo, errorFiles, ownFiles]);

  const effectiveSourceMode: SourceMode = run
    ? run.mode === "real"
      ? "own"
      : run.mode
    : sourceMode;

  function goStep(step: Screen) {
    if (analyzing) {
      showToast("分析进行中，请等待完成或先取消分析。", "warn");
      return;
    }
    if (step === 2 && !profile) {
      showToast("请先完成研究画像。", "warn");
      setScreen(1);
      return;
    }
    if (step === 3 && !run) {
      showToast("请先完成分析，或使用演示缓存查看结果。", "warn");
      return;
    }
    setScreen(step);
  }

  function handleSaveProfile(input: ProfileInput) {
    let saved: ResearchProfile;
    try {
      saved = sanitizeProfile(
        {
          ...input,
          profile_id: profile?.profile_id || "p_local",
        },
        profile?.profile_id || "p_local",
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : "画像校验失败。", "error");
      return;
    }
    setProfile(saved);
    clearAnalysisState();
    setPendingDemo(null);
    demoRequestIdRef.current += 1;
    setSourceMode(ownFiles.length ? "own" : null);
    setScreen(2);
    showToast("画像已保存。", "success");
  }

  function handleFilesSelected(files: File[]) {
    if (!files.length) return;
    clearAnalysisState();
    setPendingDemo(null);
    demoRequestIdRef.current += 1;
    const seen = new Set(
      ownFiles.map((file) => `${file.name}:${file.size}:${file.lastModified}`),
    );
    const unique = files.filter((file) => {
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    setOwnFiles((previous) => [...previous, ...unique]);
    setSourceMode("own");
    showToast(
      unique.length
        ? `已选择 ${unique.length} 个 PDF；1–10 篇真实解析，11–100 篇仅缓存清单。`
        : "这些文件已在清单中。",
      unique.length ? "info" : "warn",
    );
  }

  function handleRemoveFile(index: number) {
    if (run || analyzing) return;
    setErrorFiles(null);
    setAnalysisError(null);
    setErrorDetails([]);
    setOwnFiles((previous) => previous.filter((_, current) => current !== index));
    showToast("已移除文件。", "info");
  }

  async function handleLoadDemo(size: 10 | 58) {
    if (loadingDemo || analyzing) return;
    demoRequestIdRef.current += 1;
    const requestId = demoRequestIdRef.current;
    setLoadingDemo(size);
    setAnalysisError(null);
    setErrorDetails([]);
    try {
      const response = await fetch(`/api/demo?size=${size}`, { cache: "no-store" });
      let data: unknown = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!response.ok) {
        const message =
          typeof data === "object" && data !== null && "error" in data
            ? String((data as { error?: unknown }).error)
            : `演示缓存加载失败（HTTP ${response.status}）。`;
        throw new Error(message);
      }
      if (!isAnalysisRun(data)) {
        throw new Error("演示缓存结构无效，请检查 data/demo-10.json 与 demo-58.json。");
      }
      if (requestId !== demoRequestIdRef.current) return;
      clearAnalysisState();
      setOwnFiles([]);
      setPendingDemo(data);
      setSourceMode(size === 10 ? "demo10" : "demo58");
      setStage(0);
      showToast(
        size === 58
          ? "已载入 58 篇文件清单；不会现场解析正文，分析时载入缓存结果。"
          : "已载入 10 篇源 PDF 校验缓存 + 1 个文本不可提取样例。",
        "success",
      );
    } catch (error) {
      if (requestId !== demoRequestIdRef.current) return;
      setAnalysisError(
        error instanceof Error ? error.message : "演示缓存加载失败，请重试。",
      );
      showToast("演示缓存加载失败。", "error");
    } finally {
      if (requestId === demoRequestIdRef.current) setLoadingDemo(null);
    }
  }

  function startTimers(isDemo: boolean) {
    clearAnalysisTimers();
    setStage(0);
    setElapsedSec(0);
    stageTimerRef.current = window.setInterval(() => {
      setStage((previous) => Math.min(previous + 1, 4));
    }, isDemo ? 420 : 850);
    elapsedTimerRef.current = window.setInterval(() => {
      setElapsedSec((previous) => previous + 1);
    }, 1000);
  }

  async function handleStartAnalysis() {
    if (analyzing) return;
    if (!profile) {
      showToast("请先完成研究画像。", "warn");
      setScreen(1);
      return;
    }
    clearAnalysisState();
    setSourceMode(effectiveSourceMode);

    const isDemo = effectiveSourceMode === "demo10" || effectiveSourceMode === "demo58";
    if (isDemo) {
      if (!pendingDemo) {
        showToast("演示缓存尚未载入，请重新选择演示模式。", "error");
        return;
      }
      const demoRun = pendingDemo;
      setAnalyzing(true);
      setAnalysisError(null);
      startTimers(true);
      demoFinishRef.current = window.setTimeout(() => {
        clearAnalysisTimers();
        setStage(4);
        setAnalyzing(false);
        setRun(demoRun);
        setScreen(3);
        showToast(
          demoRun.mode === "demo58"
            ? "已载入 58 篇清单的缓存结果；58 篇正文未解析。"
            : "演示分析完成：10 篇源 PDF 缓存 + 1 个无文本样例。",
          "success",
        );
      }, 1900);
      return;
    }

    if (!ownFiles.length) {
      showToast("请先选择 PDF 或载入演示语料。", "warn");
      return;
    }
    if (ownFiles.length > 100) {
      const message =
        "单次最多上传 100 个文件。请移除多余文件；1–10 篇真实解析，11–58 篇使用上传清单/缓存。";
      setAnalysisError(message);
      showToast(message, "error");
      return;
    }

    setAnalyzing(true);
    setAnalysisError(null);
    setErrorDetails([]);
    setErrorFiles(null);
    startTimers(false);
    const controller = new AbortController();
    abortRef.current = controller;

    const formData = new FormData();
    formData.append("profile", JSON.stringify(profile));
    ownFiles.forEach((file) => formData.append("files", file, file.name));

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
      let data: unknown = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!response.ok) {
        const record =
          typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
        const message =
          typeof record.error === "string"
            ? record.error
            : `分析请求失败（HTTP ${response.status}），请稍后重试。`;
        if (Array.isArray(record.files)) setErrorFiles(record.files as FileRecord[]);
        if (Array.isArray(record.errors)) {
          setErrorDetails(record.errors as RunError[]);
        }
        throw new Error(message);
      }
      if (!isAnalysisRun(data)) {
        throw new Error("分析服务返回了无效的运行结果，请重试。");
      }
      clearAnalysisTimers();
      setStage(4);
      setAnalyzing(false);
      setRun(data);
      setScreen(3);
      setAnalysisError(null);
      setErrorDetails([]);
      setErrorFiles(null);
      showToast(
        data.mode === "demo58"
          ? `已返回 ${data.stats.total_files} 个文件的上传清单/缓存结果；上传正文未解析。`
          : data.gaps.length
            ? `分析完成：${data.gaps.length} 条缺口、${data.evidence.length} 条证据。`
            : "分析完成，但未形成有证据的缺口；请查看提示。",
        data.gaps.length ? "success" : "warn",
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      clearAnalysisTimers();
      setStage(0);
      setAnalyzing(false);
      const message =
        error instanceof Error ? error.message : "分析失败，请稍后重试或使用演示模式。";
      setAnalysisError(message);
      showToast(message, "error");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  function handleCancelAnalysis() {
    if (!analyzing) return;
    abortRef.current?.abort();
    abortRef.current = null;
    clearAnalysisTimers();
    setAnalyzing(false);
    setStage(0);
    setElapsedSec(0);
    setErrorFiles(null);
    setAnalysisError(null);
    setErrorDetails([]);
    showToast("已取消分析；文件清单保留。", "info");
  }

  function handleReset() {
    const confirmed = window.confirm(
      "确定重新开始？当前画像、文件清单、分析与未导出的内容都会清空。",
    );
    if (!confirmed) return;
    abortRef.current?.abort();
    abortRef.current = null;
    clearAnalysisTimers();
    demoRequestIdRef.current += 1;
    setLoadingDemo(null);
    setProfile(null);
    setOwnFiles([]);
    setSourceMode(null);
    setPendingDemo(null);
    setRun(null);
    setAnalyzing(false);
    setStage(0);
    setElapsedSec(0);
    setAnalysisError(null);
    setErrorDetails([]);
    setErrorFiles(null);
    resetDecisions();
    setScreen(1);
    showToast("已重新开始。", "info");
  }

  function handleAcceptGap(gapId: string) {
    const result = toggleDecision(acceptedGaps, rejectedGaps, gapId, true);
    setAcceptedGaps(result.accepted);
    setRejectedGaps(result.rejected);
    showToast(result.active ? "已接受缺口。" : "已取消接受。", "success");
  }

  function handleRejectGap(gapId: string) {
    const result = toggleDecision(acceptedGaps, rejectedGaps, gapId, false);
    setAcceptedGaps(result.accepted);
    setRejectedGaps(result.rejected);
    showToast(result.active ? "已驳回缺口；仍可再次打开。" : "已取消驳回。", "info");
  }

  function handleAcceptTopic(topicId: string) {
    const result = toggleDecision(acceptedTopics, rejectedTopics, topicId, true);
    setAcceptedTopics(result.accepted);
    setRejectedTopics(result.rejected);
    showToast(result.active ? "已接受选题。" : "已取消接受。", "success");
  }

  function handleRejectTopic(topicId: string) {
    const result = toggleDecision(acceptedTopics, rejectedTopics, topicId, false);
    setAcceptedTopics(result.accepted);
    setRejectedTopics(result.rejected);
    showToast(result.active ? "已驳回选题。" : "已取消驳回。", "info");
  }

  async function handleGenerateTopics(gapId: string): Promise<Topic[]> {
    if (!run) throw new Error("当前没有可用的分析结果。");
    const gap = run.gaps.find((entry) => entry.gap_id === gapId);
    if (!gap) throw new Error("未找到该缺口。");
    const existing = run.topics.filter((topic) => topic.gap_id === gapId);
    if (existing.length) return existing;
    const evidence: Evidence[] = run.evidence.filter((entry) =>
      gap.evidence_ids.includes(entry.evidence_id),
    );
    if (!evidence.length) {
      throw new Error("该缺口没有可用证据，不能生成有依据的选题。");
    }
    const controller = new AbortController();
    try {
      const response = await fetch("/api/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          gap,
          profile: run.profile,
          evidence,
        }),
      });
      let data: unknown = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!response.ok) {
        const message =
          typeof data === "object" && data !== null && "error" in data
            ? String((data as { error?: unknown }).error)
            : `选题生成失败（HTTP ${response.status}）。`;
        throw new Error(message);
      }
      const topics = Array.isArray(data)
        ? data
        : typeof data === "object" &&
            data !== null &&
            Array.isArray((data as { topics?: unknown }).topics)
          ? (data as { topics: unknown[] }).topics
          : null;
      if (!topics || topics.length !== 3) {
        throw new Error("选题服务没有返回恰好 3 个有效选题，请重试。");
      }
      const normalized = (topics as Topic[]).map((topic) => ({
        ...topic,
        gap_id: gap.gap_id,
      }));
      setRun((previous) => {
        if (!previous) return previous;
        const kept = previous.topics.filter((topic) => topic.gap_id !== gap.gap_id);
        const merged = [...kept, ...normalized];
        return {
          ...previous,
          topics: merged,
          stats: { ...previous.stats, topic_count: merged.length },
        };
      });
      return normalized;
    } finally {
      controller.abort();
    }
  }

  const modeBadge = run
    ? run.mode === "demo58"
      ? run.label.includes("上传")
        ? "上传清单 / 缓存"
        : "58 文件清单 / 缓存"
      : run.is_demo
        ? "演示缓存"
        : "真实分析"
    : pendingDemo
      ? "演示缓存"
      : "MVP";
  const runProfile = run?.profile ?? null;
  const showSetup = screen === 1;
  const showResults = screen === 3 && run;

  return (
    <>
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            缺
          </div>
          <div>
            <div className="brand-title">AI 缺口挖掘助手</div>
            <div className="brand-sub">MVP v0.4 · 文献证据 → 研究缺口 → 选题</div>
          </div>
        </div>
        <nav className="stepper" aria-label="步骤">
          {STEPS.map((step) => {
            const active = screen === step.n;
            const done =
              screen > step.n || (step.n === 2 && screen === 3 && Boolean(run));
            const disabled =
              analyzing || (step.n === 2 && !profile) || (step.n === 3 && !run);
            return (
              <button
                type="button"
                className={`step ${active ? "active" : ""} ${done ? "done" : ""}`}
                key={step.n}
                onClick={() => goStep(step.n)}
                disabled={disabled}
                aria-current={active ? "step" : undefined}
                title={
                  step.n === 2 && !profile
                    ? "请先完成研究画像"
                    : step.n === 3 && !run
                      ? "请先完成分析"
                      : undefined
                }
              >
                <span className="num">{step.n}</span>
                {step.label}
              </button>
            );
          })}
        </nav>
        <div className="header-actions">
          <span className={`badge ${run?.is_demo || pendingDemo ? "demo" : ""}`}>
            {modeBadge}
          </span>
          <button type="button" className="btn ghost small" onClick={handleReset}>
            重新开始
          </button>
        </div>
      </header>

      <main>
        {showSetup && (
          <SetupScreen initialProfile={profile} onSave={handleSaveProfile} />
        )}
        {screen === 2 && profile && (
          <LiteratureScreen
            profile={profile}
            files={displayFiles}
            sourceMode={effectiveSourceMode}
            analyzing={analyzing}
            stage={stage}
            elapsedSec={elapsedSec}
            loadingDemo={loadingDemo}
            error={analysisError}
            errors={errorDetails}
            run={run}
            onBack={() => goStep(1)}
            onViewResults={() => goStep(3)}
            onFilesSelected={handleFilesSelected}
            onRemoveFile={handleRemoveFile}
            onUseDemo={(size) => void handleLoadDemo(size)}
            onStart={() => void handleStartAnalysis()}
            onCancel={handleCancelAnalysis}
          />
        )}
        {showResults && run && (
          <ResultsScreen
            run={run}
            acceptedGaps={acceptedGaps}
            rejectedGaps={rejectedGaps}
            acceptedTopics={acceptedTopics}
            rejectedTopics={rejectedTopics}
            onAcceptGap={handleAcceptGap}
            onRejectGap={handleRejectGap}
            onAcceptTopic={handleAcceptTopic}
            onRejectTopic={handleRejectTopic}
            onGenerateTopics={handleGenerateTopics}
            onReset={handleReset}
            onBackToLiterature={() => setScreen(2)}
            showToast={showToast}
          />
        )}
        {screen === 3 && !run && (
          <div className="card">
            <div className="empty">
              <strong>还没有分析结果</strong>
              <span className="small">请先上传文献并完成分析，或使用演示缓存。</span>
              <button type="button" className="btn primary" onClick={() => goStep(2)}>
                去上传文献
              </button>
            </div>
          </div>
        )}
        {runProfile && screen === 3 && !showResults && (
          <div className="note">当前结果画像：{runProfile.direction}</div>
        )}
      </main>

      <footer className="footer">
        AI 缺口挖掘助手 · MVP v0.4 · 仅分析上传文献；不提供 OCR、自动全网检索或完整综述。
        1–10 篇真实解析；11–58 篇上传/演示仅使用清单与缓存结果，不解析正文。引用与建议需人工复核。
      </footer>

      <div
        className={`toast ${toast ? `show ${toast.type}` : ""}`}
        role="status"
        aria-live="polite"
      >
        {toast?.message ?? ""}
      </div>
    </>
  );
}
