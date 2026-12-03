// Test-only unit checks for lib/budget.ts (no network, no real key).
// Usage: node --experimental-strip-types tests/budget-unit.mts
import { BudgetExceededError, RunBudget, costFromUsage, getBudgetConfig } from "../lib/budget.ts";
import type { BudgetConfig } from "../lib/budget.ts";

let pass = 0;
let fail = 0;
const rows: string[] = [];
function check(name: string, condition: boolean, detail = "") {
  if (condition) {
    pass += 1;
    rows.push(`PASS | ${name}${detail ? ` | ${detail}` : ""}`);
  } else {
    fail += 1;
    rows.push(`FAIL | ${name}${detail ? ` | ${detail}` : ""}`);
  }
}

const envKeys = [
  "DEEPSEEK_INPUT_PRICE_PER_M",
  "DEEPSEEK_OUTPUT_PRICE_PER_M",
  "DEEPSEEK_MAX_COST_CNY_PER_RUN",
  "DEEPSEEK_MAX_COST_CNY_PER_DAY",
  "DEEPSEEK_MAX_TOKENS_PER_RUN",
  "DEEPSEEK_MAX_TOKENS_PER_DAY",
] as const;
const savedEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
for (const key of envKeys) delete process.env[key];

function resetDaily() {
  delete (globalThis as Record<string, unknown>).__aiGapMinerDailyBudgetV1;
}

function config(overrides: Partial<BudgetConfig> = {}): BudgetConfig {
  return {
    maxCostCnyPerRun: 10,
    maxCostCnyPerDay: 30,
    maxTokensPerRun: 120_000,
    maxTokensPerDay: 360_000,
    pricingConfigured: false,
    inputPricePerM: null,
    outputPricePerM: null,
    ...overrides,
  };
}

function expectBudget(name: string, action: () => void, reason: BudgetExceededError["budgetReason"]) {
  try {
    action();
    check(name, false, "no error");
  } catch (error) {
    const budgetError = error as BudgetExceededError;
    check(
      name,
      budgetError instanceof BudgetExceededError &&
        budgetError.code === "budget_exceeded" &&
        budgetError.status === 429 &&
        budgetError.retryable === false &&
        budgetError.budgetReason === reason,
      `${budgetError?.code}/${budgetError?.budgetReason}/status=${budgetError?.status}`,
    );
  }
}

const defaults = getBudgetConfig();
check(
  "defaults: cost caps 10/30",
  defaults.maxCostCnyPerRun === 10 && defaults.maxCostCnyPerDay === 30,
  `${defaults.maxCostCnyPerRun}/${defaults.maxCostCnyPerDay}`,
);
check(
  "defaults: token fallback 120k/360k",
  defaults.maxTokensPerRun === 120_000 && defaults.maxTokensPerDay === 360_000,
  `${defaults.maxTokensPerRun}/${defaults.maxTokensPerDay}`,
);
check("defaults: pricing not configured", defaults.pricingConfigured === false);

process.env.DEEPSEEK_MAX_COST_CNY_PER_RUN = "0";
process.env.DEEPSEEK_MAX_COST_CNY_PER_DAY = "5";
process.env.DEEPSEEK_MAX_TOKENS_PER_RUN = "1000";
process.env.DEEPSEEK_MAX_TOKENS_PER_DAY = "2000";
const parsed = getBudgetConfig();
check(
  "env overrides parsed",
  parsed.maxCostCnyPerRun === 0 &&
    parsed.maxCostCnyPerDay === 5 &&
    parsed.maxTokensPerRun === 1000 &&
    parsed.maxTokensPerDay === 2000,
  `${parsed.maxCostCnyPerRun}/${parsed.maxCostCnyPerDay}/${parsed.maxTokensPerRun}/${parsed.maxTokensPerDay}`,
);
for (const key of envKeys) delete process.env[key];

const prompt = [{ role: "user" as const, content: "x".repeat(100) }]; // estimate = 50 tokens

resetDaily();
expectBudget(
  "beforeCall: run cost cap -> run_cost 429",
  () =>
    new RunBudget(
      config({ pricingConfigured: true, inputPricePerM: 1_000_000, outputPricePerM: 1_000_000, maxCostCnyPerRun: 0.001 }),
    ).beforeCall(prompt),
  "run_cost",
);

