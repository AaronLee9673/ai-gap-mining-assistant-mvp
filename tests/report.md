# 测试报告

> 由 Test 角色独立填写；Dev 不得修改本文件。仅在代码开发阶段使用。
>
> 说明：Test 子 Agent 在本环境写 `.md` 被工具拒绝，本报告由主会话按 Test 的 v0.4 完整输出转录；Test 更新了 `06-MVP/tests/` 下测试脚本，未修改实现代码。

- 对应版本：06-MVP v0.4（package version 0.4.0）
- 测试时间：2026-12-03
- 执行人：Test（独立 Agent）
- 环境：macOS Darwin 27.2.0；Node.js v24.21.0；npm 11.19.0；Next.js 15.5.29；Chrome 158.0.8127.91；1366×768
- 密钥策略：真实 provider key 全程未使用。无 Key 测试显式 unset `DEEPSEEK_API_KEY`、`ANTHROPIC_AUTH_TOKEN`、`DEEPSEEK_BASE_URL`、`ANTHROPIC_BASE_URL`；真实管线/预算测试只连接本机 mock（`http://127.0.0.1:34881`，测试用非真实 Key，未写入报告/前端/响应/日志）。
- 测试资产：`06-MVP/tests/` 下 `demo-check.mjs`、`demo-evidence-check.mts`、`evidence-unit.mts`、`real-pipeline-check.mts`、`upload58-check.mjs`、`budget-unit.mts`、`budget-http-check.mjs`、`mock-llm-server.mjs`、`ui-smoke.mjs`、`ui-error-states.mjs`、`ui-cancel-check.mjs`、`inspect-pdf.mts`。

## 摘要

- 自动化断言：**507 PASS / 0 FAIL / 2 INFO**。
- AC 映射：**15 clean PASS + 4 PASS*（AC-F2、AC-F6、AC-F12、AC-N6）+ 1 Chrome-only PASS（AC-N5）；0 FAIL；2 NOT TESTED（AC-N1、AC-N3）**。
- AC-F8 支持度限制已解决：
  - 20/20 demo evidence 精确匹配源 PDF；20/20 page、paragraph、char offsets、`page_verified=true`、`validator_result=exact_match` 与重算结果一致；20 条 quote 唯一、每缺口 4 条；58 缓存 allExact。
  - **盲评 20/20 quote→claim 为 direct（100%），0 partial，0 not support**；满足 direct ≥18/20、not-support=0、20 样本要求。评分时未读取数据 `support` 字段。
- **Test 侧无硬失败，可提交 Accept 复审**；残余 waiver 需在验收结论中记录：AC-F2 250MB/标签、AC-F6 Edge/排序边界、AC-F12 完整 19 项矩阵、AC-N6 真实账单、AC-N5 Edge、AC-N1/AC-N3、真实 LLM。

## 1. 安装、类型检查与构建

| 用例 | 命令 | 实际输出摘要 | 结果 |
|---|---|---|---|
| 依赖安装 | `cd 06-MVP && npm install --no-audit --no-fund` | `up to date in 218ms`，退出码 0 | PASS |
| TypeScript | `npm run typecheck` | `tsc --noEmit`，无输出，退出码 0 | PASS |
| 生产构建 | `npm run build` | Next.js 15.5.29 编译成功；6 个静态页；`/` 20.8 kB；退出码 0 | PASS |
| 版本一致性 | package/README/layout/page | package 0.4.0；README v0.4；页面标题/页脚 `MVP v0.4` | PASS |

## 2. 演示数据与 20 条证据真实性

### 2.1 演示 10/58 结构与排序

`node tests/demo-check.mjs http://127.0.0.1:3123` → **46 PASS / 0 FAIL**。

- demo10：papers=11（10 + 1 失败）、failed=1、gaps=5、5 类、topics=15、**evidence=20**；每缺口 3 选题；gap 分数 `[10,8,8,8,6]`，gap_4 低置信度最后；每缺口 topics 降序；`cache_only=true`、`parse_live=false`、label=“演示 10 篇缓存（20 条源 PDF 证据已校验）+ 1 个文本不可提取样例”。
- demo58：files=58 全 `listed`、papers=10、gaps=5、topics=15、**evidence=20**；cache 标志正确；label “58 文件清单 / 缓存结果”。
- 连续 3 次 demo10 均 200/11/5/15。

