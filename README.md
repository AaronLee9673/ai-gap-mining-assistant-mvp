# AI 缺口挖掘助手 · MVP

> 线上部署（Vercel Hobby，实际运行）：https://ai-gap-mining-assistant-mvp.vercel.app
> 部分网络环境需代理访问；若打不开，见下方「快速开始」本地运行。

> 版本：v0.7 ｜ 技术栈：Next.js 15 App Router + TypeScript ｜ 本地运行，无账号
>
> 从文献 PDF 中抽取可回查证据 → 识别研究缺口 → 为每个缺口生成 3 个证据支撑、结合研究画像的选题 → 接受/驳回 → 导出 Markdown。

## 1. 快速开始

要求：Node.js ≥ 20.16（本机验证为 Node 24），npm。

```bash
cd 06-MVP
npm install
npm run dev
```

打开 <http://localhost:3000>。

生产构建：

```bash
npm run build
npm run start -- --port 3000
```

首次运行没有 API Key 也可使用演示模式，并可用 11–100 文件的上传清单/缓存；1–10 篇真实解析需要下面任一 Key。

## 2. 环境变量

| 变量 | 作用 | 默认 |
|---|---|---|
| `DEEPSEEK_API_KEY` | DeepSeek/OpenAI-compatible API Key | 无 |
| `ANTHROPIC_AUTH_TOKEN` | 未设置 `DEEPSEEK_API_KEY` 时的备选 Key | 无 |
| `DEEPSEEK_BASE_URL` | OpenAI-compatible base URL | `https://api.deepseek.com` |
| `ANTHROPIC_BASE_URL` | 未设置 `DEEPSEEK_BASE_URL` 时的备选 base URL | — |
| `DEEPSEEK_MODEL` | 模型名 | `deepseek-flash` |
| `DEEPSEEK_TIMEOUT_MS` | 单次 LLM 请求超时 | `90000` |
| `DEEPSEEK_INPUT_PRICE_PER_M` | 输入每百万 token 价格（人民币；预算核算与成本估算） | 不设置 |
| `DEEPSEEK_OUTPUT_PRICE_PER_M` | 输出每百万 token 价格（人民币；预算核算与成本估算） | 不设置 |
| `DEEPSEEK_MAX_COST_CNY_PER_RUN` | 单次运行成本上限（元） | `10` |
| `DEEPSEEK_MAX_COST_CNY_PER_DAY` | 每日成本上限（元，进程内累计） | `30` |
| `DEEPSEEK_MAX_TOKENS_PER_RUN` | 未配置价格时的保守单次 token 上限 | `120000` |
| `DEEPSEEK_MAX_TOKENS_PER_DAY` | 未配置价格时的保守每日 token 上限 | `360000` |

说明：

- base URL 会去掉末尾 `/anthropic`，然后请求 `<base>/chat/completions`；如果 base 已是 `/chat/completions` 则直接使用。
- `DEEPSEEK_INPUT_PRICE_PER_M` 与 `DEEPSEEK_OUTPUT_PRICE_PER_M` 同时设置时，运行 JSON 的 `cost_estimate` 和预算核算才有数值；否则成本无法计算，`cost_estimate` 为 `null`，系统改用 `DEEPSEEK_MAX_TOKENS_PER_RUN` / `DEEPSEEK_MAX_TOKENS_PER_DAY` 的保守 token 上限。
- 预算上限默认单次 ¥10、每日 ¥30；每次 LLM 调用前后都会检查。日累计只保存在当前 Node 进程内存中，进程重启会清零，跨进程/多实例不共享；请以供应商账单为准。
- 达到预算时接口返回可读的 `budget_exceeded` 错误（HTTP 429），不会把超预算结果写入运行结果。
- Key 只在服务端读取，不会进入浏览器、接口响应或日志。不要提交 `.env*` 文件。
- 示例（本机临时设置）：

```bash
export DEEPSEEK_API_KEY="你的 Key"
export DEEPSEEK_MODEL="deepseek-flash"
npm run dev
```

### 如何用真实 Key 运行

1. 在 `06-MVP/` 下创建 `.env.local`（`.gitignore` 的 `.env.*` 已忽略，`git status` 不应出现该文件）：

```bash
ANTHROPIC_AUTH_TOKEN=你的 DeepSeek Key
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
DEEPSEEK_MAX_COST_CNY_PER_RUN=0.5
DEEPSEEK_MAX_COST_CNY_PER_DAY=2
# 成本护栏需要单价；以下为保守示例，请按供应商实际价格调整
DEEPSEEK_INPUT_PRICE_PER_M=2
DEEPSEEK_OUTPUT_PRICE_PER_M=3
```

