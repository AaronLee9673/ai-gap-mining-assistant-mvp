export const SCHEMA_VERSION = "1.0";
export const PROMPT_VERSION = "1.0.0";

export const GAP_TYPES = {
  evidence: {
    label: "证据缺口",
    meaning: "缺少实证、长期验证或可复核的数据证据。",
  },
  knowledge: {
    label: "知识缺口",
    meaning: "关系、机制或边界条件尚未被解释清楚。",
  },
  method: {
    label: "方法缺口",
    meaning: "研究设计存在局限，例如横截面数据难以做因果识别。",
  },
  context: {
    label: "情境/对象缺口",
    meaning: "特定国家、人群、行业、项目类型或阶段尚未被覆盖。",
  },
  future: {
    label: "作者未来工作缺口",
    meaning: "作者在原文中明确建议的后续研究方向。",
  },
} as const;

export type GapType = keyof typeof GAP_TYPES;
export type Confidence = "high" | "medium" | "low";
export type Support = "direct" | "indirect" | "weak";
export type FeasibilityColor = "green" | "yellow" | "red";
export type ParseStatus = "parsed" | "partial" | "failed";
export type TextQuality = "good" | "partial" | "garbled";
export type FileStatus = "selected" | "parsed" | "partial" | "failed" | "listed";
export type RunMode = "demo10" | "demo58" | "real";
export type RunStatus = "completed" | "partial" | "failed";

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

export const SUPPORT_LABELS: Record<Support, string> = {
  direct: "直接支持",
  indirect: "间接支持",
  weak: "弱证据",
};

export const FEASIBILITY_LABELS: Record<FeasibilityColor, string> = {
  green: "绿",
  yellow: "黄",
  red: "红",
};

export const GAP_TYPE_KEYS = Object.keys(GAP_TYPES) as GapType[];

export interface ResearchProfile {
  profile_id: string;
  domain: string;
  direction: string;
  interests: string[];
  data_available: string[];
  methods: string[];
  advisor_requirements: string;
  constraints: string;
}

export interface FileRecord {
  file_id: string;
  name: string;
  size: number | null;
  status: FileStatus;
  meta: string;
  error?: string;
  page_count?: number;
}

export interface Paper {
  paper_id: string;
  file_name: string;
  title: string;
  authors: string[];
  year: number | null;
  language: "zh" | "en" | "mixed" | "unknown";
  parse_status: ParseStatus;
  text_quality: TextQuality;
  page_count: number;
  sections: string[];
  research_question: string;
  method: string;
  data: string;
  findings: string;
  limitations: string;
  future_work: string;
  extraction_error?: string;
  failure_reason?: string;
  demo_note?: string;
}

export interface EvidenceLocator {
  pdf_page: number;
  paragraph: number;
  char_start: number;
  char_end: number;
  quote: string;
  printed_page?: number | null;
}

export interface Evidence {
  evidence_id: string;
  paper_id: string;
  section: string;
  locator: EvidenceLocator;
  quote: string;
  claim: string;
  support: Support;
  validator_result: "exact_match" | "failed" | "support_review";
  page_verified: boolean;
}

export interface RankFactors {
  evidence: number;
  profile: number;
  feasibility: number;
}

export interface Gap {
  gap_id: string;
  type: GapType;
  type_label: string;
  statement: string;
  short: string;
  rationale: string;
  paper_ids: string[];
  evidence_ids: string[];
  confidence: Confidence;
  confidence_label: string;
  evidence_status: "supported" | "weak";
  rank_score: number;
  rank_factors: RankFactors;
  rank_reason: string;
}

export interface Feasibility {
  data: FeasibilityColor;
  skills: FeasibilityColor;
  time: FeasibilityColor;
  advisor: FeasibilityColor;
}

export interface Topic {
  topic_id: string;
  gap_id: string;
  title: string;
  research_question: string;
  gap_link: string;
  method: string;
  data_plan: string;
  feasibility: Feasibility;
  risks: string[];
  evidence_ids: string[];
  rank_score: number;
  rank_reason: string;
  profile_constraints: string[];
}

