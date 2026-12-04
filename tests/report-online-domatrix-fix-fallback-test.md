# DOMMatrix 兜底独立复测报告（Test 补充轮）

> 角色：Test（独立于 Dev）｜ 日期：2026-12-04 11:44–11:49 CST
> 测试对象：commit `2a9fe85` 在 `lib/pdf.ts` 增加的 `@napi-rs/canvas` DOMMatrix 兜底
> 结论：**本地复测 PASS；线上 Vercel 未验证（主会话后续以 commit 76c6006 完成线上复验）**
> 转录说明：Test 子 Agent 的 Write 被环境拒绝，本文件由主会话按 Test 补充轮最终报告转录，未改动结论。

## 1. 范围确认

- 最新提交 `2a9fe85` 的代码变更仅 `lib/pdf.ts`（+4 行），另含 `tests/report-online-domatrix-fix-fallback.md` 报告文件。
- 兜底代码位于 `lib/pdf.ts` 第 170–173 行、`getDocument` 前：

```ts
if (typeof globalThis.DOMMatrix === "undefined") {
  const { DOMMatrix } = await import("@napi-rs/canvas");
  globalThis.DOMMatrix = DOMMatrix as unknown as typeof globalThis.DOMMatrix;
}
```

- 前一提交 `3eb8f38` 仍为 `next.config.ts`、`package.json`、`package-lock.json`；未回退。

## 2. typecheck / build / nft

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | 退出 0，无错误 |
| `npm run build` | 退出 0，6/6 静态页；dev 测试后重跑生产构建仍 0 |
| `serverExternalPackages` | `["pdfjs-dist","@napi-rs/canvas"]` |
| `.next/server` 中 `napi-rs/canvas` | 8 处（上一轮 0） |
| `route.js.nft.json` | 追踪 `@napi-rs/canvas` 的 index/geometry/js-binding/load-image、`@napi-rs/canvas-darwin-arm64/skia.darwin-arm64.node` 等，共 80 文件、其中 node_modules 70 |

## 3. B3 直接解析

- 命令：`node --experimental-strip-types tests/inspect-pdf.mts <B3>`
- `pageCount=13`、`pages.length=13`、`textQuality=good`、语言 zh；13 页均有文本。
- stdout/stderr 中 `DOMMatrix` 计数 0；无 `Cannot load "@napi-rs/canvas"` 警告。
- 独立探针：解析前 `DOMMatrix` 为 undefined，解析后为 function，证明兜底分支实际执行。

## 4. 真实上传（DeepSeek）

- `npm run dev -- --port 3000`，Ready 3.4 s；`POST /api/analyze` 上传 B3。
- HTTP **200**，约 **46 s**，`mode=real`、`parse_live=true`、`papers[0].parse_status=parsed`、`errors=[]`。
- `papers[0]`：13 页、`text_quality=good`、标题“人工智能技术对制造业就业的影响——基于PSM-DID模型”、作者 `["龙莹","赵浩然"]`、2025、zh。
- `evidence=7`（均 exact_match、page_verified 全 true）、`gaps=4`（evidence/knowledge/method/context）、`status=partial`（gaps<5 触发，非解析故障）、`topics=[]`（接口固定为空）。
- `model=deepseek-flash`，tokens 27,769，估算 ¥0.0670；响应/日志无 DOMMatrix、无 napi/canvas 加载警告。
- 测试后已停止 dev server，工作区保持干净。

## 5. 残余

1. 线上 Vercel 未验证；本地仅 darwin-arm64 追踪证据，Linux 二进制需线上构建确认（主会话后续以 76c6006 线上 B3 复验通过）。
2. 本轮真实上传 `status=partial` 因 LLM 只产出 4 个缺口，非解析故障；不应作为修复门禁。
3. 本文件是主会话按 Test 补充轮报告转录；Test 的 Write 被环境拒绝。
