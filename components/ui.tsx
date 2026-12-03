import type {
  Confidence,
  Feasibility,
  FeasibilityColor,
  FileStatus,
  Support,
} from "@/lib/schema";
import {
  CONFIDENCE_LABELS,
  FEASIBILITY_LABELS,
  SUPPORT_LABELS,
} from "@/lib/schema";

const FILE_STATUS_LABELS: Record<FileStatus, string> = {
  selected: "已选择",
  parsed: "解析成功",
  partial: "部分成功",
  failed: "解析失败",
  listed: "仅清单",
};

const FILE_STATUS_CLASS: Record<FileStatus, string> = {
  selected: "badge",
  parsed: "badge high",
  partial: "badge medium",
  failed: "badge failed",
  listed: "badge demo",
};

export function FileStatusBadge({ status }: { status: FileStatus }) {
  return <span className={FILE_STATUS_CLASS[status]}>{FILE_STATUS_LABELS[status]}</span>;
}

export function ConfidenceBadge({
  confidence,
  withReview = false,
}: {
  confidence: Confidence;
  withReview?: boolean;
}) {
  return (
    <span className={`badge ${confidence}`}>
      {CONFIDENCE_LABELS[confidence]}置信度
      {withReview && confidence === "low" ? " · 请核对原文" : ""}
    </span>
  );
}

const FEASIBILITY_KEYS: Array<[keyof Feasibility, string]> = [
  ["data", "数据"],
  ["skills", "技能"],
  ["time", "时间"],
  ["advisor", "导师"],
];

export function FeasibilityChips({ feasibility }: { feasibility: Feasibility }) {
  return (
    <div className="feasibility">
      {FEASIBILITY_KEYS.map(([key, label]) => {
        const color: FeasibilityColor = feasibility[key];
        return (
          <span className="chip" key={key}>
            <span className={`dot ${color}`} aria-hidden="true" />
            {label}：{FEASIBILITY_LABELS[color]}
          </span>
        );
      })}
    </div>
  );
}

export function SupportBadge({ support }: { support: Support }) {
  const className = support === "direct" ? "chip ok" : support === "indirect" ? "chip warn" : "chip";
  return (
    <span className={className}>
      {SUPPORT_LABELS[support]}
      {support === "weak" ? " · 需核对" : ""}
    </span>
  );
}