2. 运行 `npm run dev`，打开 <http://localhost:3000>。
3. 上传 1–10 篇文本型 PDF 并开始分析；真实路径的响应为 `mode=real`、`parse_live=true`、`cache_only=false`，会调用 DeepSeek。11–100 篇仍只走上传清单/缓存，不解析正文。
4. Key 只在服务端读取；不要把 `.env.local` 提交到仓库，也不要把 Key 写进前端、日志或截图。
5. 未同时设置 `DEEPSEEK_INPUT_PRICE_PER_M` 与 `DEEPSEEK_OUTPUT_PRICE_PER_M` 时成本无法计算，预算护栏改用 `DEEPSEEK_MAX_TOKENS_PER_RUN` / `DEEPSEEK_MAX_TOKENS_PER_DAY` 的 token 上限。

2026-12-03 已用 2 篇最小体积 PDF 实测：模型 `deepseek-flash`，`parse_live=true`，14 条证据、5 个缺口、15 个选题，估算成本 ¥0.164028；证据与耗时见 `tests/real-run-2026-12-03.json`，验收记录见 `验收报告.md` 第五节。

没有 Key 时：

- `/api/demo?size=10|58` 正常可用，不调用 LLM。
- `/api/analyze` 的 11–100 文件上传仍可用：只返回上传清单 + 演示缓存，不解析正文、不调用 LLM；1–10 篇真实分析与 `/api/topics` 返回明确错误（HTTP 503），不会伪造分析结果。

## 3. 演示模式（无需 API Key）

页面路径：研究画像 → 上传与分析 → 结果工作台。填完画像后进入上传页：

### 演示 10 篇

点击「使用演示 10 篇（含 1 无文本）」：

- 数据由 `data/demo-10.json` 提供；
- 10 篇源 PDF 缓存 + 1 个文本不可提取的课程语料样例；
- 20 条唯一、可回查的源 PDF 证据；每条均有 exact-match quote、真实页码/段落/字符偏移与 direct claim；
- 5 条缺口、覆盖 5 类（证据、知识、方法、情境/对象、作者未来工作）；
- 每个缺口 3 个选题，共 15 个；
- 证据由源 PDF 解析文本精确匹配，含真实页码/段落/字符偏移、置信度、排序三因子与理由；
- AC-F8 的 quote→claim 支持度盲评由 Test/Accept 独立执行；本 MVP 只保证引用可回查，不能替代人工语义评分；
- 不调用 LLM；运行时不再解析演示文件，缓存由 `scripts/regenerate-demo.mts` 从源 PDF 离线生成并校验。

直接请求缓存：

```bash
curl 'http://localhost:3000/api/demo?size=10'
```

### 演示 58 篇（仅清单 / 缓存）

点击「载入 58 篇课程语料清单」：

- `data/demo-58.json` 提供 58 个真实课程文件名；
- UI 显示 58 行文件清单；
- 结果明确标注「58 文件清单 / 缓存结果」；
- **不会解析 58 篇正文**；缺口/选题来自 10 篇源 PDF 校验缓存；
- 不调用 LLM。

```bash
curl 'http://localhost:3000/api/demo?size=58'
```

参数只接受 `10` 或 `58`；省略时默认 10。

### 上传 11–58 篇（上传清单 / 缓存）

在正常上传页选择 11–58 个 PDF 并开始分析时：

- `/api/analyze` 不解析这些 PDF，也不调用 LLM；
- 返回的 `mode` 为 `demo58`，`cache_only:true`，`parse_live:false`；
- `files` 列出本次上传的文件名，`label` 为「58 篇上传清单 / 缓存结果」；
- 结果页明确标注上传正文未被解析；
- 单次硬上限为 100 个文件，超过 100 返回 413。

59–100 个文件同样不会解析，只返回清单/缓存；验收关注范围为 11–58。

演示缓存可离线重建（只做 PDF 解析与证据精确匹配，不调用 LLM）：

```bash
npm run demo:regen
```

## 4. 真实上传分析

在「上传文献」页选择 PDF 后点击「开始分析」：

- 1–10 篇：真实解析 + LLM 分析；需要 API Key；
- 11–58 篇：上传清单 + 演示缓存；不解析正文、不调用 LLM、不需要 Key；
- 59–100 篇：同样只返回清单/缓存，不解析；
- 超过 100 个文件：HTTP 413。

