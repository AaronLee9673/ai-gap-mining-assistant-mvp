# 线上 DOMMatrix 首次修复失败与兜底本地验证记录（主会话）

> 日期：2026-12-04 11:41–11:44 CST ｜ 工作目录：`/Users/lee/Projects/my-project/06-MVP`
> 说明：本文件是主会话按用户预授权的“兜底”分支所做的本地验证记录，不冒充 Test 独立结论；Test 独立复核另行记录。

## 1. 触发条件：首次两处改动线上仍失败

- 首次修复 commit `3eb8f38` 推送后，Vercel 自动重新部署。
- 观测：首页 ETag `640a3358...` → `b3e2e0459ee0de009eee239f4a543fbd`，时间 **2026-12-04 11:41:03 CST**。
- 线上 `POST /api/analyze` 上传 B3：HTTP **422**，约 4 s，响应：
  `PDF 解析失败：DOMMatrix is not defined`（`code=all_pdfs_failed`）。
- 证据：`/tmp/domatrix-fix/online-b3-run.json`。
- 结论：仅加 `serverExternalPackages` 与直接依赖，线上仍失败；触发用户预授权的兜底条件。

## 2. 兜底改动（仅 `lib/pdf.ts`）

在 `parsePdfFile` 内、`getDocument` 之前：

```ts
if (typeof globalThis.DOMMatrix === "undefined") {
  const { DOMMatrix } = await import("@napi-rs/canvas");
  globalThis.DOMMatrix = DOMMatrix as unknown as typeof globalThis.DOMMatrix;
}
```

- 动态 `import("@napi-rs/canvas")` 同时让 Next/nft 能静态追踪该包，弥补首次方案只声明 external、未进入函数包 trace 的问题。
- TypeScript 因 @napi-rs/canvas 的 DOMMatrix 与 DOM 类型不完全一致，加 `as unknown as` 类型断言；运行逻辑未变。
- 未改 `lib/prompts.ts`、`data/demo-10.json`、分析逻辑、测试断言。

## 3. 本地验证

| 命令/检查 | 退出码 | 结果 |
|---|---|---|
| `npm run typecheck` | 0 | 无错误（首次未加断言时 TS2322，加断言后 0） |
| `npm run build` | 0 | 编译成功，6/6 静态页 |
| `.next/required-server-files.json` `serverExternalPackages` | — | `["pdfjs-dist","@napi-rs/canvas"]` |
| `.next/server` 中 `napi-rs/canvas` 出现次数 | — | **8**（首次修复后为 0）；`route.js.nft.json` 追踪到 `@napi-rs/canvas/index.js`、`js-binding.js`、`@napi-rs/canvas-darwin-arm64/skia.darwin-arm64.node` 等 |
| B3 直接解析 | 0 | `pageCount=13`、`textQuality=good`、无 DOMMatrix |
| B3 真实上传（本地 dev） | 0 | HTTP 200、约 71.6 s、`mode=real`、`parse_live=true`、`papers[0].parse_status=parsed`、13 页、8 证据、5 缺口、32,046 tokens、估算 ¥0.080181、无 DOMMatrix |

产物证据：`/tmp/domatrix-fix/fallback-build.log`、`/tmp/domatrix-fix/fallback-inspect-b3.json`、`/tmp/domatrix-fix/fallback-b3-run.json`。

## 4. 线上待验证

- 兜底改动尚未 push；Vercel 是否包含 **Linux x64** 原生二进制（`@napi-rs/canvas-linux-x64-gnu`）仍需线上 B3 上传确认。
- 本地 `.next` 追踪到的是 darwin-arm64 二进制；这不等于 Linux 函数包成功，线上复验是唯一判据。
- 若线上仍失败，不得写“已修复”；需保留失败响应并评估 `outputFileTracingIncludes` 等范围外变更（须走变更申请）。

## 5. 页数差异

B3 解析页数实际为 **13 页**（解析器与 `file` 均确认），用户描述为 15 页；本记录按实际 13 页记录，不沿用 15 页。
