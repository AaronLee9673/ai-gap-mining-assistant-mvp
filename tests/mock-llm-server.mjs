// Test-only mock OpenAI-compatible endpoint. No external network calls.
// It classifies the pipeline stage from the system prompt and returns JSON.
import http from "node:http";
import fs from "node:fs";

const PORT = Number(process.env.MOCK_PORT || 34881);
const LOG = process.env.MOCK_LOG || "/tmp/mock-llm-requests.jsonl";

// Quotes must be exact text from 参考文件/AI就业文献PDF/W07_...pdf as parsed by lib/pdf.ts.
const VALID_QUOTE_1 =
  "Artificial Intelligence is set to influence every aspect of our lives, not least the way production is organized.";
const VALID_QUOTE_2 =
  "The future of work will be much brighter if we can mobilize more of the technologies that increase labor demand and ensure vigorous productivity growth.";
const VALID_QUOTE_3 =
  "Most AI researchers and economists studying its consequences view it as a way of automating yet more tasks.";
const FABRICATED_QUOTE =
  "This quotation is fabricated by the mock server and cannot be found in the parsed PDF text.";

const EXTRACTION = {
  title: "The Wrong Kind of AI? Artificial Intelligence and the Future of Labor Demand",
  authors: ["Daron Acemoglu", "Pascual Restrepo"],
  year: 2019,
  language: "en",
  research_question: "人工智能技术方向如何影响劳动需求与劳动份额？",
  method: "理论模型与文献论证，区分自动化技术与新任务创造技术。",
  data: "二手文献与宏观劳动经济数据。",
  findings: "偏向自动化的 AI 可能压低劳动需求；创造新任务的 AI 更可能改善劳动需求。",
  limitations: "以概念论证为主，缺少对具体 AI 技术的因果识别。",
  future_work: "需要更多证据区分不同 AI 技术方向对劳动需求的影响。",
  evidence: [
    {
      quote: VALID_QUOTE_1,
      claim: "AI 将全面影响生产组织方式。",
      section: "摘要",
      field: "research_question",
      pdf_page: 2,
      support: "direct",
    },
    {
      quote: VALID_QUOTE_2,
      claim: "创造新任务的技术可改善劳动需求前景。",
      section: "结论",
      field: "future_work",
      pdf_page: 7,
      support: "direct",
    },
    {
      quote: FABRICATED_QUOTE,
      claim: "这条引用是编造的，应被丢弃。",
      section: "讨论",
      field: "findings",
      pdf_page: 7,
      support: "direct",
    },
    {
      quote: VALID_QUOTE_3,
      claim: "多数研究者仍把 AI 视为自动化更多任务的工具。",
      section: "讨论",
      field: "method",
      pdf_page: 12,
      support: "indirect",
    },
  ],
};

const GAPS = {
  gaps: [
    {
      type: "evidence",
      statement: "不同 AI 技术方向对劳动需求的长期证据仍然不足，尤其缺少可复核的因果证据。",
      short: "AI 方向证据不足",
      rationale: "原文指出技术方向差异重要，但证据仍以概念论证为主。",
      evidence_ids: ["ev_1_1"],
      confidence: "medium",
      rank_reason: "有摘要直接证据，但只有 1 篇文献。",
    },
    {
      type: "knowledge",
      statement: "自动化技术与新任务创造技术之间的作用机制尚未被完整解释。",
      short: "任务创造机制未明",
      rationale: "原文强调新任务创造，但未给出统一机制模型。",
      evidence_ids: ["ev_1_2"],
      confidence: "medium",
      rank_reason: "结论段直接支持，样本单一。",
    },
    {
      type: "method",
      statement: "现有研究缺少对具体 AI 技术的因果识别设计，难以区分技术方向效应。",
      short: "因果识别不足",
      rationale: "原文以理论论证为主，方法上难以排除替代解释。",
      evidence_ids: ["ev_1_3"],
      confidence: "low",
      rank_reason: "间接证据，需人工核对。",
    },
    {
      type: "context",
      statement: "AI 对劳动需求的影响在不同国家和行业情境下仍缺少比较证据。",
      short: "情境比较缺失",
      rationale: "原文主要讨论总体劳动需求，未系统比较不同情境。",
      evidence_ids: ["ev_1_1", "ev_1_2"],
      confidence: "high",
      rank_reason: "两条直接证据，但来自同一篇文献。",
    },
    {
      type: "future",
      statement: "作者明确提出需要区分不同 AI 技术方向并补充劳动需求证据。",
      short: "作者未来工作",
      rationale: "结论段明确呼吁更多证据。",
      evidence_ids: ["ev_1_2"],
      confidence: "medium",
      rank_reason: "作者未来工作有原文直接支持。",
    },
    {
      type: "evidence",
      statement: "这条缺口只引用了不存在证据 ID，应被服务端丢弃。",
      short: "伪造证据缺口",
      rationale: "测试用：evidence_ids 指向不存在的证据。",
      evidence_ids: ["ev_999"],
      confidence: "medium",
      rank_reason: "应被丢弃。",
    },
    {
      type: "knowledge",
      statement: "这条缺口没有任何证据 ID，应被服务端丢弃。",
      short: "空证据缺口",
      rationale: "测试用：无证据不输出。",
      evidence_ids: [],
      confidence: "low",
      rank_reason: "应被丢弃。",
    },
  ],
};

