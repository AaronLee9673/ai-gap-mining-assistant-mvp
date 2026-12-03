// Rebuilds the demo caches from the real course-corpus PDFs.
// This script uses only local PDF parsing + EvidenceMatcher; no LLM/API call.
// Usage: cd 06-MVP && npm run demo:regen
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EvidenceMatcher } from "../lib/evidence.ts";
import { parsePdfFile, PdfParseError } from "../lib/pdf.ts";
import {
  CONFIDENCE_LABELS,
  GAP_TYPES,
  PROMPT_VERSION,
  SCHEMA_VERSION,
  SUPPORT_LABELS,
} from "../lib/schema.ts";
import type {
  AnalysisRun,
  Confidence,
  Evidence,
  EvidenceLocator,
  Feasibility,
  FileRecord,
  Gap,
  GapType,
  Paper,
  ResearchProfile,
  RunError,
  Support,
  Topic,
} from "../lib/schema.ts";

const MVP_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const CORPUS_DIR = path.resolve(MVP_ROOT, "..", "参考文件", "AI就业文献PDF");
const DATA_DIR = path.join(MVP_ROOT, "data");

const PROFILE: ResearchProfile = {
  profile_id: "p_demo_construction",
  domain: "construction_management",
  direction: "建设管理（智能建造与项目管理）",
  interests: ["BIM 互操作", "数字孪生", "项目治理"],
  data_available: ["项目文档", "自采访谈"],
  methods: ["案例研究", "问卷"],
  advisor_requirements: "偏实证，最好有案例或项目数据；选题要能在 1 学期内完成。",
  constraints: "一学期；可接触 2–3 个在建项目；需符合研究伦理。",
};

const PROFILE_CONSTRAINTS = [
  "方向：建设管理（智能建造与项目管理），可把组织层面的 AI 采用问题转化为工程管理情境。",
  "方法：案例研究/问卷与混合方法匹配。",
  "约束：一学期内完成；需通过研究伦理审查。",
];

type SummaryFields = Pick<
  Paper,
  "research_question" | "method" | "data" | "findings" | "limitations" | "future_work"
>;

interface SourceSpec {
  paperId: string;
  fileName: string;
  authors: string[];
  summary: SummaryFields;
}

interface EvidenceSpec {
  evidenceId: string;
  paperId: string;
  page: number;
  quote: string;
  claim: string;
  section: string;
  support: Support;
}

