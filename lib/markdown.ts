import type { AnalysisRun, Evidence, Gap, Topic } from "./schema";
import { CONFIDENCE_LABELS, FEASIBILITY_LABELS, SUPPORT_LABELS } from "./schema";

export interface AcceptedSelection {
  acceptedGaps: string[];
  acceptedTopics: string[];
  rejectedGaps: string[];
  rejectedTopics: string[];
}

function cell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n+/g, " ").trim();
}

function evidenceFor(ids: string[], evidenceById: Map<string, Evidence>): Evidence[] {
  return Array.from(new Set(ids))
    .map((id) => evidenceById.get(id))
    .filter((entry): entry is Evidence => Boolean(entry));
}

function gapEvidenceIds(gaps: Gap[]): string[] {
  return gaps.flatMap((gap) => gap.evidence_ids);
}

function topicEvidenceIds(topics: Topic[]): string[] {
  return topics.flatMap((topic) => topic.evidence_ids);
}

function feasibilityText(topic: Topic): string {
  return `数据 ${FEASIBILITY_LABELS[topic.feasibility.data]}；技能 ${
    FEASIBILITY_LABELS[topic.feasibility.skills]
  }；时间 ${FEASIBILITY_LABELS[topic.feasibility.time]}；导师 ${
    FEASIBILITY_LABELS[topic.feasibility.advisor]
  }`;
}