export interface RunError {
  scope: string;
  message: string;
  file_name?: string;
}

export interface TokenUsage {
  input: number;
  output: number;
  total: number;
}

export interface RunStats {
  total_files: number;
  parsed_files: number;
  failed_files: number;
  listed_files: number;
  evidence_count: number;
  gap_count: number;
  topic_count: number;
  duration_ms: number;
}

export interface AnalysisRun {
  schema_version: string;
  run_id: string;
  profile_id: string;
  mode: RunMode;
  label: string;
  is_demo: boolean;
  cache_only: boolean;
  parse_live: boolean;
  status: RunStatus;
  created_at: string;
  finished_at: string;
  profile: ResearchProfile;
  files: FileRecord[];
  papers: Paper[];
  evidence: Evidence[];
  gaps: Gap[];
  topics: Topic[];
  errors: RunError[];
  model: string;
  prompt_version: string;
  token_usage: TokenUsage;
  cost_estimate: number | null;
  cache_key: string;
  stats: RunStats;
}

export interface ExtractionCandidateEvidence {
  quote: string;
  claim: string;
  section: string;
  field: string;
  pdf_page: number | null;
  support: Support;
}

export interface ExtractionResult {
  title: string;
  authors: string[];
  year: number | null;
  language: "zh" | "en" | "mixed" | "unknown";
  research_question: string;
  method: string;
  data: string;
  findings: string;
  limitations: string;
  future_work: string;
  evidence: ExtractionCandidateEvidence[];
}

export class SchemaError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = "SchemaError";
    this.issues = issues;
  }
}

type RecordLike = Record<string, unknown>;

export function isRecord(value: unknown): value is RecordLike {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asRecord(value: unknown, path: string): RecordLike {
  if (!isRecord(value)) {
    throw new SchemaError(`${path} 必须是 JSON 对象。`);
  }
  return value;
}

function readString(
  value: unknown,
  path: string,
  options: { required?: boolean; max?: number; fallback?: string } = {},
): string {
  if (typeof value !== "string") {
    if (options.required) throw new SchemaError(`${path} 必须是字符串。`);
    return options.fallback ?? "";
  }
  const text = value.trim();
  if (options.required && !text) throw new SchemaError(`${path} 不能为空。`);
  if (options.max && text.length > options.max) {
    throw new SchemaError(`${path} 超过 ${options.max} 字符限制。`);
  }
  return text;
}

function readStringArray(value: unknown, path: string): string[] {
  if (value == null) return [];
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,，、;；\n]/)
      : null;
  if (!raw) throw new SchemaError(`${path} 必须是字符串数组。`);
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function limit(text: string, max = 500): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function normalizeConfidence(value: unknown, path: string): Confidence {
  const text = String(value ?? "").trim().toLowerCase();
  const map: Record<string, Confidence> = {
    high: "high",
    medium: "medium",
    low: "low",
    高: "high",
    中: "medium",
    低: "low",
  };
  const confidence = map[text];
  if (!confidence) throw new SchemaError(`${path} 置信度必须是 high/medium/low。`);
  return confidence;
}

function normalizeSupport(value: unknown, fallback: Support = "direct"): Support {
  const text = String(value ?? "").trim().toLowerCase();
  const map: Record<string, Support> = {
    direct: "direct",
    indirect: "indirect",
    weak: "weak",
    直接: "direct",
    直接支持: "direct",
    间接: "indirect",
    间接支持: "indirect",
    弱: "weak",
    弱证据: "weak",
  };
  return map[text] ?? fallback;
}