通用限制：

- 单文件 ≤ 50 MB，单次合计 ≤ 250 MB；
- 只接受 `.pdf` 扩展名；1–10 篇真实分析中，扫描版/加密/无文本 PDF 会逐文件失败；
- 不上传或解析 CAJ、Word、图片型 PDF；无 OCR。

流水线：

1. `pdfjs-dist` legacy build 在服务端逐页解析文本；
2. 每篇调用一次 LLM 抽取：研究问题、方法、数据、发现、局限、未来工作 + 证据 quote/page；
3. 证据校验：空白/连字符/CJK/ligature 归一化后，quote 必须在解析页文本中精确匹配；记录 `pdf_page/paragraph/char_start/char_end`，未匹配证据丢弃；
4. 一次缺口生成调用：5 类缺口、evidence IDs、置信度；缺口无有效证据则丢弃；服务端重新计算排序三因子；
5. `/api/topics` 按需为一个缺口生成恰好 3 个选题，每个含 7 个字段与四维可行性；
6. 前端接受/驳回，Markdown 只导出接受项。

接口：

```bash
curl -X POST 'http://localhost:3000/api/analyze' \
  -F 'profile={"direction":"建设管理","interests":["BIM 互操作"],"data_available":["项目文档"],"methods":["案例研究"],"advisor_requirements":"偏实证","constraints":"一学期"}' \
  -F 'files=@/path/to/paper.pdf;type=application/pdf'
```

`/api/topics` 接收：

```json
{
  "gap": { "缺口对象，含 gap_id 与 evidence_ids": "..." },
  "profile": { "研究画像": "..." },
  "evidence": [{ "该缺口已通过精确匹配的证据对象": "..." }]
}
```

返回恰好 3 个 `Topic` 的 JSON 数组。LLM 输出未通过结构校验时会自动重试 1 次；仍失败则返回可读错误，不写入脏结果。

### 隐私与临时存储

- PDF 只在分析请求的内存中处理，不写入磁盘，也不落库。
- 真实分析会把必要的文献文本片段发送到第三方 LLM API；是否用于训练以供应商条款为准。
- 页面「重新开始」会清空当前画像、文件清单、分析和接受/驳回状态。
- 刷新或关闭页面会丢失当前会话；分析中或已有结果时浏览器会弹出离开确认，页面也会显示提醒。
- 真实 LLM 调用受单次/每日预算上限与（未配置价格时的）token 上限约束；日累计仅保存在进程内。
- 请勿上传涉密、未授权或未发表敏感文献。

## 5. 结果页功能

- 工作流条：① 审阅缺口 → ② 生成/接受选题 → ③ 导出。
- Tab：缺口看板、选题建议、论文与证据、导出。
- 缺口按类型/置信度筛选；低置信度为中性灰标签并提示「请核对原文」。
- 每条缺口显示类型、置信度、证据数量、排序三因子与一句理由。
- 证据抽屉：原文 quote、文献、PDF 页/段落/字符偏移、支持度、精确匹配状态。
- 论文卡片：问题、方法、数据、发现、局限、未来工作；解析失败红色卡片。
- 每个缺口 3 个选题：题目、研究问题、缺口/证据对应、方法与设计、数据计划、可行性（数据/技能/时间/导师四色）、风险与应对。
- 缺口按分数降序，每个缺口的选题也按分数降序；UI 另有防御性排序。
- 接受/驳回缺口与选题；导出 Markdown 只包含接受项，并列出被驳回项；证据附录可离线核对。
- 分析中或已有结果时离开/刷新会触发浏览器确认；结果页有会话丢失提醒。
- 适配 1366×768；短视口下画像页有固定底部操作条；支持键盘 focus-visible 与 reduced-motion。

## 6. 目录结构