resetDaily();
expectBudget(
  "beforeCall: daily cost cap -> daily_cost 429",
  () =>
    new RunBudget(
      config({ pricingConfigured: true, inputPricePerM: 1_000_000, outputPricePerM: 1_000_000, maxCostCnyPerRun: 10_000, maxCostCnyPerDay: 0.001 }),
    ).beforeCall(prompt),
  "daily_cost",
);

resetDaily();
expectBudget(
  "beforeCall: run token fallback -> run_tokens 429",
  () => new RunBudget(config({ maxTokensPerRun: 1, maxTokensPerDay: 100_000 })).beforeCall(prompt),
  "run_tokens",
);

resetDaily();
expectBudget(
  "beforeCall: daily token fallback -> daily_tokens 429",
  () => new RunBudget(config({ maxTokensPerRun: 100_000, maxTokensPerDay: 1 })).beforeCall(prompt),
  "daily_tokens",
);

resetDaily();
expectBudget(
  "record: run cost over cap -> run_cost 429",
  () =>
    new RunBudget(
      config({ pricingConfigured: true, inputPricePerM: 1_000_000, outputPricePerM: 1_000_000, maxCostCnyPerRun: 0.01, maxCostCnyPerDay: 10_000 }),
    ).record({ input: 0, output: 20_000, total: 20_000 }),
  "run_cost",
);

resetDaily();
expectBudget(
  "record: daily cost over cap -> daily_cost 429",
  () =>
    new RunBudget(
      config({ pricingConfigured: true, inputPricePerM: 1_000_000, outputPricePerM: 1_000_000, maxCostCnyPerRun: 1_000_000, maxCostCnyPerDay: 0.01 }),
    ).record({ input: 0, output: 20_000, total: 20_000 }),
  "daily_cost",
);

resetDaily();
expectBudget(
  "record: run token over cap -> run_tokens 429",
  () => new RunBudget(config({ maxTokensPerRun: 10, maxTokensPerDay: 100_000 })).record({ input: 100, output: 100, total: 200 }),
  "run_tokens",
);

resetDaily();
expectBudget(
  "record: daily token over cap -> daily_tokens 429",
  () => new RunBudget(config({ maxTokensPerRun: 100_000, maxTokensPerDay: 10 })).record({ input: 100, output: 100, total: 200 }),
  "daily_tokens",
);

resetDaily();
const budget = new RunBudget(
  config({ pricingConfigured: true, inputPricePerM: 2, outputPricePerM: 3, maxCostCnyPerRun: 100, maxCostCnyPerDay: 100 }),
);
budget.record({ input: 1_000_000, output: 1_000_000, total: 2_000_000 });
const snapshot = budget.snapshot();
check(
  "successful snapshot: run/daily cost and tokens",
  snapshot.runCostCny === 5 &&
    snapshot.dailyCostCny === 5 &&
    snapshot.runTokens === 2_000_000 &&
    snapshot.dailyTokens === 2_000_000 &&
    snapshot.maxCostCnyPerRun === 100 &&
    snapshot.maxCostCnyPerDay === 100,
  JSON.stringify(snapshot),
);
check(
  "usage snapshot input/output/total",
  JSON.stringify(budget.usageSnapshot()) ===
    JSON.stringify({ input: 1_000_000, output: 1_000_000, total: 2_000_000 }),
  JSON.stringify(budget.usageSnapshot()),
);
check(
  "costFromUsage: 1M input @2 + 1M output @3 = 5",
  costFromUsage(
    { input: 1_000_000, output: 1_000_000, total: 2_000_000 },
    config({ pricingConfigured: true, inputPricePerM: 2, outputPricePerM: 3 }),
  ) === 5,
);
check(
  "costFromUsage: null when pricing absent",
  costFromUsage({ input: 100, output: 100, total: 200 }, config()) === null,
);

for (const key of envKeys) {
  if (savedEnv[key] == null) delete process.env[key];
  else process.env[key] = savedEnv[key];
}

console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