export function normalizeGapType(value: unknown): GapType | null {
  const text = String(value ?? "").trim().toLowerCase();
  if (text in GAP_TYPES) return text as GapType;
  const byLabel = GAP_TYPE_KEYS.find((key) => GAP_TYPES[key].label === String(value ?? "").trim());
  if (byLabel) return byLabel;
  const aliases: Record<string, GapType> = {
    "evidence gap": "evidence",
    "knowledge gap": "knowledge",
    "method gap": "method",
    "context gap": "context",
    "future work gap": "future",
    "future gap": "future",
  };
  return aliases[text] ?? null;
}

function normalizeFeasibility(value: unknown, path: string): Feasibility {
  const item = asRecord(value, path);
  const map: Record<string, FeasibilityColor> = {
    green: "green",
    yellow: "yellow",
    red: "red",
    绿: "green",
    黄: "yellow",
    红: "red",
  };
  const result = {} as Feasibility;
  for (const key of ["data", "skills", "time", "advisor"] as const) {
    const color = map[String(item[key] ?? "").trim().toLowerCase()];
    if (!color) {
      throw new SchemaError(`${path}.${key} 必须是 green/yellow/red（或绿/黄/红）。`);
    }
    result[key] = color;
  }
  return result;
}

function normalizeLanguage(value: unknown, fallback: "zh" | "en" | "mixed" | "unknown" = "unknown") {
  const text = String(value ?? "").trim().toLowerCase();
  if (["zh", "cn", "中文", "chinese"].includes(text)) return "zh" as const;
  if (["en", "英文", "english"].includes(text)) return "en" as const;
  if (["mixed", "中英", "中英文", "双语"].includes(text)) return "mixed" as const;
  return fallback;
}

function inferDomain(text: string): string {
  if (/建设|建筑|工程|BIM|数字孪生|项目管理|智能建造/i.test(text)) {
    return "construction_management";
  }
  if (/就业|劳动|工资|技能|人工智能|生成式|AI|机器人/i.test(text)) {
    return "ai_employment";
  }
  return "generic";
}

export function sanitizeProfile(value: unknown, suppliedId?: string): ResearchProfile {
  const item = asRecord(value, "profile");
  const direction = readString(item.direction, "profile.direction", {
    required: true,
    max: 500,
  });
  const interests = readStringArray(item.interests, "profile.interests").slice(0, 12);
  if (!interests.length) {
    throw new SchemaError("profile.interests 至少需要 1 个兴趣关键词。");
  }
  const data = readStringArray(item.data_available ?? item.data, "profile.data_available");
  const methods = readStringArray(item.methods, "profile.methods");
  const advisor = readString(item.advisor_requirements ?? item.advisor, "profile.advisor_requirements", {
    max: 500,
  });
  const constraints = readString(item.constraints, "profile.constraints", { max: 500 });
  const hasData = data.some((entry) => entry !== "未知" && entry !== "暂无");
  const hasMethods = methods.length > 0 && methods.some((entry) => entry !== "未知");
  return {
    profile_id: suppliedId || readString(item.profile_id, "profile.profile_id") || "p_local",
    domain: readString(item.domain, "profile.domain") || inferDomain([direction, interests.join(" ")].join(" ")),
    direction,
    interests,
    data_available: hasData ? data : ["未知"],
    methods: hasMethods ? methods : ["未知"],
    advisor_requirements: advisor || "未知",
    constraints: constraints || "未知",
  };
}