### 2.2 20 条 demo 证据逐条核验

`node --experimental-strip-types tests/demo-evidence-check.mts` → **213 PASS / 0 FAIL**。

- 20 条 evidence；每 gap 恰好 4 条；20 条 quote 唯一。
- 20/20 quote 在源 PDF 中精确匹配。
- 20/20 declared page 与重算页一致。
- 20/20 declared paragraph 与重算 paragraph 一致。
- 20/20 declared char_start/char_end 与重算 locator **完全相等**；偏移切片归一化后与 quote 一致。
- 20/20 `validator_result=exact_match`、`page_verified=true`。
- 10/10 已解析论文 page_count、标题与源 PDF 一致；P11/N20 确无文本，failure_reason 与解析器一致，未被引用。
- demo58 复用同一批 20 条证据，20/20 `exact_match`/`page_verified=true`。

### 2.3 Demo 58 证据一致性

`curl http://127.0.0.1:3124/api/demo?size=58`：evidence=20、papers=10、gaps=5、topics=15；20/20 `exact_match` 且 `page_verified=true`；files=58 全 `listed`。

## 3. 20 条 quote→claim 盲评（AC-F8 支持度）

盲评方法：只读取 evidence_id、paper、page、section、quote、claim；**未读取 `support` 字段**；判断“quote 是否直接支持 claim”。

| # | Evidence | Quote（节选） | Claim（节选） | 评级 |
|---|---|---|---|---|
| 1 | ev_001 | “由于生成式 AI 技术仍处于商业应用的早期阶段…研究大多是前瞻性、预测性研究。” | “该文指出，当前…研究大多是前瞻性、预测性研究。” | direct |
| 2 | ev_002 | “Our results leave open important questions and have evident shortcomings.” | “作者明确写道，其研究结果仍留下重要问题并且存在明显局限。” | direct |
| 3 | ev_003 | “现有研究在探讨超时工作的成因时往往忽略了技术进步的影响…” | “该文指出，现有超时工作研究往往忽略技术进步的影响…” | direct |
| 4 | ev_004 | “已有文献通常关注机器人应用对同一时期就业的影响，尚未探究就业的动态效应” | “该文指出，已有文献通常关注同一时期的就业影响，尚未探究动态效应。” | direct |
| 5 | ev_005 | “异质性分析显示，农村户籍、非正规就业以及托育服务供给匮乏地区的女性受到的观念冲击更大。” | “该文发现…农村户籍、非正规就业…女性受到的观念冲击更大。” | direct |
| 6 | ev_006 | “机器人应用对东中部地区、低人力资本水平地区和高机器人密度地区就业的促进作用更强。” | “该文发现，机器人应用对东中部…就业促进作用更强。” | direct |
| 7 | ev_007 | “替代效应与劳动创造效应相互交织，其净影响…仍是亟待验证的重要问题。” | “该文指出…人工智能对技能溢价的净影响仍是亟待验证的重要问题。” | direct |
| 8 | ev_008 | “未来研究可将智能制造技术进步内生化…纳入统一的研究框架…” | “作者建议未来研究将智能制造技术进步内生化，并纳入统一研究框架。” | direct |
| 9 | ev_009 | “关于生成式 AI 技术影响劳动就业的回顾性经验证据非常有限…” | “该文指出…回顾性经验证据非常有限，针对专业型工作的经验研究更少见。” | direct |
| 10 | ev_010 | “Next generation AI… our results do not foretell whether future AI technologies will prove more complementary or more substitutable…” | “作者指出…当前结果无法预测未来 AI 技术对人类能力是更互补还是更替代。” | direct |
| 11 | ev_011 | “工业机器人的应用显著提高了中国劳动者的超时工作概率。” | “该文发现，工业机器人的应用显著提高了中国劳动者的超时工作概率。” | direct |
| 12 | ev_012 | “基于联合国贸易数据库的中国机器人进口数据建立动态面板回归模型…” | “该文基于中国机器人进口数据建立动态面板回归模型…” | direct |
| 13 | ev_013 | “人工智能对女性性别角色观念的影响存在显著的户籍、职业和区域异质性。” | “该文指出…存在显著的户籍、职业和区域异质性。” | direct |
| 14 | ev_014 | “农村女性受教育水平偏低，人力资本积累不足…更容易遭受就业和收入冲击。” | “该文认为，农村女性人力资本较低…更容易遭受就业和收入冲击。” | direct |
| 15 | ev_015 | “针对人工智能细分技术对劳动技能溢价异质性影响的研究仍较有限。” | “该文指出…研究仍较有限。” | direct |
| 16 | ev_016 | “机制分析表明，人工智能发展通过…替代效应和劳动创造效应，导致技能溢价扩大。” | “该文机制分析表明…导致技能溢价扩大。” | direct |
| 17 | ev_017 | “人工智能是任务偏向型技术…对城市规模工资溢价影响需深入研究。” | “该文指出…其对城市规模工资溢价的影响仍需深入研究。” | direct |
| 18 | ev_018 | “第一，未将智能制造技术进步内生化…无法讨论…正反馈机制。” | “作者指出，该文未将…内生化，因而无法讨论…正反馈机制。” | direct |
| 19 | ev_019 | “未来研究可在比较产出最大化、劳动力技能结构升级等多重目标的基础上，探讨不同目标下最优政策的差异。” | “作者建议，未来研究可在比较产出最大化与劳动力技能结构升级等多重目标的基础上，探讨不同目标下的最优政策差异。” | direct |
| 20 | ev_020 | “教育经费向职业教育倾斜…无法提高职业教育回报率…互补性增强，职业教育回报率将上升。” | “该文发现…增加供给而不提高回报率…互补性增强后回报率将上升。” | direct |

