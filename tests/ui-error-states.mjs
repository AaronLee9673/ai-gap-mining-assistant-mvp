// Test-only UI checks for no-gap empty state and LLM failure recovery.
// Usage: node tests/ui-error-states.mjs http://127.0.0.1:3124
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("/tmp/mvp-pw/node_modules/playwright-core");

const base = process.argv[2] || "http://127.0.0.1:3124";
const mock = "http://127.0.0.1:34881";
const pdfPath =
  "/Users/lee/Projects/my-project/参考文件/AI就业文献PDF/W07_AcemogluRestrepo_The_Wrong_Kind_of_AI_NBER25682_2019.pdf";

let pass = 0;
let fail = 0;
const rows = [];
function check(name, condition, detail = "") {
  if (condition) {
    pass += 1;
    rows.push(`PASS | ${name}${detail ? ` | ${detail}` : ""}`);
  } else {
    fail += 1;
    rows.push(`FAIL | ${name}${detail ? ` | ${detail}` : ""}`);
  }
}
const setMode = (mode) =>
  fetch(`${mock}/__mode`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(mode),
  }).then((response) => response.json());

const consoleErrors = [];
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});

async function setupToLiterature() {
  await page.getByRole("heading", { name: "先让工具认识你" }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "使用示例画像" }).first().click();
  await page.getByRole("button", { name: "下一步：上传文献" }).last().click();
  await page.getByRole("heading", { name: "上传文献" }).waitFor({ timeout: 10000 });
}
async function reset() {
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "重新开始" }).first().click();
  await page.getByRole("heading", { name: "先让工具认识你" }).waitFor({ timeout: 10000 });
}

try {
  await page.goto(base, { waitUntil: "networkidle" });

  // 1. Valid extraction but zero gaps -> empty state, no fabricated gaps.
  await setMode({ gapsEmpty: true, extractHttp500: false });
  await setupToLiterature();
  await page.locator('input[type="file"]').setInputFiles(pdfPath);
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 1, { timeout: 10000 });
  await page.getByRole("button", { name: "开始分析" }).click();
  await page.getByRole("heading", { name: "结果工作台" }).waitFor({ timeout: 60000 });
  check("no-gap: results screen shows empty gap state", await page.getByText("证据不足，未形成研究缺口").isVisible());
  check("no-gap: corpus-shortage warning visible", await page.getByText("语料不足提示").isVisible());
  check("no-gap: 0 gaps not shown as 5", (await page.getByText("缺口 0 条").first().isVisible()));
  await page.screenshot({ path: "/tmp/ui-13-nogap.png", fullPage: true });
  const noGapOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check("no-gap: no horizontal overflow", noGapOverflow);
  await reset();

  // 2. LLM HTTP 500 -> readable error + demo recovery path.
  await setMode({ gapsEmpty: false, extractHttp500: true });
  await setupToLiterature();
  await page.locator('input[type="file"]').setInputFiles(pdfPath);
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 1, { timeout: 10000 });
  await page.getByRole("button", { name: "开始分析" }).click();
  await page.locator(".banner.danger").first().waitFor({ timeout: 30000 });
  const errorBanner = await page.locator(".banner.danger").first().innerText();
  check(
    "LLM failure: readable upstream error shown",
    errorBanner.includes("分析失败") && /LLM 服务返回 500|暂时不可用/.test(errorBanner),
    errorBanner.slice(0, 140),
  );
  check("LLM failure: retry/demo recovery buttons shown", (await page.getByRole("button", { name: "改用演示 10 篇" }).count()) >= 1 && (await page.getByRole("button", { name: "载入 58 篇缓存" }).count()) >= 1);
  await page.screenshot({ path: "/tmp/ui-14-llm-error.png", fullPage: true });

  await page.getByRole("button", { name: "改用演示 10 篇" }).first().click();
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 11, { timeout: 15000 });
  check("LLM failure: demo fallback loads 11 rows", true);
  await page.getByRole("button", { name: "开始分析" }).click();
  await page.getByRole("heading", { name: "结果工作台" }).waitFor({ timeout: 20000 });
  check("LLM failure: demo fallback reaches results", await page.getByText("演示结果未调用 LLM").first().isVisible());
  await reset();

  await setMode({ extractHttp500: false });
  const unexpectedConsoleErrors = consoleErrors.filter(
    (message) => !/Failed to load resource.*status of 502/i.test(message),
  );
  check(
    "no unexpected console errors during error-state flows (expected 502 resource log ignored)",
    unexpectedConsoleErrors.length === 0,
    unexpectedConsoleErrors.slice(0, 5).join(" | "),
  );
} catch (error) {
  fail += 1;
  rows.push(`FAIL | error-state smoke aborted: ${String(error).slice(0, 500)}`);
  try {
    await page.screenshot({ path: "/tmp/ui-99-error-failure.png", fullPage: true });
  } catch {
    // ignore
  }
} finally {
  await setMode({ extractHttp500: false, gapsEmpty: false }).catch(() => {});
  await browser.close();
}

console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