export function normalizeExtraction(value: unknown): ExtractionResult {
  const item = asRecord(value, "extraction");
  const requiredFields = [
    "research_question",
    "method",
    "data",
    "findings",
    "limitations",
    "future_work",
  ] as const;
  for (const field of requiredFields) {
    if (typeof item[field] !== "string") {
      throw new SchemaError(`extraction.${field} 缺失或不是字符串。`);
    }
  }
  if (!Array.isArray(item.evidence)) {
    throw new SchemaError("extraction.evidence 必须是数组。");
  }
  const evidence: ExtractionCandidateEvidence[] = [];
  item.evidence.forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const quote = readString(raw.quote, `extraction.evidence[${index}].quote`, { max: 2000 });
    if (!quote) return;
    evidence.push({
      quote,
      claim: readString(raw.claim, `extraction.evidence[${index}].claim`) || "原文证据",
      section: readString(raw.section, `extraction.evidence[${index}].section`) || "未标注",
      field: readString(raw.field, `extraction.evidence[${index}].field`) || "general",
      pdf_page: readNumber(raw.pdf_page),
      support: normalizeSupport(raw.support),
    });
  });
  const year = readNumber(item.year);
  return {
    title: readString(item.title, "extraction.title", { max: 500 }),
    authors: readStringArray(item.authors, "extraction.authors"),
    year: year && year >= 1800 && year <= 2100 ? Math.round(year) : null,
    language: normalizeLanguage(item.language),
    research_question: readString(item.research_question, "extraction.research_question") || "未抽取",
    method: readString(item.method, "extraction.method") || "未抽取",
    data: readString(item.data, "extraction.data") || "未抽取",
    findings: readString(item.findings, "extraction.findings") || "未抽取",
    limitations: readString(item.limitations, "extraction.limitations") || "未抽取",
    future_work: readString(item.future_work, "extraction.future_work") || "未抽取",
    evidence: evidence.slice(0, 16),
  };
}

export interface GapValidationInput {
  evidenceById: Map<string, Evidence>;
  profile: ResearchProfile;
  paperById?: Map<string, Paper>;
}

function profileTextForPaper(evidence: Evidence[], paperById: Map<string, Paper>): string {
  const fields = evidence.flatMap((entry) => {
    const paper = paperById.get(entry.paper_id);
    if (!paper) return [entry.quote, entry.claim];
    return [
      entry.quote,
      entry.claim,
      paper.research_question,
      paper.method,
      paper.data,
      paper.findings,
      paper.limitations,
      paper.future_work,
    ];
  });
  return fields.join(" ");
}

export function profileMatch(text: string, profile: ResearchProfile): { score: number; matched: string[] } {
  const haystack = text.toLowerCase();
  const matched: string[] = [];
  if (profile.interests.some((entry) => entry && haystack.includes(entry.toLowerCase()))) {
    matched.push("兴趣");
  }
  if (
    profile.data_available.some(
      (entry) =>
        entry &&
        !["未知", "暂无"].includes(entry) &&
        haystack.includes(entry.toLowerCase()),
    )
  ) {
    matched.push("数据");
  }
  if (
    profile.methods.some(
      (entry) =>
        entry &&
        entry !== "未知" &&
        haystack.includes(entry.toLowerCase()),
    )
  ) {
    matched.push("方法");
  }
  const advisor = profile.advisor_requirements;
  if (
    advisor &&
    advisor !== "未知" &&
    (haystack.includes(advisor.toLowerCase()) ||
      /案例|实证|问卷|访谈|定量|质性|实验|面板/.test(advisor) &&
        /案例|实证|问卷|访谈|定量|质性|实验|面板/.test(haystack))
  ) {
    matched.push("导师要求");
  }
  return { score: Math.min(4, matched.length), matched };
}

function gapFeasibility(profile: ResearchProfile): { score: number; label: string } {
  const dataKnown = profile.data_available.some((entry) => !["未知", "暂无"].includes(entry));
  const methodKnown = profile.methods.some((entry) => entry !== "未知");
  if (dataKnown && methodKnown) return { score: 3, label: "绿" };
  if (dataKnown || methodKnown) return { score: 2, label: "黄" };
  return { score: 1, label: "红" };
}