汇总：**Direct 20/20 = 100%；Partial 0/20；Not support 0/20。** 满足 direct ≥18/20、not-support=0、20 样本要求；均为近逐字转述或直接翻译，无编造。

## 4. 58 篇上传 / 缓存（AC-F2）

| 用例 | 命令 | 实际输出摘要 | 结果 |
|---|---|---|---|
| 11/58/100 文件上传 | `node tests/upload58-check.mjs http://127.0.0.1:3123`（无 Key） | **63 PASS / 0 FAIL**：11/58/100 均 200、`X-Run-Mode: upload-cache`、`mode=demo58`、`cache_only=true`、`parse_live=false`、`is_demo=true`；文件名/大小逐条保留；所有行 `listed`；stats total/listed=11/58/100、parsed=0、failed=0；papers=10、**evidence=20**、gaps=5、topics=15；token=0、cost=0；model=demo-cache | PASS |
| 标签 | 同上 | 11/58：`58 篇上传清单 / 缓存结果`；100：`100 篇上传清单 / 缓存结果`（动态数量） | PASS（附注：59–100 文案动态） |
| >100 | 101 文件 | 413；`code=too_many_files`、`max_files=100`；错误“单次最多上传 100 个文件…1–10 篇真实解析，11–58 篇使用上传清单/缓存。” | PASS |
| 11–100 无需 Key | 无 Key 服务器 | 11/58/100 均 200；1 文件仍 503，证明缓存分支不调用 LLM | PASS |
| UI 11/58/101 | `node tests/ui-smoke.mjs http://127.0.0.1:3124` | 11/58 行 enabled；结果 badge“上传清单 / 缓存”、banner“58 篇上传清单 / 缓存结果”、清单计数、**证据 20 条**；101 disabled；无横向溢出 | PASS |

## 5. 真实管线（本地 mock）

| 用例 | 实际输出摘要 | 结果 |
|---|---|---|
| 1 篇分析 | 200，6578 字节，0.14s；papers=1、evidence=3、gaps=5、5 类、topics=0；meta“证据 3 条（丢弃 1 条未匹配引用）”；model=mock-model、prompt=1.0.0、schema=1.0、token=400、cost=null | PASS |
| 真实管线核验 | 40 PASS/0 FAIL：3 条 quote 精确匹配；ev_1_1 p2 chars 178–291；ev_1_2 p7 chars 233–385；ev_1_3 错误页 12 校正为 7 且 `page_verified=false`；伪造 quote 丢弃；无证据缺口丢弃；排序公式成立 | PASS |
| 选题 3/7 字段/排序 | 3 选题、7 字段、四色可行性、≥2 约束、`ev_999` 过滤；mock 乱序 `[6,7,8]` → API `[8,7,6]` | PASS |
| 结构重试 | mock 先 2 选题 / `{"gaps":"not-an-array"}` | 200 最终 3/5；mock 计数 topics=2、gaps=2；缺口重试 token=600 | PASS |
| 边界上传 | 混合非 PDF、重复、51MB、全失败 | 200 partial / 逐文件错误；51MB 422；全失败 422 `all_pdfs_failed` | PASS |
| 参数校验 | 缺 profile/无文件/非法 JSON/缺字段/证据不匹配 | 400：`missing_profile`、`missing_files`、`invalid_body`、`invalid_request`、`missing_evidence` | PASS |
| 真实 LLM | — | 未使用真实 Key；真实 JSON 稳定性/限流/延迟/内容质量未验证 | NOT TESTED |

