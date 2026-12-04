# 线上 DOMMatrix 修复独立复测报告（Test）

> 角色：Test（独立于 Dev）｜ 日期：2026-12-04 11:26–11:30 CST
> 工作目录：`/Users/lee/Projects/my-project/06-MVP`
> 测试对象：Dev 对 Vercel 线上 `DOMMatrix is not defined` 的修复
> 结论：**本地复测 PASS；线上 Vercel 未验证（按分工由主会话 push 后复验）**
> 转录说明：Test 子 Agent 的 Write 工具被环境拒绝，本文件由主会话按 Test 最终报告转录，未改动测试结论。

## 1. 改动与范围确认

- `next.config.ts`：`serverExternalPackages: ["pdfjs-dist", "@napi-rs/canvas"]`，git diff 仅此一行。
- `package.json`：dependencies 新增 `"@napi-rs/canvas": "^0.1.88"`；实际解析安装版本 **0.1.100**。
- `package-lock.json`：root `packages[""].dependencies` 新增该直接依赖；`node_modules/@napi-rs/canvas` 移除 `"optional": true`；平台二进制包仍为 optional，属正常。
- `lib/pdf.ts`：无 DOMMatrix polyfill（`grep -rn "DOMMatrix" lib/ app/ next.config.ts` 无匹配）。
- `lib/prompts.ts`、`data/demo-10.json`、分析逻辑、测试断言、`验收报告.md`：均未改；工作区仅 3 个预期改动文件。

## 2. 命令与结果

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npm install` | 0 | `up to date in 483ms`，无 error |
| `npm run build` | 0 | 编译成功，6/6 静态页；dev 测试后重跑生产构建仍为 0 |
| `npm run typecheck` | 0 | `tsc --noEmit` 无错误 |
| `node --experimental-strip-types tests/inspect-pdf.mts <B3>` | 0 | 13 页、textQuality=good、无 DOMMatrix |
| `node --experimental-strip-types tests/demo-evidence-check.mts` | 0 | `pass=213 fail=0` |
| `node --experimental-strip-types tests/evidence-unit.mts` | 0 | `pass=18 fail=0 info=1`（info 为已知假阴性候选，非失败） |
| `node tests/demo-check.mjs http://127.0.0.1:3000` | 0 | `pass=46 fail=0` |
| `node tests/upload58-check.mjs http://127.0.0.1:3000` | 1 | `pass=61 fail=2`，见第 6 节，环境条件性失败，与 DOMMatrix 无关 |

## 3. 改前/改后 build 产物差异

- `serverExternalPackages`：改前 `["pdfjs-dist"]` → 改后 `["pdfjs-dist","@napi-rs/canvas"]`。
- 与 `/tmp/domatrix-fix/before-required-server-files.json` 全量 diff：仅 `serverExternalPackages` 一处差异。
- `.next/required-server-files.json` 中 `napi-rs/canvas` 出现次数：改前 0，改后 1（配置项内）。
- `.next/server` 递归出现次数：改前 0，改后 0；这是预期行为——external 包不会内联进 server 产物。
- 独立重建改前树（`git archive HEAD`）后构建，`serverExternalPackages` 同样为 `["pdfjs-dist"]`，证明基线可信。

## 4. B3 直接解析

- 实际页数：**13 页**（解析器 `pageCount=13`，`file` 命令也报告 13 pages）；用户描述 15 页，实际不一致。
- `textQuality=good`，语言 zh，13 页均有文本（每页 1227–3517 字符）。
- 未出现 `DOMMatrix`；无 `Cannot load "@napi-rs/canvas"` 警告。
- 直接解析的 metadata 标题/作者有噪声（期刊页眉、`Founder Electronics Ltd`），真实上传时由 LLM 纠正；与本修复无关。

## 5. 真实上传（DeepSeek）

- 启动 `npm run dev -- --port 3000`（后台），`GET /` HTTP 200，Ready 5.2 s。
- `POST /api/analyze` 上传 B3：HTTP **200**，约 **65 s**，响应 11,244 字节。
- 关键断言：

| 断言 | 实际值 | 结果 |
|---|---|---|
| HTTP 200 | 200 | PASS |
| `mode` | `real` | PASS |
| `parse_live` | `true` | PASS |
| `papers[0].parse_status` | `parsed` | PASS |
| `papers[0].text_quality` | `good` | PASS |
| `papers[0].page_count` | 13 | PASS |
| 响应/日志无 `DOMMatrix is not defined` | 0 处 | PASS |
| 日志无 napi/canvas 加载警告 | 0 处 | PASS |

- 顺带记录：`status=completed`、`errors=[]`、`evidence=8`（7 条 `page_verified=true`、1 条 false）、`gaps=5`（5 类各 1）、`topics=[]`（`/api/analyze` 既有设计）；`model=deepseek-flash`，tokens 32,590，估算 ¥0.0818。

## 6. 既有测试的 2 条环境条件性失败

`upload58-check` 的失败：

```text
FAIL | 1 file without key: HTTP 503 | status=422
FAIL | 1 file without key: llm_not_configured | all_pdfs_failed
```

原因：该断言假设“无 LLM key”环境，但本机 `.env.local` 已配置 key；1 个假 PDF 走真实解析路径返回 422，未触发 LLM、无费用。11/58/100/101 文件的上传缓存与限制检查全部通过；与本次 DOMMatrix 修复无关，不构成本次回归。

## 7. 残余风险

1. **线上 Vercel 未验证**：本报告只覆盖本地 dev；线上是否生效须 push 后复验。
2. **nft 追踪未包含 `@napi-rs/canvas`**：`.next/server/app/api/analyze/route.js.nft.json` 追踪到 `pdfjs-dist`，但未追踪 `@napi-rs/canvas`（pdfjs 用 `createRequire` 动态加载，静态分析不可见）；`required-server-files.json` 的 `files` 列表与 `.next/server` 中也无该包。Vercel 函数打包是否包含该原生包，必须线上复验确认。若线上仍失败，可能需要 `outputFileTracingIncludes` 等范围外变更，须走变更申请。
3. **页数差异**：用户描述 15 页，实际 13 页（解析器与 `file` 双重确认）。
4. **依赖版本**：声明 `^0.1.88`，lock 实际 0.1.100，在范围内。
5. `npm run build`/`typecheck` 会更新受跟踪的 `tsconfig.tsbuildinfo`，已还原；`.next` 为构建产物，dev 测试后已重跑生产构建。

## 8. 结论

本地修复与解析链路 PASS；线上 Vercel 生效性未验证，需主会话 push 后重点确认函数包内是否包含 `@napi-rs/canvas` 及其 Linux 原生二进制。本报告不构成线上通过结论。