export function validateGaps(value: unknown, input: GapValidationInput): Gap[] {
  const root = Array.isArray(value) ? { gaps: value } : asRecord(value, "gaps");
  if (!Array.isArray(root.gaps)) {
    throw new SchemaError("gaps 必须是数组。");
  }
  if (!root.gaps.length) return [];

  const profile = input.profile;
  const evidenceById = input.evidenceById;
  const paperIdsByEvidence = new Map<string, string>();
  evidenceById.forEach((entry) => paperIdsByEvidence.set(entry.evidence_id, entry.paper_id));
  const feasibility = gapFeasibility(profile);
  const rawGaps: Gap[] = [];
  const seenStatements = new Set<string>();

  root.gaps.forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const type = normalizeGapType(raw.type ?? (isRecord(raw) ? raw.gap_type : undefined));
    if (!type) {
      throw new SchemaError(`gaps[${index}].type 不是 5 类 MVP 缺口之一。`);
    }
    const statement = readString(raw.statement, `gaps[${index}].statement`, {
      required: true,
      max: 500,
    });
    const normalizedStatement = statement.replace(/\s+/g, "").toLowerCase();
    if (seenStatements.has(normalizedStatement)) return;
    const evidenceIds = Array.from(
      new Set(readStringArray(raw.evidence_ids ?? raw.evidenceIds, `gaps[${index}].evidence_ids`)),
    ).filter((id) => evidenceById.has(id));
    if (!evidenceIds.length) return;
    const evidences = evidenceIds
      .map((id) => evidenceById.get(id))
      .filter((entry): entry is Evidence => Boolean(entry));
    const paperIds = Array.from(new Set(evidences.map((entry) => entry.paper_id)));
    let confidence = normalizeConfidence(raw.confidence, `gaps[${index}].confidence`);
    if (evidences.every((entry) => entry.support === "weak")) confidence = "low";
    if (confidence === "high" && paperIds.length < 2) confidence = "medium";
    const matched = profileMatch(
      [
        statement,
        readString(raw.rationale, `gaps[${index}].rationale`),
        profileTextForPaper(evidences, input.paperById ?? new Map()),
      ].join(" "),
      profile,
    );
    const evidenceScore = confidence === "high" ? 3 : confidence === "medium" ? 2 : 1;
    const rankScore = 2 * evidenceScore + matched.score + feasibility.score;
    const evidenceLabel =
      confidence === "high"
        ? `证据强（${paperIds.length} 篇）`
        : confidence === "medium"
          ? `证据中（${paperIds.length} 篇）`
          : "单篇/弱证据";
    const profileLabel = matched.matched.length
      ? `匹配${matched.matched.join("/")}`
      : "画像匹配有限";
    const gap: Gap = {
      gap_id: `gap_${index + 1}`,
      type,
      type_label: GAP_TYPES[type].label,
      statement,
      short: readString(raw.short, `gaps[${index}].short`) || limit(statement, 28),
      rationale: readString(raw.rationale, `gaps[${index}].rationale`) || "基于所引原文证据归纳。",
      paper_ids: paperIds,
      evidence_ids: evidenceIds,
      confidence,
      confidence_label: CONFIDENCE_LABELS[confidence],
      evidence_status: confidence === "low" ? "weak" : "supported",
      rank_score: rankScore,
      rank_factors: {
        evidence: evidenceScore,
        profile: matched.score,
        feasibility: feasibility.score,
      },
      rank_reason: `${evidenceLabel} + ${profileLabel} + 可行性${feasibility.label}`,
    };
    seenStatements.add(normalizedStatement);
    rawGaps.push(gap);
  });

  return rawGaps
    .sort((a, b) => b.rank_score - a.rank_score || b.rank_factors.evidence - a.rank_factors.evidence)
    .slice(0, 8)
    .map((gap, index) => ({ ...gap, gap_id: `gap_${index + 1}` }));
}

export interface TopicValidationInput {
  gap: Gap;
  profile: ResearchProfile;
  evidenceById: Map<string, Evidence>;
  paperById: Map<string, Paper>;
}