## 6. 排序、刷新、预算

- **AC-F6**：demo gaps `[10,8,8,8,6]`、gap_4 最后；topics 降序；真实 topics `[8,7,6]`；UI 防御性排序通过。
- **AC-F12**：结果页可见刷新警告；beforeunload listener=2；实际 reload 捕获 `["beforeunload"]`；已测 13 类错误/恢复；完整 19 项矩阵 waived。
- **AC-N6**：预算单元 16/0；默认 10/30 元、120k/360k token；run cost/run token/daily cost/daily token 均 429 `budget_exceeded`；真实账单未验证。

## 7. UI、错误态与取消

| 套件 | 实际输出摘要 | 结果 |
|---|---|---|
| UI smoke | **80 PASS / 0 FAIL**：三屏、必填、焦点环、demo10（20 证据、排序、抽屉、筛选、低置信度、接受/驳回、选题 3/7、导出下载）、58 静态清单、11/58 上传缓存、101 disabled、真实上传、刷新警告/beforeunload、无 console/page error、无 HTTP ≥400、无横向溢出 | PASS |
| 错误态 | 9/0：无缺口空态；LLM 500 可读错误 + 演示回退；仅故意 502 资源日志 | PASS |
| 取消 | 3/0：取消 toast、停留上传页、开始按钮恢复、11 行保留 | PASS |
| 字号/对比度 | body 15px；topic/paper `.value` 14px；topic-title 16px；对比度最低 4.91:1；焦点环 3px | PASS |

## 8. 安全与隐私

| 用例 | 实际输出摘要 | 结果 |
|---|---|---|
| 无 `.env*` | 空 | PASS |
| 前端 bundle 无 Key | `.next/static` grep → 0 | PASS |
| 页面/API 无 Key | 页面、analyze/topics JSON → 0 处测试假 Key | PASS |
| 项目文件无测试假 Key | 项目根 grep（排除 node_modules/.next）→ 0 | PASS |
| 真实 shell token 未进项目 | 不打印值，grep → `NOT_FOUND_REAL_TOKEN` | PASS |
| 服务端只读环境变量 | 仅 analyze/topics route 引用变量名 | PASS |
| 分析不落盘 | 分析前后 `find -newer` → 无新增/修改 | PASS |
| 日志不泄密 | 应用/mock/预算日志 0 处测试假 Key | PASS |
| 重建脚本静态检查 | 无 fetch/http/DEEPSEEK/ANTHROPIC/chat.completions/Authorization | PASS |
| 重建脚本实际执行 | 未运行（会重写 data/）；对生成结果做 213 项独立核验 | NOT TESTED |

## 9. AC 映射（AC-F1–F14、AC-N1–N8）

