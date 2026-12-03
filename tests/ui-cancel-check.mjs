// Test-only: cancel an in-progress demo analysis and verify state is retained.
// Usage: node tests/ui-cancel-check.mjs http://127.0.0.1:3124
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("/tmp/mvp-pw/node_modules/playwright-core");

const base = process.argv[2] || "http://127.0.0.1:3124";
let pass = 0;
let fail = 0;
const rows = [];
function check(name, condition) {
  if (condition) {
    pass += 1;
    rows.push(`PASS | ${name}`);
  } else {
    fail += 1;
    rows.push(`FAIL | ${name}`);
  }
}

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
try {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  await page.goto(base, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "使用示例画像" }).first().click();
  await page.getByRole("button", { name: "下一步：上传文献" }).last().click();
  await page.getByRole("button", { name: /使用演示 10 篇/ }).click();
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 11, { timeout: 15000 });
  await page.getByRole("button", { name: "开始分析" }).click();
  await page.getByRole("button", { name: "取消分析" }).waitFor({ timeout: 3000 });
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "取消分析" }).click();
  await page.getByText("已取消分析；文件清单保留").waitFor({ timeout: 3000 });
  check("cancel shows confirmation toast and stays on literature", await page.getByRole("heading", { name: "上传文献" }).isVisible());
  check("start button re-enabled after cancel", await page.getByRole("button", { name: "开始分析" }).isEnabled());
  check("11 demo file rows retained after cancel", (await page.locator(".file-row").count()) === 11);
} finally {
  await browser.close();
}
console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