function buildTopics(userContent) {
  const ids = [...userContent.matchAll(/"evidence_id"\s*:\s*"([^"]+)"/g)].map((match) => match[1]);
  const usable = ids[0] || "ev_unknown";
  const topics = [
      {
        title: "AI 技术方向与制造业劳动需求：基于任务面板的因果研究",
        research_question: "偏向自动化的 AI 与创造新任务的 AI 如何分别影响制造业劳动需求？",
        gap_link: `对应当前缺口，引用 ${usable} 与一个不存在的 ev_999（应被过滤）。`,
        method: "构建任务层面面板数据，使用行业-年份固定效应与事件研究识别技术方向冲击。",
        data_plan: "优先使用公开行业面板；若企业数据不可得，改用地区机器人渗透率与招聘数据。",
        feasibility: { data: "green", skills: "green", time: "green", advisor: "green" },
        risks: ["公开数据口径不一致：做多来源交叉校验", "因果识别不足：增加安慰剂检验"],
        evidence_ids: [usable, "ev_999"],
        profile_constraints: ["方向：建设管理", "兴趣：BIM 互操作、数字孪生"],
      },
      {
        title: "新任务创造型 AI 对企业劳动需求的影响：案例比较研究",
        research_question: "创造新任务的 AI 应用在什么条件下提升企业劳动需求？",
        gap_link: `对应当前缺口，引用 ${usable}。`,
        method: "多案例比较，结合访谈与文档编码，识别任务创造机制。",
        data_plan: "选择 3 家企业访谈；若访谈不可行，改用公开案例与招聘文本。",
        feasibility: { data: "yellow", skills: "green", time: "green", advisor: "green" },
        risks: ["案例外部效度有限：明确分析边界", "访谈准入不确定：准备替代样本"],
        evidence_ids: [usable],
        profile_constraints: ["方向：建设管理", "可用数据：项目文档、自采访谈"],
      },
      {
        title: "AI 自动化暴露与劳动需求：跨国比较的证据缺口研究",
        research_question: "不同国家情境下 AI 自动化暴露对劳动需求的影响是否存在异质性？",
        gap_link: `对应当前缺口，引用 ${usable}。`,
        method: "跨国面板回归，使用自动化暴露指数与劳动需求指标，控制国家固定效应。",
        data_plan: "使用公开跨国数据库；若缺失，改用可获得国家的子样本并说明局限。",
        feasibility: { data: "red", skills: "green", time: "green", advisor: "green" },
        risks: ["指标可比性不足：做稳健性检验", "时间不足：缩小国家范围"],
        evidence_ids: [usable],
        profile_constraints: ["方向：建设管理", "约束：一学期"],
      },
  ];
  // Deliberately unsorted: topics route must sort by rank_score desc.
  return { topics: [topics[2], topics[1], topics[0]] };
}

const counts = { extract: 0, gaps: 0, topics: 0, unknown: 0 };
const flags = {
  gapInvalidFirst: false,
  topicsInvalidFirst: false,
  extractInvalidFirst: false,
  extractHttp500: false,
  gapsEmpty: false,
};

function logLine(entry) {
  fs.appendFileSync(LOG, `${JSON.stringify(entry)}\n`);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(body);
}

function openAiResponse(res, content, tag) {
  sendJson(res, 200, {
    id: `mock-${tag}-${Date.now()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: "mock-model",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: JSON.stringify(content) },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/__stats") {
    return sendJson(res, 200, { counts, flags });
  }
  if (req.method === "POST" && url.pathname === "/__mode") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        Object.assign(flags, JSON.parse(body || "{}"));
      } catch {
        return sendJson(res, 400, { error: "invalid json" });
      }
      return sendJson(res, 200, { flags });
    });
    return;
  }
  if (req.method === "POST" && url.pathname === "/__reset") {
    counts.extract = 0;
    counts.gaps = 0;
    counts.topics = 0;
    counts.unknown = 0;
    return sendJson(res, 200, { counts });
  }
  if (req.method !== "POST" || !/\/chat\/completions$/.test(url.pathname)) {
    return sendJson(res, 404, { error: "not found" });
  }
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    let body;
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      return sendJson(res, 400, { error: "invalid json" });
    }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const system = messages.find((m) => m.role === "system")?.content ?? "";
    const user = messages.find((m) => m.role === "user")?.content ?? "";
    let scope = "unknown";
    if (system.includes("学术文献证据抽取助手")) scope = "extract";
    else if (system.includes("研究缺口分析助手")) scope = "gaps";
    else if (system.includes("研究生开题选题助手")) scope = "topics";
    counts[scope] += 1;
    logLine({
      at: new Date().toISOString(),
      scope,
      count: counts[scope],
      model: body.model,
      has_auth: Boolean(req.headers.authorization),
      user_head: user.slice(0, 120),
    });

    if (scope === "extract") {
      if (flags.extractHttp500) {
        return sendJson(res, 500, { error: { message: "mock upstream failure" } });
      }
      if (flags.extractInvalidFirst && counts.extract === 1) {
        return openAiResponse(res, { error: "invalid first response" }, "extract-invalid");
      }
      return openAiResponse(res, EXTRACTION, "extract");
    }
    if (scope === "gaps") {
      if (flags.gapsEmpty) {
        return openAiResponse(res, { gaps: [] }, "gaps-empty");
      }
      if (flags.gapInvalidFirst && counts.gaps === 1) {
        return openAiResponse(res, { gaps: "not-an-array" }, "gaps-invalid");
      }
      return openAiResponse(res, GAPS, "gaps");
    }
    if (scope === "topics") {
      const topics = buildTopics(user);
      if (flags.topicsInvalidFirst && counts.topics === 1) {
        return openAiResponse(res, { topics: topics.topics.slice(0, 2) }, "topics-invalid");
      }
      return openAiResponse(res, topics, "topics");
    }
    return sendJson(res, 400, { error: `unclassified request: ${system.slice(0, 80)}` });
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`MOCK_LISTENING http://127.0.0.1:${PORT}`);
});