| AC | 结果 | 证据 |
|---|---|---|
| AC-F1 画像 | PASS | 必填/未知；空方向/兴趣拦截；501 字报错 |
| AC-F2 上传 | **PASS*** | 1 文件无 Key 503；11/58/100 上传 200 缓存；文件名/大小保留；evidence=20；>100 413；UI 11/58 enabled、101 disabled；边界上传逐文件错误；250MB 总量未实测；100 标签动态 |
| AC-F3 解析 | PASS（garbled 未测） | W07 15 页 good、N20 无文本；混合失败隔离；garbled 未用故障 PDF 实测 |
| AC-F4 论文卡片 | PASS | 6 字段；抽屉 quote/页码/段/字符偏移/支持度/校验 |
| AC-F5 缺口 | PASS | 5 缺口/5 类/15 选题/20 证据，每缺口 4 条；无证据/伪造缺口丢弃 |
| AC-F6 看板 | **PASS*** | 排序、筛选、抽屉；未做 Edge/跨浏览器排序验证 |
| AC-F7 选题 | PASS | 3/缺口、7 字段、四色可行性、≥2 约束；过滤/重试/排序 |
| AC-F8 引用 | **PASS** | 20/20 exact + page/paragraph/char offsets/page_verified；58 allExact；真实 mock 3/3 exact；20/20 direct 盲评，0 partial/not，零编造 |
| AC-F9 置信度 | PASS | 高/中/低、低置信度提示；接受/驳回；导出过滤 |
| AC-F10 导出 | PASS | 画像/方法/局限/缺口/选题/证据附录/驳回/版本；只含接受项；预览=下载 |
| AC-F11 界面 | PASS | 三屏、状态齐全、1366×768 无溢出、无 console error |
| AC-F12 错误 | **PASS*** | 刷新警告/beforeunload；已测 13 类；完整 19 项矩阵 waiver |
| AC-F13 隐私 | PASS | 无 .env、Key 仅服务端、内存处理、重置清空、披露 |
| AC-F14 日志 | PASS | model/prompt/schema/token/cost/cache_key/耗时 + 结构化日志 + budget snapshot |
| AC-N1 性能 | NOT TESTED | 1 篇 mock 0.14s；10 篇真实未执行 |
| AC-N2 演示稳定 | PASS（录屏未测） | 3 次 demo 稳定；无录屏 |
| AC-N3 易用性 | NOT TESTED | 无 3 名首次用户 |
| AC-N4 隐私/安全 | PASS | 同 F13；假 Key 未泄露；未调用真实第三方 |
| AC-N5 兼容性 | PASS（Chrome）/ NOT TESTED（Edge） | Chrome 158/1366×768；Edge 未安装 |
| AC-N6 成本 | **PASS*** | 预算 10/30 元、120k/360k token；四类 429；真实账单未验证 |
| AC-N7 可访问性 | PASS | 对比度 4.91；Tab/焦点环；核心正文 14/15/16px |
| AC-N8 可维护性 | PASS | env 配置；版本化；结构化日志；cache_key；校验/重试；demo:regen |

汇总：**PASS 15；PASS* 4（F2、F6、F12、N6）；Chrome-only PASS 1（N5）；FAIL 0；NOT TESTED 2（N1、N3）**。余项 waived/conditional。

## 10. 残余风险 / waived

- AC-F2：250MB 总量未测；59–100 标签动态；缓存分支不校验非 PDF/50MB/去重。
- AC-F6：未做 Edge/跨浏览器排序验证。
- AC-F12：完整 19 项矩阵 waived。
- AC-N6：真实账单/供应商价格未验证；日累计仅进程内。
- AC-N5：Edge 未测。
- AC-N1/AC-N3：NOT TESTED（用户已豁免）。
- 真实 LLM 未测；AC-N2 录屏未测；AC-F3 garbled 未测。
- P2：连字符假阴性；辅助小字 12.5px 未按正文计。
- `npm run demo:regen` 实际未运行；已静态检查无网络/LLM/Key，并对生成结果做 213 项独立核验。
- Test 报告由主会话转录（子 Agent 写 .md 被环境拒绝）。

## 结论

- [x] 全部通过（已执行用例 **507 PASS / 0 FAIL**；AC-F8 clean PASS，20/20 direct；AC-F2/F6/F12/N6 为 PASS*；N5 仅 Chrome）→ 提交 Accept 复审
- [ ] 存在失败 → 退回 Dev 修复并升版本号

**Accept 是否可以复审：可以。** v0.4 已解决 AC-F8 的 20 证据/支持度问题：20/20 exact-match、page/paragraph/char offsets/page_verified 一致，20/20 direct 盲评，0 partial/not，20 样本满足 ≥90% 目标。其余上轮修复（58 上传缓存、排序、beforeunload、预算 429）均复测通过。Accept 仍应记录 AC-F2/F6/F12/N6 为 PASS*、AC-N5 Chrome-only、AC-N1/N3 NOT TESTED、Edge/完整 19 矩阵/真实 LLM waived。

测试服务器已全部停止；端口 3123–3128、34881 已验证关闭。Test 未修改实现代码；仅更新 `06-MVP/tests/` 下测试脚本。
