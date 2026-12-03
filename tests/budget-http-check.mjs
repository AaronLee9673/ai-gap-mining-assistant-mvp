// Test-only HTTP budget checks. Requires an app started with budget env vars
// and a local mock LLM (no real provider).
// Usage:
//   node tests/budget-http-check.mjs <base> run_cost
//   node tests/budget-http-check.mjs <base> run_tokens
//   node tests/budget-http-check.mjs <base> daily_cost
//   node tests/budget-http-check.mjs <base> daily_tokens
//   node tests/budget-http-check.mjs <base> topics
import { readFile } from "node:fs/promises";

const base = process.argv[2] || "http://127.0.0.1:3125";
const mode = process.argv[3] || "run_cost";
const pdfPath =
  "/Users/lee/Projects/my-project/参考文件/AI就业文献PDF/W07_AcemogluRestrepo_The_Wrong_Kind_of_AI_NBER25682_2019.pdf";
const profile = {
  direction: "建设管理",
  interests: ["BIM 互操作"],
  data_available: ["项目文档"],
  methods: ["案例研究"],
  advisor_requirements: "偏实证",
  constraints: "一学期",
};
const reasonPattern = {
  run_cost: /单次运行预算上限/,
  run_tokens: /保守 token 上限/,
  daily_cost: /每日预算上限/,
  daily_tokens: /保守每日 token 上限/,
};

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

async function analyze() {
  const bytes = await readFile(pdfPath);
  const form = new FormData();
  form.append("profile", JSON.stringify(profile));
  form.append("files", new File([bytes], "W07_budget_test.pdf", { type: "application/pdf" }));
  const response = await fetch(`${base}/api/analyze`, { method: "POST", body: form });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

if (mode === "topics") {
  const request = JSON.parse(await readFile("/tmp/v02-topics-request.json", "utf8"));
  const response = await fetch(`${base}/api/topics`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  check("topics budget: HTTP 429", response.status === 429, `status=${response.status}`);
  check("topics budget: code=budget_exceeded", data?.code === "budget_exceeded", data?.code);
  check(
    "topics budget: run-cost message",
    typeof data?.error === "string" && reasonPattern.run_cost.test(data.error),
    data?.error?.slice(0, 100),
  );
} else if (mode === "daily_cost" || mode === "daily_tokens") {
  const statuses = [];
  let dailyHit = null;
  for (let attempt = 1; attempt <= 40; attempt += 1) {
    const { response, data } = await analyze();
    statuses.push({ attempt, status: response.status, code: data?.code ?? null });
    if (response.status === 429) {
      dailyHit = { response, data };
      break;
    }
    if (response.status !== 200) break;
  }
  check(
    `${mode}: at least one successful analysis before cap`,
    statuses.some((entry) => entry.status === 200),
    JSON.stringify(statuses),
  );
  check(
    `${mode}: eventually HTTP 429`,
    Boolean(dailyHit) && dailyHit.response.status === 429,
    JSON.stringify(statuses),
  );
  check(
    `${mode}: code=budget_exceeded`,
    dailyHit?.data?.code === "budget_exceeded",
    dailyHit?.data?.code,
  );
  check(
    `${mode}: expected daily message`,
    typeof dailyHit?.data?.error === "string" && reasonPattern[mode].test(dailyHit.data.error),
    dailyHit?.data?.error?.slice(0, 120),
  );
} else {
  const { response, data } = await analyze();
  check(`${mode}: HTTP 429`, response.status === 429, `status=${response.status}`);
  check(`${mode}: code=budget_exceeded`, data?.code === "budget_exceeded", data?.code);
  check(
    `${mode}: expected message`,
    typeof data?.error === "string" && reasonPattern[mode].test(data.error),
    data?.error?.slice(0, 120),
  );
  check(
    `${mode}: budget snapshot present`,
    data?.budget != null && typeof data.budget.runTokens === "number",
    JSON.stringify(data?.budget),
  );
}

console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