export function validateTopics(value: unknown, input: TopicValidationInput): Topic[] {
  const root = Array.isArray(value) ? { topics: value } : asRecord(value, "topics");
  if (!Array.isArray(root.topics)) throw new SchemaError("topics 必须是数组。");
  if (root.topics.length !== 3) {
    throw new SchemaError(`每个缺口必须恰好生成 3 个选题，当前为 ${root.topics.length} 个。`);
  }
  const allowedEvidence = new Set(input.gap.evidence_ids);
  const topics: Topic[] = root.topics.map((raw, index) => {
    const item = asRecord(raw, `topics[${index}]`);
    const title = readString(item.title, `topics[${index}].title`, { required: true, max: 300 });
    const researchQuestion = readString(
      item.research_question ?? item.rq,
      `topics[${index}].research_question`,
      { required: true, max: 1000 },
    );
    const gapLink = readString(item.gap_link ?? item.gapLink, `topics[${index}].gap_link`, {
      required: true,
      max: 1000,
    });
    const method = readString(item.method, `topics[${index}].method`, {
      required: true,
      max: 1000,
    });
    const dataPlan = readString(item.data_plan ?? item.dataPlan, `topics[${index}].data_plan`, {
      required: true,
      max: 1500,
    });
    const feasibility = normalizeFeasibility(item.feasibility, `topics[${index}].feasibility`);
    const risks = readStringArray(item.risks, `topics[${index}].risks`);
    if (!risks.length) throw new SchemaError(`topics[${index}].risks 至少需要 1 条。`);
    const rawEvidenceIds = readStringArray(
      item.evidence_ids ?? item.evidenceIds,
      `topics[${index}].evidence_ids`,
    );
    const evidenceIds = rawEvidenceIds.filter((id) => allowedEvidence.has(id));
    if (!evidenceIds.length) {
      throw new SchemaError(`topics[${index}] 没有引用该缺口的有效证据。`);
    }
    const evidenceText = [
      title,
      researchQuestion,
      gapLink,
      method,
      dataPlan,
      risks.join(" "),
    ].join(" ");
    const profile = profileMatch(evidenceText, input.profile);
    const feasibilityScore =
      Object.values(feasibility).some((color) => color === "red")
        ? 1
        : Object.values(feasibility).some((color) => color === "yellow")
          ? 2
          : 3;
    const evidenceScore =
      input.gap.confidence === "high" ? 3 : input.gap.confidence === "medium" ? 2 : 1;
    const rankScore = 2 * evidenceScore + profile.score + feasibilityScore;
    const suppliedConstraints = readStringArray(
      item.profile_constraints ?? item.profileConstraints,
      `topics[${index}].profile_constraints`,
    ).slice(0, 4);
    const derivedConstraints = [
      `方向：${input.profile.direction}`,
      input.profile.interests.length ? `兴趣：${input.profile.interests.slice(0, 2).join("、")}` : "",
      input.profile.data_available.some((entry) => !["未知", "暂无"].includes(entry))
        ? `可用数据：${input.profile.data_available.slice(0, 2).join("、")}`
        : "数据条件待确认",
    ].filter(Boolean);
    return {
      topic_id: `topic_${input.gap.gap_id}_${index + 1}`,
      gap_id: input.gap.gap_id,
      title,
      research_question: researchQuestion,
      gap_link: gapLink,
      method,
      data_plan: dataPlan,
      feasibility,
      risks: risks.slice(0, 6),
      evidence_ids: evidenceIds,
      rank_score: rankScore,
      rank_reason: `${input.gap.rank_reason}；选题可行性${
        feasibilityScore === 3 ? "绿" : feasibilityScore === 2 ? "黄" : "红"
      }`,
      profile_constraints:
        suppliedConstraints.length >= 2 ? suppliedConstraints : derivedConstraints.slice(0, 3),
    };
  });

  const titles = new Set<string>();
  for (const topic of topics) {
    const key = topic.title.replace(/\s+/g, "").toLowerCase();
    if (titles.has(key)) throw new SchemaError("3 个选题的题目不能重复。");
    titles.add(key);
  }
  return topics;
}