```text
06-MVP/
├── app/
│   ├── page.tsx                 # 三屏状态编排：画像/文献/结果
│   ├── layout.tsx
│   ├── globals.css              # 原型设计系统端口 + 抽屉/状态样式
│   └── api/
│       ├── demo/route.ts        # 10/58 演示缓存
│       ├── analyze/route.ts     # PDF→证据→缺口
│       └── topics/route.ts      # 单缺口→3 选题
├── components/
│   ├── SetupScreen.tsx
│   ├── LiteratureScreen.tsx
│   ├── ResultsScreen.tsx
│   ├── EvidenceDrawer.tsx
│   └── ui.tsx                   # badge/可行性等共用小件
├── lib/
│   ├── pdf.ts                   # pdfjs-dist 解析、文本质量、标题候选清洗
│   ├── llm.ts                   # DeepSeek 调用、JSON 重试、防密钥泄漏
│   ├── evidence.ts              # 归一化、精确匹配、locator
│   ├── prompts.ts               # 抽取/缺口/选题提示词 + 注入防护
│   ├── schema.ts                # 数据契约、校验、排序
│   ├── demo.ts                  # 10/58/上传清单缓存加载
│   ├── budget.ts                # 单次/每日成本与 token 预算
│   └── markdown.ts              # 接受项 Markdown 导出
├── scripts/
│   └── regenerate-demo.mts      # 从源 PDF 重建演示缓存（无 LLM）
├── data/
│   ├── demo-10.json
│   └── demo-58.json
├── package.json
├── tsconfig.json
├── next.config.ts
└── README.md
```

## 7. 已知限制

- 真实解析 1–10 篇；11–58 篇可上传但只返回上传清单 + 演示缓存，**不解析正文**；59–100 同样仅清单/缓存；单次最多 100 个文件。
- 演示 10 篇是离线生成的预置缓存（运行时不再解析、不调用 LLM）；元数据与证据来自课堂语料源 PDF，并已通过精确匹配校验；演示 58 篇只有文件名清单和 10 篇缓存结果。
- 上传 58 篇时前端仍需把文件发送到 `/api/analyze`，但服务端不读取正文、不解析、不调用 LLM。
- 无 OCR、无 CAJ/Word/图片 PDF、无加密 PDF 支持；双栏/表格/扫描 PDF 可能只抽取部分文本。
- 长论文只发送部分页面文本，证据可能不完整；提示词注入残余风险仍需人工复核。
- 证据只做字符串精确匹配，不自动证明 quote 与 claim 的语义支持度；低置信度与支持度弱的条目必须人工核对。
- 不自动检索外部文献，不验证数据真实可得，不替代导师/伦理审查，不生成完整综述或论文。
- 会话不持久化；刷新/关闭会丢失结果（有 beforeunload 提醒但没有恢复机制）。
- 无账号、多用户、权限、生产级安全加固或部署；仅课程本地演示。
- 未配置价格时无法计算成本，只能按保守 token 上限停止；配置价格后按单次/每日成本上限停止，但日累计仅为进程内内存，重启后清零。
- 真实 API 费用、延迟、限流与供应商账单仍取决于供应商；预算控制是保护措施，不是账单保证。

## 8. 验证命令（本地）

```bash
cd 06-MVP
npm install
npm run typecheck
npm run build
npm run start -- --port 3100

curl 'http://127.0.0.1:3100/api/demo?size=10'
curl 'http://127.0.0.1:3100/api/demo?size=58'
curl -o /tmp/mvp-page.html -w '%{http_code}\n' 'http://127.0.0.1:3100/'
```

检查 10 篇缓存结构（需 jq）：

```bash
curl -s 'http://127.0.0.1:3100/api/demo?size=10' | jq '{papers: (.papers|length), failed: ([.papers[]|select(.parse_status=="failed")]|length), gaps: (.gaps|length), types: ([.gaps[].type]|unique), topics: (.topics|length)}'
```

预期：`papers=11`（10 篇 + 1 失败）、`failed=1`、`gaps=5`、`types=5`、`topics=15`。

真实分析会调用第三方 API 并产生费用；未配置 Key 或没有必要时请使用演示模式。

## 9. GitHub 公网临时预览（Codespaces，可选）

本仓库可以只作为公网代码/README/测试报告链接，也可以临时跑一个公网 Demo：

1. 在 GitHub 仓库页面点击 **Code → Codespaces → Create codespace on main**。
2. 在 Codespace 终端运行：

```bash
npm install
npm run dev -- --hostname 0.0.0.0
```

3. 打开 **Ports** 面板，把 3000 端口设为 **Public**，复制转发 URL（临时公网地址）。
4. 演示模式不需要 API Key；真实上传需在 GitHub Codespaces Secrets 中配置 `DEEPSEEK_API_KEY`，不要在仓库里提交 Key。
5. Codespaces 有免费额度/计费，停止 Codespace 后临时 URL 失效。

> 说明：这是 GitHub 提供的临时预览方式，不是生产部署；真实 LLM 分析会产生第三方 API 费用。