export function buildMarkdown(run: AnalysisRun, selection: AcceptedSelection): string {
  const acceptedGaps = run.gaps.filter((gap) => selection.acceptedGaps.includes(gap.gap_id));
  const acceptedTopics = run.topics.filter((topic) => selection.acceptedTopics.includes(topic.topic_id));
  const rejectedGaps = run.gaps.filter((gap) => selection.rejectedGaps.includes(gap.gap_id));
  const rejectedTopics = run.topics.filter((topic) => selection.rejectedTopics.includes(topic.topic_id));
  if (!acceptedGaps.length && !acceptedTopics.length) return "";

  const evidenceById = new Map(run.evidence.map((entry) => [entry.evidence_id, entry]));
  const paperById = new Map(run.papers.map((entry) => [entry.paper_id, entry]));
  const evidence = evidenceFor(
    [...gapEvidenceIds(acceptedGaps), ...topicEvidenceIds(acceptedTopics)],
    evidenceById,
  );
  const lines: string[] = [];
  const generatedAt = new Date().toLocaleString("zh-CN", { hour12: false });

  lines.push("# 研究缺口与选题报告");
  lines.push("");
  lines.push("> AI 缺口挖掘助手 · MVP · 仅分析上传文献包，不构成学术结论；引用请以原文为准。");
  lines.push("");
  lines.push("## 1. 研究画像");
  lines.push(`- 方向：${run.profile.direction}`);
  lines.push(`- 兴趣：${run.profile.interests.join("，") || "未填写"}`);
  lines.push(`- 可用数据：${run.profile.data_available.join("，") || "未知"}`);
  lines.push(`- 擅长方法：${run.profile.methods.join("，") || "未知"}`);
  lines.push(`- 导师要求：${run.profile.advisor_requirements || "未知"}`);
  lines.push(`- 约束：${run.profile.constraints || "未知"}`);
  lines.push("");
  lines.push("## 2. 方法与局限");
  lines.push(`- 数据来源：${run.label}`);
  lines.push(
    `- 文件：共 ${run.stats.total_files} 个，解析成功 ${run.stats.parsed_files} 个，失败 ${run.stats.failed_files} 个${
      run.stats.listed_files ? `，仅清单 ${run.stats.listed_files} 个` : ""
    }；证据 ${run.stats.evidence_count} 条。`,
  );
  if (run.is_demo) {
    lines.push(
      `- 演示说明：${
        run.mode === "demo58"
          ? "58 篇文件仅用于清单演示，未解析 58 篇正文；缺口与选题来自 10 篇源 PDF 校验缓存。"
          : "演示结果为预置缓存，未调用 LLM；元数据与证据由源 PDF 解析文本精确匹配，字段摘要为演示回填。"
      }`,
    );
  }
  if (run.papers.some((paper) => paper.parse_status === "failed")) {
    lines.push(
      `- 解析失败：${run.papers
        .filter((paper) => paper.parse_status === "failed")
        .map((paper) => paper.file_name)
        .join("；")}`,
    );
  }
  lines.push("- 局限：仅分析用户上传的文本型 PDF；不做 OCR、外部检索或完整综述；查新范围仅限文献包。");
  lines.push(`- 模型：${run.model}；提示词版本：${run.prompt_version}；schema 版本：${run.schema_version}`);
  lines.push("");
  lines.push("## 3. 研究缺口（仅接受项）");
  if (acceptedGaps.length) {
    lines.push("| 缺口 | 类型 | 置信度 | 证据 | 排序理由 |");
    lines.push("|---|---|---|---|---|");
    acceptedGaps.forEach((gap) => {
      lines.push(
        `| ${cell(gap.statement)} | ${gap.type_label} | ${CONFIDENCE_LABELS[gap.confidence]} | ${gap.evidence_ids.join(
          "、",
        )} | ${cell(gap.rank_reason)} |`,
      );
    });
  } else {
    lines.push("- 未接受缺口。");
  }
  lines.push("");
  lines.push("## 4. 选题建议（仅接受项）");
  if (acceptedTopics.length) {
    acceptedTopics.forEach((topic) => {
      lines.push(`### ${topic.title}`);
      lines.push("");
      lines.push(`- 研究问题：${topic.research_question}`);
      lines.push(`- 与缺口/证据的对应：${topic.gap_link}`);
      lines.push(`- 方法与设计：${topic.method}`);
      lines.push(`- 数据计划：${topic.data_plan}`);
      lines.push(`- 可行性：${feasibilityText(topic)}`);
      lines.push(`- 风险与应对：${topic.risks.join("；")}`);
      lines.push(`- 排序理由：${topic.rank_reason}`);
      lines.push(`- 证据：${topic.evidence_ids.join("、")}`);
      if (topic.profile_constraints.length) {
        lines.push(`- 画像约束：${topic.profile_constraints.join("；")}`);
      }
      lines.push("");
    });
  } else {
    lines.push("- 未接受选题。");
    lines.push("");
  }
  lines.push("## 5. 证据附录");
  lines.push("| 证据 ID | 文献 | 作者/年份 | 页码/段落 | 原文引用 | 支持度 | 校验 |");
  lines.push("|---|---|---|---|---|---|---|");
  if (evidence.length) {
    evidence.forEach((entry) => {
      const paper = paperById.get(entry.paper_id);
      lines.push(
        `| ${entry.evidence_id} | ${cell(paper?.title || entry.paper_id)} | ${cell(
          `${paper?.authors.join("、") || "未知"} / ${paper?.year ?? "未知"}`,
        )} | PDF p.${entry.locator.pdf_page} · 第 ${entry.locator.paragraph} 段 | ${cell(
          entry.quote,
        )} | ${SUPPORT_LABELS[entry.support]} | ${entry.validator_result} |`,
      );
    });
  } else {
    lines.push("| - | - | - | - | 无证据条目 | - | - |");
  }
  lines.push("");
  lines.push("## 6. 被驳回项");
  if (rejectedGaps.length || rejectedTopics.length) {
    rejectedGaps.forEach((gap) => lines.push(`- 缺口：${gap.statement}`));
    rejectedTopics.forEach((topic) => lines.push(`- 选题：${topic.title}`));
  } else {
    lines.push("- 无");
  }
  lines.push("");
  lines.push("## 7. 版本");
  lines.push("- 产品：AI 缺口挖掘助手");
  lines.push(`- 运行 ID：${run.run_id}`);
  lines.push(`- 模型 / 提示词 / schema：${run.model} / ${run.prompt_version} / ${run.schema_version}`);
  lines.push(`- 缓存键：${run.cache_key}`);
  lines.push(`- 生成时间：${generatedAt}`);
  lines.push("");
  return lines.join("\n");
}

export function exportFileName(run: AnalysisRun): string {
  const date = new Date().toISOString().slice(0, 10);
  const mode = run.mode === "real" ? "分析" : run.mode === "demo58" ? "58篇缓存" : "10篇演示";
  return `AI缺口挖掘助手_${mode}_${date}.md`;
}