interface TopicSpec {
  title: string;
  research_question: string;
  gap_link: string;
  method: string;
  data_plan: string;
  feasibility: Feasibility;
  risks: string[];
  evidence_ids: string[];
  rank_reason: string;
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function displayBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

function byRankScoreDesc<T extends { rank_score: number }>(left: T, right: T): number {
  return right.rank_score - left.rank_score;
}

const SOURCES: SourceSpec[] = [
  {
    paperId: "P1",
    fileName: "N02_人工智能发展对中国制造业就业的影响_2023.pdf",
    authors: ["朱嘉蔚", "金晓贝"],
    summary: {
      research_question: "人工智能发展如何影响中国制造业就业规模与技能结构，并是否存在空间溢出效应？",
      method: "基于 2011—2019 年省级面板数据，使用非线性模型与空间杜宾模型。",
      data: "2011—2019 年省级面板数据、制造业就业与技能结构数据。",
      findings: "人工智能发展对制造业就业规模和低技能就业呈正 U 型，对高技能就业呈倒 U 型，并存在空间溢出与区域异质性。",
      limitations: "未抽取",
      future_work: "未抽取",
    },
  },
  {
    paperId: "P2",
    fileName: "N28_工业机器人的应用如何影响劳动时长_2025.pdf",
    authors: ["邹艳君", "黄凌云", "张超", "叶丹"],
    summary: {
      research_question: "工业机器人的应用是否提高中国劳动者的超时工作概率，并扩大劳动时长差距？",
      method: "基于中国家庭追踪调查（CFPS）2010—2018 年数据匹配地区机器人安装密度，运用 Probit 模型与稳健性检验。",
      data: "中国家庭追踪调查（CFPS）2010—2018 年个体数据与地区工业机器人安装密度。",
      findings: "工业机器人应用显著提高超时工作概率，机制包括收入激励与岗位替代压力，并扩大高低技能劳动者的劳动时长差距。",
      limitations: "未抽取",
      future_work: "未抽取",
    },
  },
  {
    paperId: "P3",
    fileName: "N32_人工智能、劳动力任务类型与城市规模工资溢价_2023.pdf",
    authors: ["李静", "闫曰奇", "潘丽群"],
    summary: {
      research_question: "人工智能冲击下，非常规与常规劳动力获得的城市规模工资溢价有何差异？",
      method: "利用中国劳动力动态调查微观数据与人工智能应用数据，结合工具变量法、重新划分劳动力类型和扩展样本检验。",
      data: "中国劳动力动态调查（CLDS）微观数据与人工智能应用数据。",
      findings: "人工智能使非常规劳动力获得更高的城市规模工资溢价，结论在工具变量等稳健性检验下成立。",
      limitations: "未抽取",
      future_work: "未抽取",
    },
  },
  {
    paperId: "P4",
    fileName: "N03_生成式人工智能技术如何影响专业型工作_软件工程_2024.pdf",
    authors: ["马晔风", "陈楠", "崔雪彬"],
    summary: {
      research_question: "生成式 AI 在应用早期如何影响软件工程等专业型工作？",
      method: "基于某软件服务公司不同业务部门使用 GitHub Copilot 的案例，结合编程用例评分与开发者使用记录。",
      data: "某软件服务公司的 Copilot 使用记录与编程用例评分数据。",
      findings: "现阶段生成式 AI 对专业型工作的冲击有限，以效率提升为主；通用场景效果最高，前沿技术场景较弱，长期可能转向人机合作。",
      limitations: "单公司早期案例，回顾性经验证据有限；作者指出当前研究多为前瞻性、预测性研究。",
      future_work: "本文结果对理解专业型劳动者与人工智能技术进步之间的良性关系具有启发意义。",
    },
  },
  {
    paperId: "P5",
    fileName: "N09_人工智能发展如何影响劳动技能溢价_2026.pdf",
    authors: ["张辽", "郭泱君"],
    summary: {
      research_question: "人工智能发展如何影响劳动技能溢价，其作用机制与异质性如何？",
      method: "基于 2010—2023 年沪深 A 股上市公司面板数据与年报文本，考察机制、异质性与内生性。",
      data: "2010—2023 年沪深 A 股上市公司面板数据与年报文本。",
      findings: "人工智能发展显著加剧劳动技能溢价，机制包括劳动替代效应与劳动创造效应；机器学习技术的影响更明显。",
      limitations: "作者指出人工智能技术同时蕴含替代与创造效应，净影响仍需进一步验证。",
      future_work: "未抽取",
    },
  },
  {
    paperId: "P6",
    fileName: "N08_人工智能对女性性别角色观念的影响_2026.pdf",
    authors: ["候永康", "王科斌"],
    summary: {
      research_question: "人工智能如何影响女性对传统性别角色观念的认同？",
      method: "基于中国综合社会调查（CGSS）四期数据，检验就业替代与收入挤压机制及异质性。",
      data: "中国综合社会调查（CGSS）2015、2017、2018、2021 年四期数据。",
      findings: "人工智能显著提高女性对“男主外、女主内”传统观念的认同；农村户籍、非正规就业与托育服务供给匮乏地区更强。",
      limitations: "未抽取",
      future_work: "未抽取",
    },
  },
  {
    paperId: "P7",
    fileName: "N35_机器人应用与区域劳动力市场：基于动态面板模型的研究_2023.pdf",
    authors: ["赵曼"],
    summary: {
      research_question: "机器人应用如何影响中国区域劳动力市场，是否存在动态与空间效应？",
      method: "基于联合国贸易数据库的中国机器人进口数据建立动态面板回归模型，并分析区域异质性与空间效应。",
      data: "联合国贸易数据库中国机器人进口数据、国泰安数据库与《中国工业统计年鉴》。",
      findings: "机器人应用显著促进中国制造业就业，对东中部地区、低人力资本水平地区和高机器人密度地区的促进作用更强。",
      limitations: "作者指出已有文献多关注同一时期就业，尚未充分探究就业的动态效应。",
      future_work: "未抽取",
    },
  },
  {
    paperId: "P8",
    fileName: "N37_智能制造、职业教育与劳动力技能结构升级_2025.pdf",
    authors: ["章潇萌", "胡彬", "刘相波"],
    summary: {
      research_question: "智能制造与职业教育政策如何影响劳动力技能结构升级？",
      method: "在内生教育决策框架下构建理论模型并进行数值模拟，分析职业教育政策效果。",
      data: "2010—2020 年中国家庭追踪调查（CFPS）、劳动统计年鉴及已有研究参数。",
      findings: "教育经费向职业教育倾斜能增加职业技能劳动力供给但不提高回报率；当职业技能与智能制造互补性增强时，回报率将上升。",
      limitations: "未将智能制造技术进步内生化，也未将产出目标纳入政策分析。",
      future_work: "未来研究可将智能制造技术进步内生化，并在多重目标下比较最优政策。",
    },
  },
  {
    paperId: "P9",
    fileName: "W07_AcemogluRestrepo_The_Wrong_Kind_of_AI_NBER25682_2019.pdf",
    authors: ["Daron Acemoglu", "Pascual Restrepo"],
    summary: {
      research_question: "人工智能技术方向如何影响劳动需求与劳动份额？",
      method: "理论论证与文献综合，区分自动化技术与创造新任务的技术。",
      data: "文献与宏观证据（理论论文）。",
      findings: "近年技术变革偏向自动化，可能压低劳动需求、劳动份额并加剧不平等；需要更多创造新任务的 AI。",
      limitations: "未抽取",
      future_work: "需要更多关注创造新任务、提升劳动需求的 AI 技术方向。",
    },
  },
  {
    paperId: "P10",
    fileName: "W08_Acemoglu等_AI_and_Jobs_Evidence_from_Online_Vacancies_NBER28257_2020.pdf",
    authors: ["Daron Acemoglu", "David Autor", "Jonathon Hazell", "Pascual Restrepo"],
    summary: {
      research_question: "AI 暴露如何影响企业招聘、技能结构与就业？",
      method: "使用 2010 年以来美国在线职位空缺的企业层面数据，构建 AI 暴露度并回归。",
      data: "Burning Glass 在线职位空缺数据（2010 年起）。",
      findings: "AI 相关职位快速增长；AI 暴露企业减少非 AI 与总体招聘并改变技能结构，但总量层面效应尚不可检测。",
      limitations: "作者指出企业层面负效应与总量零效应并存的原因待研究；AI 暴露测度可能遗漏其他影响；未来 AI 技术能力不同。",
      future_work: "需要进一步研究企业层面效应与总量效应并存的原因，并检验未来 AI 技术的互补或替代性。",
    },
  },
];

const FAILED_SOURCE = {
  paperId: "P11",
  fileName: "N20_工业智能化、劳动力技能结构与行业收入差距_2025.pdf",
  title: "工业智能化、劳动力技能结构与行业收入差距",
};

const EVIDENCE_SPECS: EvidenceSpec[] = [
  {
    evidenceId: "ev_001",
    paperId: "P4",
    page: 2,
    quote:
      "由于生成式 AI 技术仍处于商业应用的早期阶段，当前围绕生成式 AI 技术对劳动力市场影响的研究大多是前瞻性、预测性研究。",
    claim: "该文指出，当前关于生成式 AI 劳动力市场影响的研究大多是前瞻性、预测性研究。",
    section: "引言",
    support: "direct",
  },
  {
    evidenceId: "ev_002",
    paperId: "P10",
    page: 28,
    quote: "Our results leave open important questions and have evident shortcomings.",
    claim: "作者明确写道，其研究结果仍留下重要问题并且存在明显局限。",
    section: "Discussion / Limitations",
    support: "direct",
  },
  {
    evidenceId: "ev_003",
    paperId: "P2",
    page: 3,
    quote: "现有研究在探讨超时工作的成因时往往忽略了技术进步的影响，并且对劳动时长差距的关注不足。",
    claim: "该文指出，现有超时工作研究往往忽略技术进步的影响，并对劳动时长差距关注不足。",
    section: "研究贡献",
    support: "direct",
  },
  {
    evidenceId: "ev_004",
    paperId: "P7",
    page: 2,
    quote: "已有文献通常关注机器人应用对同一时期就业的影响，尚未探究就业的动态效应",
    claim: "该文指出，已有文献通常关注同一时期的就业影响，尚未探究就业的动态效应。",
    section: "引言",
    support: "direct",
  },
  {
    evidenceId: "ev_005",
    paperId: "P6",
    page: 1,
    quote:
      "异质性分析显示，农村户籍、非正规就业以及托育服务供给匮乏地区的女性受到的观念冲击更大。",
    claim: "该文发现，农村户籍、非正规就业以及托育服务供给匮乏地区的女性受到的观念冲击更大。",
    section: "摘要",
    support: "direct",
  },
  {
    evidenceId: "ev_006",
    paperId: "P7",
    page: 1,
    quote: "机器人应用对东中部地区、低人力资本水平地区和高机器人密度地区就业的促进作用更强。",
    claim: "该文发现，机器人应用对东中部地区、低人力资本水平地区和高机器人密度地区的就业促进作用更强。",
    section: "摘要",
    support: "direct",
  },
  {
    evidenceId: "ev_007",
    paperId: "P5",
    page: 2,
    quote:
      "人工智能技术同时蕴含的劳动替代效应与劳动创造效应相互交织，其净影响最终会对技能溢价产生何种影响仍是亟待验证的重要问题。",
    claim: "该文指出，替代效应与创造效应相互交织，人工智能对技能溢价的净影响仍是亟待验证的重要问题。",
    section: "文献回顾与理论分析",
    support: "direct",
  },
  {
    evidenceId: "ev_008",
    paperId: "P8",
    page: 18,
    quote:
      "未来研究可将智能制造技术进步内生化，并将智能制造与机器学习纳入统一的研究框架，以考察内生化的智能技术进步对劳动力市场的影响。",
    claim: "作者建议未来研究将智能制造技术进步内生化，并将智能制造与机器学习纳入统一研究框架。",
    section: "结论与未来研究",
    support: "direct",
  },
  {
    evidenceId: "ev_009",
    paperId: "P4",
    page: 2,
    quote: "关于生成式 AI 技术影响劳动就业的回顾性经验证据非常有限，针对专业型工作的经验研究则更加少见。",
    claim: "该文指出，关于生成式 AI 影响劳动就业的回顾性经验证据非常有限，针对专业型工作的经验研究更少见。",
    section: "引言",
    support: "direct",
  },
  {
    evidenceId: "ev_010",
    paperId: "P10",
    page: 28,
    quote: "Finally, because the next generation of AI-enabled technologies will likely have different capabilities from the current generation, our results do not foretell whether future AI technologies will prove more complementary or more substitutable with human capabilities.",
    claim: "作者指出，由于下一代 AI 技术能力可能不同，当前结果无法预测未来 AI 技术对人类能力是更互补还是更替代。",
    section: "Discussion / Limitations",
    support: "direct",
  },
  {
    evidenceId: "ev_011",
    paperId: "P2",
    page: 1,
    quote: "工业机器人的应用显著提高了中国劳动者的超时工作概率。",
    claim: "该文发现，工业机器人的应用显著提高了中国劳动者的超时工作概率。",
    section: "摘要",
    support: "direct",
  },
  {
    evidenceId: "ev_012",
    paperId: "P7",
    page: 1,
    quote: "本文基于联合国贸易数据库的中国机器人进口数据建立动态面板回归模型，研究机器人应用对中国区域劳动力市场的影响及机制。",
    claim: "该文基于中国机器人进口数据建立动态面板回归模型，研究机器人应用对区域劳动力市场的影响及机制。",
    section: "摘要",
    support: "direct",
  },
  {
    evidenceId: "ev_013",
    paperId: "P6",
    page: 3,
    quote: "人工智能对女性性别角色观念的影响存在显著的户籍、职业和区域异质性。",
    claim: "该文指出，人工智能对女性性别角色观念的影响存在显著的户籍、职业和区域异质性。",
    section: "研究贡献",
    support: "direct",
  },
  {
    evidenceId: "ev_014",
    paperId: "P6",
    page: 24,
    quote: "相较于城镇女性，农村女性受教育水平偏低，人力资本积累不足，在劳动力市场中多从事常规性、体力型工作，而此类工作被人工智能替代的风险更高，因而更容易遭受就业和收入冲击。",
    claim: "该文认为，农村女性人力资本较低、多从事更易被人工智能替代的工作，因而更容易遭受就业和收入冲击。",
    section: "异质性分析",
    support: "direct",
  },
  {
    evidenceId: "ev_015",
    paperId: "P5",
    page: 3,
    quote: "相比之下，针对人工智能细分技术对劳动技能溢价异质性影响的研究仍较有限。",
    claim: "该文指出，针对人工智能细分技术对劳动技能溢价异质性影响的研究仍较有限。",
    section: "引言",
    support: "direct",
  },
  {
    evidenceId: "ev_016",
    paperId: "P5",
    page: 1,
    quote: "机制分析表明，人工智能发展通过发挥劳动替代效应和劳动创造效应，导致技能溢价扩大。",
    claim: "该文机制分析表明，人工智能通过替代效应和创造效应导致技能溢价扩大。",
    section: "摘要",
    support: "direct",
  },
  {
    evidenceId: "ev_017",
    paperId: "P3",
    page: 1,
    quote: "人工智能是任务偏向型技术，其广泛应用可能会扩大工资差距，但对城市规模工资溢价影响需深入研究。",
    claim: "该文指出，人工智能是任务偏向型技术，可能扩大工资差距，但其对城市规模工资溢价的影响仍需深入研究。",
    section: "摘要",
    support: "direct",
  },
  {
    evidenceId: "ev_018",
    paperId: "P8",
    page: 18,
    quote: "第一，未将智能制造技术进步内生化，因而无法讨论智能制造发展与高技能劳动力之间的正反馈机制。",
    claim: "作者指出，该文未将智能制造技术进步内生化，因而无法讨论智能制造发展与高技能劳动力之间的正反馈机制。",
    section: "结论与未来研究",
    support: "direct",
  },
  {
    evidenceId: "ev_019",
    paperId: "P8",
    page: 18,
    quote: "第二，本文在政策分析中主要关注智能制造发展对劳动力市场的影响，未将产出目标纳入考量。因此，未来研究可在比较产出最大化、劳动力技能结构升级等多重目标的基础上，探讨不同目标下最优政策的差异。",
    claim: "作者建议，未来研究可在比较产出最大化与劳动力技能结构升级等多重目标的基础上，探讨不同目标下的最优政策差异。",
    section: "结论与未来研究",
    support: "direct",
  },
  {
    evidenceId: "ev_020",
    paperId: "P8",
    page: 1,
    quote: "教育经费向职业教育倾斜能够显著增加职业技能劳动力供给，但无法提高职业教育回报率；职业技能的供需失衡将导致职业教育资源配置效率低下；随着职业技能劳动力与智能制造技术的互补性增强，职业教育回报率将上升。",
    claim: "该文发现，教育经费向职业教育倾斜能增加职业技能劳动力供给而不提高回报率；供需失衡会降低资源配置效率，互补性增强后回报率将上升。",
    section: "摘要",
    support: "direct",
  },
];

const GAP_SPECS: Array<{
  gapId: string;
  type: GapType;
  statement: string;
  short: string;
  rationale: string;
  evidenceIds: string[];
  confidence: Confidence;
  rankReason: string;
}> = [
  {
    gapId: "gap_1",
    type: "evidence",
    statement: "生成式 AI 对专业型工作的长期职业轨迹缺少纵向与跨企业证据",
    short: "生成式 AI 纵向证据不足",
    rationale:
      "N03 指出回顾性证据与专业工作研究很少，W08 也承认其结论仍存重要问题和局限，并且无法预测下一代 AI 技术的替代或互补方向；跨企业、长期的个体职业轨迹证据仍然不足。",
    evidenceIds: ["ev_001", "ev_002", "ev_009", "ev_010"],
    confidence: "high",
    rankReason: "证据强（4 条/2 篇）+ 匹配导师实证要求 + 可行性绿",
  },
  {
    gapId: "gap_2",
    type: "method",
    statement: "机器人应用与劳动时长的因果识别与动态机制仍待加强",
    short: "机器人应用与劳动时长识别",
    rationale:
      "N28 指出既有超时工作研究往往忽略技术进步且对劳动时长差距关注不足；N35 指出现有研究缺少动态效应分析，并以动态面板模型处理区域就业效应。",
    evidenceIds: ["ev_003", "ev_004", "ev_011", "ev_012"],
    confidence: "medium",
    rankReason: "证据中（4 条/2 篇）+ 画像匹配有限 + 可行性绿",
  },
  {
    gapId: "gap_3",
    type: "context",
    statement: "AI 对女性就业与性别观念的冲击缺少区域与照护情境比较证据",
    short: "AI、女性与区域情境",
    rationale:
      "N08 发现 AI 对女性性别观念的影响存在户籍、职业与区域异质性，并指出农村女性更易遭受就业和收入冲击；N35 也发现机器人就业效应随区域和人力资本条件不同而不同。",
    evidenceIds: ["ev_005", "ev_006", "ev_013", "ev_014"],
    confidence: "medium",
    rankReason: "证据中（4 条/2 篇）+ 画像匹配有限 + 可行性绿",
  },
  {
    gapId: "gap_4",
    type: "knowledge",
    statement: "技能溢价扩大的任务级机制与企业边界条件仍待验证",
    short: "技能溢价机制",
    rationale:
      "N09 明确指出替代与创造效应交织、AI 细分技术与技能溢价的异质性研究仍有限；N32 也指出 AI 作为任务偏向型技术对工资差距的影响仍需深入研究。",
    evidenceIds: ["ev_007", "ev_015", "ev_016", "ev_017"],
    confidence: "low",
    rankReason: "机制证据有限（4 条/2 篇）+ 画像匹配有限 + 可行性绿",
  },
  {
    gapId: "gap_5",
    type: "future",
    statement: "智能制造与职业教育对技能结构升级的内生化机制需要后续研究",
    short: "职业教育内生机制",
    rationale:
      "N37 作者明确承认未将智能制造技术进步内生化，也未纳入产出目标，并建议未来研究在统一框架与多重目标下评估职业教育政策。",
    evidenceIds: ["ev_008", "ev_018", "ev_019", "ev_020"],
    confidence: "medium",
    rankReason: "明确未来工作（4 条/1 篇）+ 画像匹配有限 + 可行性绿",
  },
];

const TOPIC_SPECS: Record<string, TopicSpec[]> = {
  gap_1: [
    {
      title: "生成式 AI 对软件工程师职业轨迹的纵向研究",
      research_question: "生成式 AI 暴露度如何影响软件工程师 3–5 年的职业流动与技能升级？",
      gap_link: "填补 gap_1：现有研究多为前瞻性/预测性分析；引用 ev_001/ev_002。",
      method: "纵向面板 + 半结构访谈",
      data_plan: "招聘平台或企业使用记录的纵向数据 + 10–15 位工程师访谈；若平台数据不可得，改用企业合作与回顾性问卷。",
      feasibility: { data: "yellow", skills: "green", time: "yellow", advisor: "green" },
      risks: ["平台数据偏差与样本流失", "访谈样本代表性有限"],
      evidence_ids: ["ev_001", "ev_002"],
      rank_reason: "缺口证据强 + 方法匹配 + 数据可行性黄",
    },
    {
      title: "AI 编程助手与初级开发者技能成长：企业准实验",
      research_question: "AI 编程助手的使用强度如何影响初级开发者的技能成长与任务承担？",
      gap_link: "从 gap_1 的长期轨迹推进到技能成长机制；引用 ev_001/ev_002。",
      method: "企业合作准实验 + 问卷",
      data_plan: "企业开发者问卷与使用日志；若拿不到日志，改用以自报使用强度为主的问卷。",
      feasibility: { data: "yellow", skills: "green", time: "yellow", advisor: "green" },
      risks: ["实验招募难", "自报数据偏差"],
      evidence_ids: ["ev_001", "ev_002"],
      rank_reason: "缺口证据强 + 方法匹配 + 数据可行性黄",
    },
    {
      title: "生成式 AI 暴露与岗位任务重构：多案例研究",
      research_question: "在专业服务团队中，生成式 AI 暴露度如何驱动岗位任务重构？",
      gap_link: "从 gap_1 的个体轨迹转向团队任务重构；引用 ev_001/ev_002。",
      method: "多案例研究（3–5 家企业）",
      data_plan: "企业访谈、岗位文档与团队观察；若企业准入困难，改用公开案例与专家访谈。",
      feasibility: { data: "green", skills: "green", time: "yellow", advisor: "green" },
      risks: ["案例外推有限", "企业准入不确定"],
      evidence_ids: ["ev_001", "ev_002"],
      rank_reason: "缺口证据强 + 案例方法匹配 + 可行性黄",
    },
  ],
  gap_2: [
    {
      title: "机器人应用与劳动时长的动态面板研究",
      research_question: "机器人应用的外生变化如何影响劳动者的劳动时长与超时工作？",
      gap_link: "直接回应 gap_2 的因果识别与动态机制问题；引用 ev_003/ev_004。",
      method: "动态面板 + 准实验设计",
      data_plan: "区域面板数据 + 机器人进口或产业政策冲击；若平行趋势不成立，改用合成控制并补充访谈。",
      feasibility: { data: "yellow", skills: "green", time: "yellow", advisor: "green" },
      risks: ["平行趋势假设可能不成立", "区域面板口径不一致"],
      evidence_ids: ["ev_003", "ev_004"],
      rank_reason: "缺口证据中 + 方法匹配 + 数据可行性黄",
    },
    {
      title: "机器人应用与超时工作的多案例过程追踪",
      research_question: "制造企业引入机器人后，工时安排通过什么组织机制发生变化？",
      gap_link: "补充 gap_2 的机制证据；引用 ev_003/ev_004。",
      method: "多案例过程追踪",
      data_plan: "3–4 家制造企业的访谈、排班记录与项目文档；若企业准入困难，改用公开案例与行业专家访谈。",
      feasibility: { data: "yellow", skills: "green", time: "yellow", advisor: "green" },
      risks: ["现场准入不确定", "回溯访谈存在记忆偏差"],
      evidence_ids: ["ev_003", "ev_004"],
      rank_reason: "缺口证据中 + 案例方法匹配 + 可行性黄",
    },
    {
      title: "机器人应用与劳动时长关系的复制与稳健性研究",
      research_question: "在替代样本和替代工时度量下，机器人应用与劳动时长的关系是否稳健？",
      gap_link: "检验 gap_2 中既有识别的稳健性；引用 ev_003/ev_004。",
      method: "复制研究 + 稳健性检验",
      data_plan: "复用公开调查与区域面板，替换工时口径与模型设定；若原始数据不可得，改用公开汇总数据。",
      feasibility: { data: "green", skills: "green", time: "yellow", advisor: "yellow" },
      risks: ["原始数据或代码不可得", "多重检验导致假阳性"],
      evidence_ids: ["ev_003", "ev_004"],
      rank_reason: "缺口证据中 + 数据可行 + 方法需补",
    },
  ],
  gap_3: [
    {
      title: "AI 暴露、女性就业与区域差异：跨区域比较研究",
      research_question: "不同区域 AI 暴露度如何影响女性就业结构与性别观念？",
      gap_link: "回应 gap_3 的区域/照护情境比较不足；引用 ev_005/ev_006。",
      method: "比较案例研究 + 区域面板",
      data_plan: "2–3 个区域的统计数据、政策文件与 12–15 位从业者访谈；若区域数据不可比，改用同一区域内的多城市比较。",
      feasibility: { data: "yellow", skills: "green", time: "yellow", advisor: "green" },
      risks: ["区域指标口径不可比", "案例选择偏差"],
      evidence_ids: ["ev_005", "ev_006"],
      rank_reason: "缺口证据中 + 方法匹配 + 可行性黄",
    },
    {
      title: "AI 与女性职业流动：多地区问卷研究",
      research_question: "生成式 AI 暴露度如何影响女性劳动者的职业流动意愿与技能升级？",
      gap_link: "补充 gap_3 的个体层证据；引用 ev_005/ev_006。",
      method: "多地区问卷 + 分层抽样",
      data_plan: "2–3 个城市的分层问卷；若回收不足，补充在线样本并进行敏感性分析。",
      feasibility: { data: "yellow", skills: "green", time: "yellow", advisor: "yellow" },
      risks: ["样本回收与代表性", "自报暴露度测量误差"],
      evidence_ids: ["ev_005", "ev_006"],
      rank_reason: "缺口证据中 + 问卷方法匹配 + 可行性黄",
    },
    {
      title: "托育服务、AI 替代与女性劳动供给：政策情境研究",
      research_question: "托育服务供给如何调节 AI 替代风险对女性劳动供给的影响？",
      gap_link: "聚焦 gap_3 的照护情境边界；引用 ev_005/ev_006。",
      method: "政策文本与区域面板分析",
      data_plan: "托育政策、统计年鉴与区域 AI 暴露指标；若政策数据不足，补充地方访谈。",
      feasibility: { data: "green", skills: "green", time: "green", advisor: "yellow" },
      risks: ["托育政策口径不一致", "区域匹配误差"],
      evidence_ids: ["ev_005", "ev_006"],
      rank_reason: "缺口证据中 + 数据可行 + 政策分析方法需补",
    },
  ],
  gap_4: [
    {
      title: "技能溢价的任务级机制：跨行业混合方法研究",
      research_question: "任务结构差异如何解释 AI 技能溢价的行业异质性？",
      gap_link: "回应 gap_4 的机制与边界条件；引用 ev_007。",
      method: "混合方法（行业面板 + 案例）",
      data_plan: "公开行业任务数据与 2–3 个行业访谈；若任务数据缺失，改用招聘文本构造任务指标。",
      feasibility: { data: "yellow", skills: "yellow", time: "yellow", advisor: "green" },
      risks: ["任务指标构造效度", "跨行业可比性"],
      evidence_ids: ["ev_007"],
      rank_reason: "单篇证据 + 方法待补 + 可行性黄",
    },
    {
      title: "AI 技术细分与技能溢价：企业面板研究",
      research_question: "符号系统、机器人与机器学习技术对技能溢价的影响有何差异？",
      gap_link: "补充 gap_4 的技术边界条件；引用 ev_007。",
      method: "企业面板 + 技术细分指标",
      data_plan: "上市公司年报文本与技能结构指标；若技术指标不可得，改用行业层面代理变量。",
      feasibility: { data: "yellow", skills: "yellow", time: "yellow", advisor: "green" },
      risks: ["技术代理变量误差", "企业样本选择"],
      evidence_ids: ["ev_007"],
      rank_reason: "单篇证据 + 数据可行性黄 + 方法待补",
    },
    {
      title: "技能溢价机制争议的复制与元分析",
      research_question: "现有研究对技能溢价机制结论差异的来源是什么？",
      gap_link: "直接审视 gap_4 的机制不确定性；引用 ev_007。",
      method: "复制研究 + 元分析",
      data_plan: "收集可获得的公开研究与统计结果；若原始数据不可得，改用效应量编码与敏感性分析。",
      feasibility: { data: "green", skills: "yellow", time: "green", advisor: "green" },
      risks: ["研究筛选偏差", "效应量口径不一"],
      evidence_ids: ["ev_007"],
      rank_reason: "单篇证据 + 数据可行 + 方法需补",
    },
  ],
  gap_5: [
    {
      title: "智能制造内生化与职业教育回报的长期追踪研究",
      research_question: "智能制造技术进步与职业教育投入如何共同影响技能结构与职业教育回报？",
      gap_link: "回应 gap_5 的作者未来工作建议；引用 ev_008。",
      method: "纵向追踪 + 内生技术模型",
      data_plan: "学校与企业合作的 3 年追踪数据；若追踪流失严重，改用行政数据与回顾性问卷。",
      feasibility: { data: "yellow", skills: "green", time: "red", advisor: "green" },
      risks: ["样本流失与追踪成本", "时间跨度超出学期"],
      evidence_ids: ["ev_008"],
      rank_reason: "单篇明确未来工作 + 方向匹配 + 时间可行性红",
    },
    {
      title: "职业教育专业设置与智能制造技能需求的匹配研究",
      research_question: "职业院校专业设置与智能制造岗位技能需求的错配如何形成并调整？",
      gap_link: "将 gap_5 的内生化问题落到专业设置与技能匹配；引用 ev_008。",
      method: "纵向多案例研究",
      data_plan: "2 所职业院校、2 轮追踪访谈与课程文档；若准入困难，改用公开案例与政策档案。",
      feasibility: { data: "green", skills: "green", time: "yellow", advisor: "green" },
      risks: ["现场准入不确定", "案例外推有限"],
      evidence_ids: ["ev_008"],
      rank_reason: "单篇明确未来工作 + 案例方法匹配 + 可行性黄",
    },
    {
      title: "职业教育政策的模拟与多目标评估",
      research_question: "在技能结构与产出双重目标下，职业教育政策的最优组合是什么？",
      gap_link: "回应 gap_5 关于内生化与多目标评估的建议；引用 ev_008。",
      method: "政策模拟 / 多目标评估",
      data_plan: "公开统计与参数校准；若参数不稳定，进行敏感性分析与情景分析。",
      feasibility: { data: "green", skills: "yellow", time: "yellow", advisor: "green" },
      risks: ["参数校准主观", "模型外部效度有限"],
      evidence_ids: ["ev_008"],
      rank_reason: "单篇明确未来工作 + 数据可行 + 方法需补",
    },
  ],
};

function rankFactorsFor(confidence: Confidence) {
  const evidence = confidence === "high" ? 3 : confidence === "medium" ? 2 : 1;
  return { evidence, profile: 1, feasibility: 3 };
}

function rankScoreFor(confidence: Confidence): number {
  const factors = rankFactorsFor(confidence);
  return 2 * factors.evidence + factors.profile + factors.feasibility;
}

function feasibilityScore(feasibility: Feasibility): number {
  const values = Object.values(feasibility);
  if (values.includes("red")) return 1;
  if (values.includes("yellow")) return 2;
  return 3;
}

function buildTopic(
  gap: Gap,
  spec: TopicSpec,
  index: number,
): Topic {
  const evidenceScore = gap.rank_factors.evidence;
  const score = 2 * evidenceScore + gap.rank_factors.profile + feasibilityScore(spec.feasibility);
  return {
    topic_id: `topic_${gap.gap_id}_${index + 1}`,
    gap_id: gap.gap_id,
    title: spec.title,
    research_question: spec.research_question,
    gap_link: spec.gap_link,
    method: spec.method,
    data_plan: spec.data_plan,
    feasibility: spec.feasibility,
    risks: spec.risks,
    evidence_ids: spec.evidence_ids,
    rank_score: score,
    rank_reason: spec.rank_reason,
    profile_constraints: PROFILE_CONSTRAINTS,
  };
}

async function main() {
  const corpusNames = new Set(await readdir(CORPUS_DIR));
  const parsedByPaper = new Map<
    string,
    Awaited<ReturnType<typeof parsePdfFile>>
  >();
  const papers: Paper[] = [];
  const files: FileRecord[] = [];
  const errors: RunError[] = [];
  const evidenceCounts = new Map<string, number>();
  const parsedEvidence: Evidence[] = [];

  for (let index = 0; index < SOURCES.length; index += 1) {
    const source = SOURCES[index];
    check(corpusNames.has(source.fileName), `Missing source PDF: ${source.fileName}`);
    const filePath = path.join(CORPUS_DIR, source.fileName);
    const info = await stat(filePath);
    const bytes = new Uint8Array(await readFile(filePath));
    const parsed = await parsePdfFile(source.fileName, bytes);
    check(parsed.textQuality === "good", `${source.fileName} parse quality is ${parsed.textQuality}`);
    parsedByPaper.set(source.paperId, parsed);
    papers.push({
      paper_id: source.paperId,
      file_name: source.fileName,
      title: parsed.title,
      authors: source.authors,
      year: parsed.year,
      language: parsed.language,
      parse_status: "parsed",
      text_quality: parsed.textQuality,
      page_count: parsed.pageCount,
      sections: parsed.sections,
      ...source.summary,
      demo_note:
        "演示缓存：元数据与证据来自课堂语料源 PDF；字段摘要按摘要与正文人工校订；未调用 LLM。",
    });
    files.push({
      file_id: `f_demo_${String(index + 1).padStart(2, "0")}`,
      name: source.fileName,
      size: info.size,
      status: "parsed",
      meta: `${displayBytes(info.size)} · ${parsed.pageCount} 页 · 文本质量 ${parsed.textQuality}`,
      page_count: parsed.pageCount,
    });
  }

  const matcher = new EvidenceMatcher(
    new Map(
      Array.from(parsedByPaper.entries()).map(([paperId, parsed]) => [
        paperId,
        parsed.pages,
      ]),
    ),
  );

  for (const spec of EVIDENCE_SPECS) {
    const source = SOURCES.find((entry) => entry.paperId === spec.paperId);
    check(source, `Evidence ${spec.evidenceId} references unknown paper ${spec.paperId}`);
    const match = matcher.match(spec.paperId, spec.quote, spec.page);
    check(match, `Evidence ${spec.evidenceId} quote not found in ${source.fileName}`);
    check(match.pageVerified, `Evidence ${spec.evidenceId} page hint is not verified`);
    check(match.locator.pdf_page === spec.page, `Evidence ${spec.evidenceId} page mismatch`);
    const evidence: Evidence = {
      evidence_id: spec.evidenceId,
      paper_id: spec.paperId,
      section: spec.section,
      locator: match.locator,
      quote: match.locator.quote,
      claim: spec.claim,
      support: spec.support,
      validator_result: "exact_match",
      page_verified: true,
    };
    parsedEvidence.push(evidence);
    evidenceCounts.set(spec.paperId, (evidenceCounts.get(spec.paperId) ?? 0) + 1);
  }

  files.forEach((file, index) => {
    if (file.status !== "parsed") return;
    const paperId = SOURCES[index].paperId;
    const count = evidenceCounts.get(paperId) ?? 0;
    file.meta = `${file.meta} · 证据 ${count} 条 · 源 PDF 已校验`;
  });

  const failedPath = path.join(CORPUS_DIR, FAILED_SOURCE.fileName);
  check(corpusNames.has(FAILED_SOURCE.fileName), `Missing failed sample PDF: ${FAILED_SOURCE.fileName}`);
  const failedInfo = await stat(failedPath);
  let failedReason = "未提取到可读文本，可能是扫描版、图片型或受保护的 PDF；本 MVP 不提供 OCR。";
  try {
    await parsePdfFile(FAILED_SOURCE.fileName, new Uint8Array(await readFile(failedPath)));
    throw new Error(`Expected ${FAILED_SOURCE.fileName} to be a no-text failure sample`);
  } catch (error) {
    if (error instanceof PdfParseError) failedReason = error.message;
    else if (!/Expected/.test(String(error))) throw error;
  }
  const failedPaper: Paper = {
    paper_id: FAILED_SOURCE.paperId,
    file_name: FAILED_SOURCE.fileName,
    title: FAILED_SOURCE.title,
    authors: [],
    year: 2025,
    language: "zh",
    parse_status: "failed",
    text_quality: "garbled",
    page_count: 0,
    sections: [],
    research_question: "未抽取",
    method: "未抽取",
    data: "未抽取",
    findings: "未抽取",
    limitations: "未抽取",
    future_work: "未抽取",
    failure_reason: failedReason,
    demo_note: "课堂语料中文本不可提取的 PDF，用于演示逐文件失败隔离；未生成任何证据。",
  };
  papers.push(failedPaper);
  files.push({
    file_id: "f_demo_11",
    name: FAILED_SOURCE.fileName,
    size: failedInfo.size,
    status: "failed",
    meta: `${displayBytes(failedInfo.size)} · 解析失败`,
    error: failedReason,
  });
  errors.push({
    scope: "parse",
    file_name: FAILED_SOURCE.fileName,
    message: failedReason,
  });

  const evidenceById = new Map(parsedEvidence.map((entry) => [entry.evidence_id, entry]));
  const gaps: Gap[] = GAP_SPECS.map((spec) => {
    const evidence = spec.evidenceIds.map((id) => {
      const item = evidenceById.get(id);
      check(item, `Gap ${spec.gapId} references missing evidence ${id}`);
      return item;
    });
    const paperIds = unique(evidence.map((entry) => entry.paper_id));
    const factors = rankFactorsFor(spec.confidence);
    return {
      gap_id: spec.gapId,
      type: spec.type,
      type_label: GAP_TYPES[spec.type].label,
      statement: spec.statement,
      short: spec.short,
      rationale: spec.rationale,
      paper_ids: paperIds,
      evidence_ids: spec.evidenceIds,
      confidence: spec.confidence,
      confidence_label: CONFIDENCE_LABELS[spec.confidence],
      evidence_status: spec.confidence === "low" ? "weak" : "supported",
      rank_score: rankScoreFor(spec.confidence),
      rank_factors: factors,
      rank_reason: spec.rankReason,
    };
  });

  check(gaps.length === 5, "Demo must contain exactly 5 gaps");
  check(new Set(gaps.map((gap) => gap.type)).size === 5, "Demo must cover all 5 gap types");
  check(gaps.filter((gap) => gap.confidence === "low").length === 1, "Demo must have exactly one low-confidence gap");
  check(gaps.filter((gap) => gap.type === "method").length === 1, "Demo must have exactly one method gap");

  const sortedGaps = [...gaps].sort(byRankScoreDesc);
  check(
    sortedGaps.every((gap, index) => index === 0 || sortedGaps[index - 1].rank_score >= gap.rank_score),
    "Demo gaps must be sorted by rank_score descending",
  );
  const gap4Index = sortedGaps.findIndex((gap) => gap.gap_id === "gap_4");
  const gap5Index = sortedGaps.findIndex((gap) => gap.gap_id === "gap_5");
  check(gap4Index > gap5Index, "gap_4 (score 6) must appear after gap_5 (score 8)");

  const topics: Topic[] = sortedGaps.flatMap((gap) => {
    const specs = TOPIC_SPECS[gap.gap_id];
    check(specs?.length === 3, `Gap ${gap.gap_id} must have 3 topic specs`);
    const built = specs.map((spec, index) => {
      spec.evidence_ids.forEach((id) => {
        check(gap.evidence_ids.includes(id), `Topic ${spec.title} references evidence outside ${gap.gap_id}: ${id}`);
      });
      return buildTopic(gap, spec, index);
    });
    return built.sort(byRankScoreDesc).map((topic, index) => ({
      ...topic,
      topic_id: `topic_${gap.gap_id}_${index + 1}`,
    }));
  });
  check(topics.length === 15, "Demo must contain exactly 15 topics");
  sortedGaps.forEach((gap) => {
    const group = topics.filter((topic) => topic.gap_id === gap.gap_id);
    check(
      group.every((topic, index) => index === 0 || group[index - 1].rank_score >= topic.rank_score),
      `Topics for ${gap.gap_id} must be sorted by rank_score descending`,
    );
  });

  const ids = new Set(parsedEvidence.map((evidence) => evidence.evidence_id));
  sortedGaps.forEach((gap) => {
    check(gap.evidence_ids.every((id) => ids.has(id)), `Gap ${gap.gap_id} has invalid evidence IDs`);
  });
  topics.forEach((topic) => {
    check(topic.evidence_ids.every((id) => ids.has(id)), `Topic ${topic.topic_id} has invalid evidence IDs`);
    check(
      topic.title && topic.research_question && topic.gap_link && topic.method &&
        topic.data_plan && topic.feasibility && topic.risks.length,
      `Topic ${topic.topic_id} is missing a required field`,
    );
    check(
      Object.values(topic.feasibility).every((color) =>
        ["green", "yellow", "red"].includes(color),
      ),
      `Topic ${topic.topic_id} has invalid feasibility color`,
    );
  });

  const finishedAt = new Date().toISOString();
  const run: AnalysisRun = {
    schema_version: SCHEMA_VERSION,
    run_id: "demo10_20261203_v04",
    profile_id: PROFILE.profile_id,
    mode: "demo10",
    label: "演示 10 篇缓存（20 条源 PDF 证据已校验）+ 1 个文本不可提取样例",
    is_demo: true,
    cache_only: true,
    parse_live: false,
    status: "completed",
    created_at: finishedAt,
    finished_at: finishedAt,
    profile: PROFILE,
    files,
    papers,
    evidence: parsedEvidence,
    gaps: sortedGaps,
    topics,
    errors,
    model: "demo-cache",
    prompt_version: PROMPT_VERSION,
    token_usage: { input: 0, output: 0, total: 0 },
    cost_estimate: 0,
    cache_key: "demo10:v0.4.0:corpus-20-source-verified",
    stats: {
      total_files: files.length,
      parsed_files: papers.filter((paper) => paper.parse_status !== "failed").length,
      failed_files: papers.filter((paper) => paper.parse_status === "failed").length,
      listed_files: 0,
      evidence_count: parsedEvidence.length,
      gap_count: gaps.length,
      topic_count: topics.length,
      duration_ms: 3000,
    },
  };

  await writeFile(
    path.join(DATA_DIR, "demo-10.json"),
    `${JSON.stringify(run, null, 2)}\n`,
    "utf8",
  );

  const demo58Path = path.join(DATA_DIR, "demo-58.json");
  const demo58 = JSON.parse(await readFile(demo58Path, "utf8"));
  check(demo58.file_names?.length === 58, "demo-58.json must preserve 58 file names");
  const updated58 = {
    ...demo58,
    schema_version: SCHEMA_VERSION,
    label: "58 文件清单 / 缓存结果",
    source_run: run.run_id,
    cache_note:
      "58 个真实课程文件名仅用于验证上传与列表；MVP 不解析 58 篇正文，缺口与选题来自 10 篇源 PDF 校验缓存，证据均已通过精确匹配。",
  };
  await writeFile(demo58Path, `${JSON.stringify(updated58, null, 2)}\n`, "utf8");

  console.log(
    JSON.stringify(
      {
        run_id: run.run_id,
        label: run.label,
        papers: papers.length,
        parsed: run.stats.parsed_files,
        failed: run.stats.failed_files,
        pages: papers.map((paper) => `${paper.paper_id}:${paper.page_count}`),
        evidence: parsedEvidence.length,
        evidence_pages: parsedEvidence.map(
          (evidence) => `${evidence.evidence_id}:P${evidence.locator.pdf_page}`,
        ),
        gaps: sortedGaps.length,
        gap_scores: sortedGaps.map((gap) => `${gap.gap_id}:${gap.rank_score}`),
        gap_types: sortedGaps.map((gap) => gap.type),
        low_confidence: sortedGaps.filter((gap) => gap.confidence === "low").map((gap) => gap.gap_id),
        topic_scores: sortedGaps.flatMap((gap) =>
          topics.filter((topic) => topic.gap_id === gap.gap_id).map((topic) => topic.rank_score),
        ),
        topics: topics.length,
      },
      null,
      2,
    ),
  );
}

await main();
