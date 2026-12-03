// Test-only UI smoke at 1366x768 using system Chrome via playwright-core.
// Usage: node tests/ui-smoke.mjs http://127.0.0.1:3124
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";

const require = createRequire(import.meta.url);
const { chromium } = require("/tmp/mvp-pw/node_modules/playwright-core");

const base = process.argv[2] || "http://127.0.0.1:3124";
const pdfPath =
  "/Users/lee/Projects/my-project/参考文件/AI就业文献PDF/W07_AcemogluRestrepo_The_Wrong_Kind_of_AI_NBER25682_2019.pdf";
const dummyDir = "/tmp/mvp-dummy";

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
function section(name) {
  rows.push(`--- ${name} ---`);
}

const demo = await fetch(`${base}/api/demo?size=10`).then((response) => response.json());
const gap1 = demo.gaps[0];
const gap2 = demo.gaps[1];
const gap1Topics = demo.topics.filter((topic) => topic.gap_id === gap1.gap_id);
const otherTopicTitles = gap1Topics.slice(1).map((topic) => topic.title);

const consoleErrors = [];
const pageErrors = [];
const badResponses = [];
const screenshot = async (page, name, fullPage = true) => {
  await page.screenshot({ path: `/tmp/ui-${name}.png`, fullPage });
};

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const context = await browser.newContext({
  viewport: { width: 1366, height: 768 },
  deviceScaleFactor: 1,
});
await context.addInitScript(() => {
  const originalAdd = window.addEventListener;
  window.__beforeUnloadListenerCount = 0;
  window.addEventListener = function (type, listener, options) {
    if (type === "beforeunload") {
      window.__beforeUnloadListenerCount =
        (window.__beforeUnloadListenerCount || 0) + 1;
    }
    return originalAdd.call(this, type, listener, options);
  };
});
const page = await context.newPage();
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => pageErrors.push(String(error)));
page.on("response", (response) => {
  if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`);
});

async function overflow() {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
}

async function measureContrast(selectors) {
  return page.evaluate((selectorList) => {
    function parseColor(value) {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1].split(",").map((part) => parseFloat(part.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
    }
    function effectiveBackground(element) {
      let current = element;
      while (current) {
        const color = parseColor(getComputedStyle(current).backgroundColor);
        if (color && color.a > 0.99) return color;
        current = current.parentElement;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    }
    function luminance(color) {
      const channel = (value) => {
        const normalized = value / 255;
        return normalized <= 0.03928 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
    }
    function ratio(foreground, background) {
      const l1 = luminance(foreground);
      const l2 = luminance(background);
      const lighter = Math.max(l1, l2);
      const darker = Math.min(l1, l2);
      return (lighter + 0.05) / (darker + 0.05);
    }
    return selectorList.map((selector) => {
      const element = document.querySelector(selector);
      if (!element) return { selector, ratio: null };
      const style = getComputedStyle(element);
      const foreground = parseColor(style.color);
      const background = effectiveBackground(element);
      return {
        selector,
        fontSize: style.fontSize,
        color: style.color,
        background: `rgb(${background.r}, ${background.g}, ${background.b})`,
        ratio: foreground ? Number(ratio(foreground, background).toFixed(2)) : null,
      };
    });
  }, selectors);
}

async function fillProfileAndEnterLiterature() {
  await page.getByRole("button", { name: "使用示例画像" }).first().click();
  await page.getByRole("button", { name: "下一步：上传文献" }).last().click();
  await page.getByRole("heading", { name: "上传文献" }).waitFor({ timeout: 10000 });
}

async function resetWithConfirm() {
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "重新开始" }).first().click();
  await page.getByRole("heading", { name: "先让工具认识你" }).waitFor({ timeout: 10000 });
}

try {
  section("Setup screen");
  await page.goto(base, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "先让工具认识你" }).waitFor({ timeout: 15000 });
  await screenshot(page, "01-setup");
  const setupOverflow = await overflow();
  check(
    "setup: no horizontal overflow at 1366x768",
    setupOverflow.scrollWidth <= setupOverflow.innerWidth + 1,
    JSON.stringify(setupOverflow),
  );

  // Keyboard focus ring and tab reachability.
  await page.keyboard.press("Tab");
  const focusInfo = await page.evaluate(() => {
    const element = document.activeElement;
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      tag: element.tagName,
      text: (element.textContent || "").trim().slice(0, 20),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
    };
  });
  check(
    "keyboard focus visible outline on first Tab",
    Boolean(focusInfo) && focusInfo.outlineStyle !== "none" && parseFloat(focusInfo.outlineWidth) >= 2,
    JSON.stringify(focusInfo),
  );
  const focusSequence = [];
  for (let index = 0; index < 5; index += 1) {
    await page.keyboard.press("Tab");
    focusSequence.push(
      await page.evaluate(() => (document.activeElement?.textContent || document.activeElement?.tagName || "").trim().slice(0, 24)),
    );
  }
  check("Tab key reaches multiple controls", new Set(focusSequence).size >= 3, JSON.stringify(focusSequence));

  // Required-field validation.
  await page.getByRole("button", { name: "下一步：上传文献" }).first().click();
  await page.getByText("方向与兴趣关键词为必填项").waitFor({ timeout: 3000 });
  check("empty direction/interests blocked with readable error", true);
  check("setup remains current after validation failure", await page.getByRole("heading", { name: "先让工具认识你" }).isVisible());

  section("Demo 10 flow");
  await fillProfileAndEnterLiterature();
  await page.getByRole("button", { name: /使用演示 10 篇/ }).click();
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 11, { timeout: 15000 });
  check("demo10: 11 file rows rendered", true);
  check("demo10: 1 failed sample row", (await page.locator(".file-row.failed").count()) === 1);
  check(
    "demo10: failed row shows red/failed badge",
    (await page.locator(".file-row.failed .badge.failed").count()) >= 1,
  );
  await screenshot(page, "02-demo10-literature");
  const literatureOverflow = await overflow();
  check(
    "literature: no horizontal overflow at 1366x768",
    literatureOverflow.scrollWidth <= literatureOverflow.innerWidth + 1,
    JSON.stringify(literatureOverflow),
  );

  await page.getByRole("button", { name: "开始分析" }).click();
  await page.getByRole("heading", { name: "结果工作台" }).waitFor({ timeout: 20000 });
  await page.locator(".gap-item").first().waitFor({ timeout: 10000 });
  check("demo10: results screen reached", true);
  check("demo10: 5 gap cards", (await page.locator(".gap-item").count()) === 5);
  const gapScores = (await page.locator(".gap-item .score").allInnerTexts()).map((text) =>
    Number(text.replace(/[^\d]/g, "")),
  );
  check(
    "demo10: gaps sorted by score desc [10,8,8,8,6]",
    JSON.stringify(gapScores) === JSON.stringify([10, 8, 8, 8, 6]),
    JSON.stringify(gapScores),
  );
  check(
    "demo10: low-confidence gap_4 is last",
    (await page.locator(".gap-item").last().innerText()).includes("技能溢价"),
  );
  check(
    "demo10: demo-cache banner visible",
    await page.getByText("演示结果未调用 LLM").first().isVisible(),
  );
  await screenshot(page, "03-demo10-results");
  const resultsOverflow = await overflow();
  check(
    "results: no horizontal overflow at 1366x768",
    resultsOverflow.scrollWidth <= resultsOverflow.innerWidth + 1,
    JSON.stringify(resultsOverflow),
  );

  // Export with zero accepted items.
  await page.locator("#result-tab-export").click();
  check(
    "export zero state is explained",
    await page.getByText("还没有接受任何缺口或选题").first().isVisible(),
  );
  check(
    "download disabled when nothing is accepted",
    await page.getByRole("button", { name: "下载 Markdown" }).first().isDisabled(),
  );
  await page.locator("#result-tab-gaps").click();

  // Gap filters by type and confidence.
  await page.locator(".filters select").nth(0).selectOption("method");
  await page.waitForFunction(() => document.querySelectorAll(".gap-item").length === 1, { timeout: 5000 });
  check(
    "type filter method -> 1 matching gap",
    (await page.locator(".gap-item").innerText()).includes("机器人应用与劳动时长"),
  );
  await page.locator(".filters select").nth(0).selectOption("all");
  await page.waitForFunction(() => document.querySelectorAll(".gap-item").length === 5, { timeout: 5000 });
  await page.locator(".filters select").nth(1).selectOption("low");
  await page.waitForFunction(() => document.querySelectorAll(".gap-item").length === 1, { timeout: 5000 });
  check(
    "confidence filter low -> 1 matching gap",
    (await page.locator(".gap-item").innerText()).includes("技能溢价"),
  );
  await page.locator(".filters select").nth(1).selectOption("all");
  await page.waitForFunction(() => document.querySelectorAll(".gap-item").length === 5, { timeout: 5000 });
  check("clearing filters restores 5 gaps", true);

  // Low-confidence label (gap_4 is last after score sorting).
  await page.locator(".gap-item").nth(4).click();
  await page.getByText("低置信度：仅单篇/弱证据").first().waitFor({ timeout: 5000 });
  check("low confidence shows 请核对原文 guidance", true);

  // Evidence drawer.
  await page.locator(".gap-item").first().click();
  await page.locator(".evidence-button").first().click();
  await page.getByRole("dialog").waitFor({ timeout: 5000 });
  check("evidence drawer opens", await page.getByRole("dialog").isVisible());
  check("drawer shows quote locator (PDF page/paragraph/chars)", await page.getByText(/PDF 第 \d+ 页 · 第 \d+ 段/).first().isVisible());
  check("drawer shows exact-match validator result", await page.getByText("精确匹配").first().isVisible());
  let drawerFocus = true;
  try {
    await page.waitForFunction(
      () => Boolean(document.activeElement?.closest('[role="dialog"]')),
      { timeout: 2000 },
    );
  } catch {
    drawerFocus = false;
  }
  check("drawer moves keyboard focus inside dialog", drawerFocus, await page.evaluate(() => {
    const element = document.activeElement;
    return `${element?.tagName}:${(element?.textContent || "").trim().slice(0, 20)}`;
  }));
  for (let index = 0; index < 6; index += 1) await page.keyboard.press("Tab");
  check(
    "drawer keeps focus trapped after Tab cycling",
    await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
  );
  await screenshot(page, "04-demo10-drawer", false);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 5000 });
  check("Escape closes evidence drawer", true);

  // Accept gap 1 and reject gap 2.
  await page.locator(".gap-item").first().click();
  await page.getByRole("button", { name: "接受缺口" }).click();
  await page.getByText("已接受", { exact: true }).first().waitFor({ timeout: 3000 });
  check("accept gap 1 toggles accepted state", true);
  await page.locator(".gap-item").nth(1).click();
  await page.getByRole("button", { name: "驳回缺口" }).click();
  await page.getByText("已驳回", { exact: true }).first().waitFor({ timeout: 3000 });
  check("reject gap 2 toggles rejected state", true);

  // Topics tab: verify score sorting on gap_5, then select gap 1.
  await page.locator("#result-tab-topics").click();
  await page.locator(".gap-picker .chip-btn").nth(3).click();
  await page.locator(".topic-card").first().waitFor({ timeout: 5000 });
  const pickerScores = (await page.locator(".topic-card .score").allInnerTexts()).map((text) =>
    Number(text.replace(/[^\d]/g, "")),
  );
  check(
    "topics tab: gap_5 topic scores sorted desc, last=6",
    pickerScores.length === 3 &&
      pickerScores.every((value, index) => index === 0 || pickerScores[index - 1] >= value) &&
      pickerScores[pickerScores.length - 1] === 6,
    JSON.stringify(pickerScores),
  );
  await page.locator(".gap-picker .chip-btn").first().click();
  await page.locator(".topic-card").first().waitFor({ timeout: 5000 });
  check("topics tab: exactly 3 topic cards for gap 1", (await page.locator(".topic-card").count()) === 3);
  const firstCardText = await page.locator(".topic-card").first().innerText();
  const fieldLabels = ["研究问题", "与缺口/证据的对应", "方法与设计", "数据计划", "可行性", "风险与应对"];
  check(
    "topic card shows title + 6 labelled fields (7 total)",
    fieldLabels.every((label) => firstCardText.includes(label)) && firstCardText.length > 100,
    fieldLabels.filter((label) => !firstCardText.includes(label)).join(",") || "all labels",
  );
  check(
    "topic feasibility shows 4 dimensions",
    ["数据", "技能", "时间", "导师"].every((label) => firstCardText.includes(label)),
  );
  await screenshot(page, "05-demo10-topics");
  await page.locator(".topic-card").first().getByRole("button", { name: "接受选题" }).click();
  await page.locator(".topic-card.accepted").first().waitFor({ timeout: 3000 });
  check("accept first topic toggles accepted card", true);

  // Font-size check for body copy.
  const fontSizes = await page.evaluate(() => {
    const selectors = ["body", ".topic-fields .value", ".topic-title", ".small.muted"];
    return selectors.map((selector) => {
      const element = document.querySelector(selector);
      return { selector, size: element ? parseFloat(getComputedStyle(element).fontSize) : null };
    });
  });
  check(
    "body/main text >= 14px in topic view",
    fontSizes.filter((entry) => entry.selector !== ".small.muted").every((entry) => (entry.size ?? 0) >= 14),
    JSON.stringify(fontSizes),
  );

  // Contrast measurements on screens where the sampled elements exist.
  await page.locator("#result-tab-gaps").click();
  const gapContrasts = await measureContrast([
    ".gap-title",
    ".badge.low",
    ".badge.type",
    ".btn.primary",
    ".tab",
    ".chip",
    ".small.muted",
  ]);
  await page.locator("#result-tab-topics").click();
  const topicContrasts = await measureContrast([
    ".topic-title",
    ".field-block .value",
    ".btn.primary",
    ".tab",
    ".chip",
    ".small.muted",
  ]);
  const contrasts = [...gapContrasts, ...topicContrasts];
  check(
    "computed text contrast >= 4.5:1 for sampled body text",
    contrasts.every((entry) => entry.ratio == null || entry.ratio >= 4.5),
    contrasts.map((entry) => `${entry.selector}=${entry.ratio}`).join(" "),
  );

  // Export tab and downloaded Markdown.
  await page.locator("#result-tab-export").click();
  await page.locator(".export-preview").waitFor({ timeout: 5000 });
  const preview = await page.locator(".export-preview").innerText();
  check("export preview includes profile section", preview.includes("## 1. 研究画像"));
  check("export preview includes accepted gap statement", preview.includes(gap1.statement));
  check("export preview includes accepted topic title", preview.includes(gap1Topics[0].title));
  check("export preview lists rejected gap statement", preview.includes(gap2.statement));
  check("export preview includes evidence appendix", preview.includes("## 5. 证据附录") && preview.includes("exact_match"));
  check("export preview includes version/cache info", preview.includes("## 7. 版本") && preview.includes(demo.cache_key));
  check(
    "export preview excludes unaccepted topics",
    otherTopicTitles.every((title) => !preview.includes(title)),
  );
  await screenshot(page, "06-demo10-export");

  const downloadPromise = page.waitForEvent("download", { timeout: 10000 });
  await page.getByRole("button", { name: "下载 Markdown" }).first().click();
  const download = await downloadPromise;
  const exportPath = "/tmp/ui-export-demo10.md";
  await download.saveAs(exportPath);
  const exported = await readFile(exportPath, "utf8");
  check(
    "download file name is .md and reflects demo mode",
    /\.md$/.test(download.suggestedFilename()) && /10篇演示/.test(download.suggestedFilename()),
    download.suggestedFilename(),
  );
  check("downloaded Markdown matches preview", exported.trim() === preview.trim(), `bytes=${exported.length}`);
  check(
    "downloaded Markdown only contains accepted items + rejection list",
    exported.includes(gap1.statement) &&
      exported.includes(gap1Topics[0].title) &&
      exported.includes(gap2.statement) &&
      otherTopicTitles.every((title) => !exported.includes(title)),
  );

  // Refresh warning: visible note + beforeunload handler; reload should prompt.
  check(
    "results: visible refresh warning present",
    await page.getByText("刷新或关闭页面会丢失当前会话").first().isVisible(),
  );
  const beforeUnloadListeners = await page.evaluate(
    () => window.__beforeUnloadListenerCount || 0,
  );
  check("results: beforeunload handler registered", beforeUnloadListeners > 0, `listeners=${beforeUnloadListeners}`);
  const reloadDialogs = [];
  const reloadHandler = (dialog) => {
    reloadDialogs.push(dialog.type());
    dialog.accept().catch(() => {});
  };
  page.on("dialog", reloadHandler);
  await page.reload({ waitUntil: "networkidle" });
  page.off("dialog", reloadHandler);
  await page.getByRole("heading", { name: "先让工具认识你" }).waitFor({ timeout: 15000 });
  check(
    "reload emits beforeunload dialog before clearing session",
    reloadDialogs.includes("beforeunload"),
    JSON.stringify(reloadDialogs),
  );

  section("Demo 58 flow");
  await fillProfileAndEnterLiterature();
  await page.getByRole("button", { name: /载入 58 篇课程语料清单/ }).click();
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 58, { timeout: 20000 });
  check("demo58: 58 file rows rendered", true);
  check(
    "demo58: cache-only banner visible before analysis",
    await page.getByText("58 个文件名仅用于验证上传与列表，不会解析 58 篇正文").isVisible(),
  );
  const listedBadges = await page.locator(".file-row .badge.demo").count();
  check("demo58: all rows marked 仅清单", listedBadges === 58, `badges=${listedBadges}`);
  await screenshot(page, "07-demo58-literature");
  const demo58Overflow = await overflow();
  check(
    "demo58 literature: no horizontal overflow at 1366x768",
    demo58Overflow.scrollWidth <= demo58Overflow.innerWidth + 1,
    JSON.stringify(demo58Overflow),
  );

  await page.getByRole("button", { name: "开始分析" }).click();
  await page.getByRole("heading", { name: "结果工作台" }).waitFor({ timeout: 20000 });
  await page.locator(".gap-item").first().waitFor({ timeout: 10000 });
  check(
    "demo58 results: cache-only banner visible",
    await page.getByText("58 篇仅清单 / 缓存结果").first().isVisible(),
  );
  check(
    "demo58 results: header badge shows 58 cache mode",
    (await page.locator(".header-actions .badge").innerText()).includes("58 文件清单 / 缓存"),
  );
  check("demo58 results: 5 gaps / 15 topics in stats", (await page.getByText("缺口 5 条").first().isVisible()) && (await page.getByText("选题 15 个").first().isVisible()));
  await screenshot(page, "08-demo58-results");

  await resetWithConfirm();

  section("Real upload flow (local mock LLM)");
  await fetch("http://127.0.0.1:34881/__mode", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ gapInvalidFirst: false, topicsInvalidFirst: false, extractInvalidFirst: false }),
  });
  await fetch("http://127.0.0.1:34881/__reset", { method: "POST" });
  await fillProfileAndEnterLiterature();

  // 11 uploaded files: cache-only run, start enabled, no LLM.
  const eleven = Array.from({ length: 11 }, (_, index) => `${dummyDir}/dummy${index + 1}.pdf`);
  await page.locator('input[type="file"]').setInputFiles(eleven);
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 11, { timeout: 10000 });
  check(
    "11-file selection shows upload-cache banner",
    await page.getByText("本次选择了 11 个文件").isVisible() &&
      (await page.getByText("11–100 篇只返回上传清单与缓存结果").first().isVisible()),
  );
  check("11-file selection enables start", await page.getByRole("button", { name: "开始分析" }).isEnabled());
  await page.getByRole("button", { name: "开始分析" }).click();
  await page.getByRole("heading", { name: "结果工作台" }).waitFor({ timeout: 30000 });
  await page.locator(".gap-item").first().waitFor({ timeout: 10000 });
  check(
    "11-file run header badge is upload-cache",
    (await page.locator(".header-actions .badge").innerText()).includes("上传清单 / 缓存"),
  );
  check(
    "11-file run banner label is 58-upload-cache",
    await page.getByText("58 篇上传清单 / 缓存结果").first().isVisible(),
  );
  check(
    "11-file run lists 11 uploaded files",
    await page.getByText("本次上传清单共 11 个文件").first().isVisible(),
  );
  check("11-file run retains 20 evidence / 5 gaps / 15 topics", (await page.getByText("证据 20 条").first().isVisible()) && (await page.getByText("缺口 5 条").first().isVisible()) && (await page.getByText("选题 15 个").first().isVisible()));
  await screenshot(page, "08b-upload-cache-results");
  await resetWithConfirm();

  // 58 uploaded files: same cache path, label and count.
  await fillProfileAndEnterLiterature();
  const fiftyEight = Array.from({ length: 58 }, (_, index) => `${dummyDir}/dummy${index + 1}.pdf`);
  await page.locator('input[type="file"]').setInputFiles(fiftyEight);
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 58, { timeout: 15000 });
  check("58-file selection enables start", await page.getByRole("button", { name: "开始分析" }).isEnabled());
  await page.getByRole("button", { name: "开始分析" }).click();
  await page.getByRole("heading", { name: "结果工作台" }).waitFor({ timeout: 30000 });
  await page.locator(".gap-item").first().waitFor({ timeout: 10000 });
  check(
    "58-file run banner label is 58-upload-cache",
    await page.getByText("58 篇上传清单 / 缓存结果").first().isVisible(),
  );
  check(
    "58-file run lists 58 uploaded files",
    await page.getByText("本次上传清单共 58 个文件").first().isVisible(),
  );
  await screenshot(page, "08d-upload-58-results");
  await resetWithConfirm();

  // 101 files: disabled, over the 100-file cap.
  await fillProfileAndEnterLiterature();
  const hundredOne = Array.from({ length: 101 }, (_, index) => `${dummyDir}/dummy${index + 1}.pdf`);
  await page.locator('input[type="file"]').setInputFiles(hundredOne);
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 101, { timeout: 15000 });
  check(
    "101-file selection shows readable over-limit banner",
    await page.getByText("本次选择了 101 个文件").isVisible() &&
      (await page.getByText("单次最多 100 个").first().isVisible()),
  );
  check("101-file selection disables start", await page.getByRole("button", { name: "开始分析" }).isDisabled());
  await screenshot(page, "08c-101-file-limit");
  await resetWithConfirm();

  // Real upload W07 with mock LLM.
  await fillProfileAndEnterLiterature();
  await page.locator('input[type="file"]').setInputFiles(pdfPath);
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length === 1, { timeout: 10000 });
  check("real: W07 file selected", (await page.locator(".file-row .file-name").innerText()).includes("W07"));
  await page.getByRole("button", { name: "开始分析" }).click();
  await page.getByRole("heading", { name: "结果工作台" }).waitFor({ timeout: 60000 });
  await page.locator(".gap-item").first().waitFor({ timeout: 10000 });
  check("real: results reached with mock LLM", true);
  check("real: 5 gaps", (await page.locator(".gap-item").count()) === 5);
  check("real: stats show evidence 3", await page.getByText("证据 3 条").first().isVisible());
  check(
    "real: non-demo banner shows parsed/dropped evidence",
    await page.getByText("未通过原文精确匹配的证据已丢弃").isVisible(),
  );
  await screenshot(page, "09-real-results");

  // Drawer on real evidence shows page 2.
  await page.locator(".evidence-button").first().click();
  await page.getByRole("dialog").waitFor({ timeout: 5000 });
  check("real: evidence drawer shows page 2", await page.getByText(/PDF 第 2 页/).first().isVisible());
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 5000 });

  // Generate topics on demand for real run.
  await page.getByRole("button", { name: "生成 3 个选题" }).click();
  await page.locator(".topic-card").first().waitFor({ timeout: 20000 });
  check("real: on-demand topics generation returns 3 cards", (await page.locator(".topic-card").count()) === 3);
  const realCardText = await page.locator(".topic-card").first().innerText();
  check(
    "real: generated topic shows all non-title fields",
    ["研究问题", "与缺口/证据的对应", "方法与设计", "数据计划", "可行性", "风险与应对"].every((label) =>
      realCardText.includes(label),
    ),
  );
  await screenshot(page, "10-real-topics");

  // Papers tab shows paper card and 6 fields.
  await page.locator("#result-tab-papers").click();
  await page.locator(".paper-card").first().getByRole("button", { name: "展开详情" }).click();
  await page.getByText("作者未来工作").first().waitFor({ timeout: 3000 });
  const paperFieldsText = await page.locator(".paper-fields").innerText();
  check(
    "real: paper card exposes 6 extracted fields",
    ["研究问题", "方法", "数据/样本", "主要发现", "局限", "作者未来工作"].every((label) =>
      paperFieldsText.includes(label),
    ) && (await page.locator(".paper-fields .field-block").count()) === 6,
  );
  const paperValueFont = await page.evaluate(() => {
    const element = document.querySelector(".paper-fields .field-block .value");
    return element ? getComputedStyle(element).fontSize : null;
  });
  rows.push(`INFO | paper field value font-size | ${paperValueFont}`);
  await screenshot(page, "11-real-papers");

  await resetWithConfirm();
  check("final reset leaves setup screen with empty state", await page.getByRole("heading", { name: "先让工具认识你" }).isVisible());
  await screenshot(page, "12-final-setup");

  section("Console/network health");
  check("no console errors", consoleErrors.length === 0, consoleErrors.slice(0, 5).join(" | "));
  check("no page errors", pageErrors.length === 0, pageErrors.slice(0, 5).join(" | "));
  check("no HTTP >=400 responses during UI flows", badResponses.length === 0, badResponses.slice(0, 5).join(" | "));
} catch (error) {
  fail += 1;
  rows.push(`FAIL | UI smoke aborted: ${String(error).slice(0, 500)}`);
  try {
    await screenshot(page, "99-failure");
  } catch {
    // ignore screenshot failure
  }
} finally {
  await browser.close();
}

console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