export function sanitizeGap(value: unknown): Gap {
  const item = asRecord(value, "gap");
  const type = normalizeGapType(item.type);
  if (!type) throw new SchemaError("gap.type 不是 5 类 MVP 缺口之一。");
  const evidenceIds = Array.from(new Set(readStringArray(item.evidence_ids, "gap.evidence_ids")));
  if (!evidenceIds.length) throw new SchemaError("gap.evidence_ids 至少需要 1 条证据。");
  const confidence = normalizeConfidence(item.confidence, "gap.confidence");
  const factors = isRecord(item.rank_factors) ? item.rank_factors : {};
  const evidenceFactor = readNumber(factors.evidence);
  const profileFactor = readNumber(factors.profile);
  const feasibilityFactor = readNumber(factors.feasibility);
  return {
    gap_id: readString(item.gap_id, "gap.gap_id", { required: true }),
    type,
    type_label: GAP_TYPES[type].label,
    statement: readString(item.statement, "gap.statement", { required: true, max: 500 }),
    short:
      readString(item.short, "gap.short", { max: 120 }) ||
      limit(readString(item.statement, "gap.statement", { required: true }), 28),
    rationale: readString(item.rationale, "gap.rationale"),
    paper_ids: readStringArray(item.paper_ids, "gap.paper_ids"),
    evidence_ids: evidenceIds,
    confidence,
    confidence_label: CONFIDENCE_LABELS[confidence],
    evidence_status: confidence === "low" ? "weak" : "supported",
    rank_score: readNumber(item.rank_score) ?? 0,
    rank_factors: {
      evidence: evidenceFactor == null ? 0 : Math.max(0, Math.min(3, evidenceFactor)),
      profile: profileFactor == null ? 0 : Math.max(0, Math.min(4, profileFactor)),
      feasibility:
        feasibilityFactor == null ? 0 : Math.max(0, Math.min(3, feasibilityFactor)),
    },
    rank_reason: readString(item.rank_reason, "gap.rank_reason"),
  };
}

export function sanitizeEvidence(value: unknown): Evidence {
  const item = asRecord(value, "evidence");
  const locator = asRecord(item.locator, "evidence.locator");
  const page = readNumber(locator.pdf_page);
  const paragraph = readNumber(locator.paragraph);
  const charStart = readNumber(locator.char_start);
  const charEnd = readNumber(locator.char_end);
  const quote = readString(item.quote, "evidence.quote", { required: true, max: 2500 });
  const validatorResult = String(item.validator_result ?? "");
  if (validatorResult !== "exact_match") {
    throw new SchemaError("evidence.validator_result 必须为 exact_match。");
  }
  return {
    evidence_id: readString(item.evidence_id, "evidence.evidence_id", { required: true }),
    paper_id: readString(item.paper_id, "evidence.paper_id", { required: true }),
    section: readString(item.section, "evidence.section") || "未标注",
    locator: {
      pdf_page: page == null ? 1 : Math.max(1, Math.round(page)),
      paragraph: paragraph == null ? 1 : Math.max(1, Math.round(paragraph)),
      char_start: charStart == null ? 0 : Math.max(0, Math.round(charStart)),
      char_end: charEnd == null ? quote.length : Math.max(0, Math.round(charEnd)),
      quote,
      printed_page: null,
    },
    quote,
    claim: readString(item.claim, "evidence.claim"),
    support: normalizeSupport(item.support) || "direct",
    validator_result: "exact_match",
    page_verified: item.page_verified !== false,
  };
}

export function isAnalysisRun(value: unknown): value is AnalysisRun {
  if (!isRecord(value)) return false;
  return (
    typeof value.run_id === "string" &&
    typeof value.schema_version === "string" &&
    Array.isArray(value.files) &&
    Array.isArray(value.papers) &&
    Array.isArray(value.evidence) &&
    Array.isArray(value.gaps) &&
    Array.isArray(value.topics) &&
    isRecord(value.profile)
  );
}
