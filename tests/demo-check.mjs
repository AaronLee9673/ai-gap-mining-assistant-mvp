// Test-only API checks for /api/demo. Usage: node tests/demo-check.mjs http://127.0.0.1:3123
const base = process.argv[2] || "http://127.0.0.1:3123";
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

const topicFields = [
  "title",
  "research_question",
  "gap_link",
  "method",
  "data_plan",
  "feasibility",
  "risks",
];
const colors = ["green", "yellow", "red"];

function validateRun(run, expected) {
  check(`${expected.tag}: papers=${expected.papers}`, Array.isArray(run.papers) && run.papers.length === expected.papers, `actual=${run.papers?.length}`);
  check(
    `${expected.tag}: failed papers=${expected.failed}`,
    (run.papers ?? []).filter((paper) => paper.parse_status === "failed").length === expected.failed,
  );
  check(`${expected.tag}: gaps=5`, run.gaps?.length === 5, `actual=${run.gaps?.length}`);
  const types = new Set((run.gaps ?? []).map((gap) => gap.type));
  check(`${expected.tag}: 5 gap types`, types.size === 5, `types=${[...types].join(",")}`);
  check(`${expected.tag}: topics=15`, run.topics?.length === 15, `actual=${run.topics?.length}`);
  check(`${expected.tag}: evidence=20`, run.evidence?.length === 20, `actual=${run.evidence?.length}`);
  const evidenceIds = new Set((run.evidence ?? []).map((entry) => entry.evidence_id));
  const missingGapEvidence = (run.gaps ?? []).flatMap((gap) =>
    gap.evidence_ids.filter((id) => !evidenceIds.has(id)).map((id) => `${gap.gap_id}:${id}`),
  );
  check(`${expected.tag}: every gap evidence ID exists`, missingGapEvidence.length === 0, missingGapEvidence.join(",") || "all present");
  check(
    `${expected.tag}: every gap has >=1 evidence`,
    (run.gaps ?? []).every((gap) => gap.evidence_ids.length > 0),
  );
  const perGap = new Map();
  for (const topic of run.topics ?? []) perGap.set(topic.gap_id, (perGap.get(topic.gap_id) ?? 0) + 1);
  check(
    `${expected.tag}: exactly 3 topics per gap`,
    run.gaps?.every((gap) => perGap.get(gap.gap_id) === 3),
    [...perGap.entries()].map(([k, v]) => `${k}=${v}`).join(" "),
  );
  const gapScores = (run.gaps ?? []).map((gap) => gap.rank_score);
  check(
    `${expected.tag}: gap scores desc [10,8,8,8,6]`,
    JSON.stringify(gapScores) === JSON.stringify([10, 8, 8, 8, 6]),
    JSON.stringify(gapScores),
  );
  check(
    `${expected.tag}: low-confidence gap_4 is last`,
    run.gaps?.[run.gaps.length - 1]?.gap_id === "gap_4" &&
      run.gaps?.[run.gaps.length - 1]?.confidence === "low",
    `${run.gaps?.[run.gaps.length - 1]?.gap_id}/${run.gaps?.[run.gaps.length - 1]?.confidence}`,
  );
  const topicSortProblems = [];
  for (const gap of run.gaps ?? []) {
    const topicScores = (run.topics ?? [])
      .filter((topic) => topic.gap_id === gap.gap_id)
      .map((topic) => topic.rank_score);
    if (!topicScores.every((value, index) => index === 0 || topicScores[index - 1] >= value)) {
      topicSortProblems.push(`${gap.gap_id}:${topicScores.join(",")}`);
    }
  }
  check(
    `${expected.tag}: topics sorted desc within each gap`,
    topicSortProblems.length === 0,
    topicSortProblems.join(" ") || "ok",
  );
  const topicProblems = [];
  for (const topic of run.topics ?? []) {
    for (const field of topicFields) {
      const value = topic[field];
      const empty =
        value == null ||
        value === "" ||
        (Array.isArray(value) && value.length === 0);
      if (empty) topicProblems.push(`${topic.topic_id}.${field}`);
    }
    const feasibility = topic.feasibility ?? {};
    for (const key of ["data", "skills", "time", "advisor"]) {
      if (!colors.includes(feasibility[key])) topicProblems.push(`${topic.topic_id}.feasibility.${key}`);
    }
    const badEvidence = (topic.evidence_ids ?? []).filter((id) => !evidenceIds.has(id));
    if (badEvidence.length) topicProblems.push(`${topic.topic_id}.evidence:${badEvidence.join(",")}`);
  }
  check(`${expected.tag}: topics have 7 non-empty fields + valid feasibility + valid evidence`, topicProblems.length === 0, topicProblems.slice(0, 8).join(",") || "ok");
}

async function getJson(pathname) {
  const response = await fetch(`${base}${pathname}`, { cache: "no-store" });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

const d10 = await getJson("/api/demo?size=10");
check("demo10 HTTP 200", d10.response.status === 200, `status=${d10.response.status}`);
check("demo10 cache header", d10.response.headers.get("x-demo-mode") === "10-paper-cache", d10.response.headers.get("x-demo-mode") ?? "none");
if (d10.response.ok) {
  validateRun(d10.data, { tag: "demo10", papers: 11, failed: 1 });
  check("demo10 cache_only=true", d10.data.cache_only === true);
  check("demo10 parse_live=false", d10.data.parse_live === false);
  check("demo10 is_demo=true", d10.data.is_demo === true);
  check("demo10 label present", typeof d10.data.label === "string" && d10.data.label.length > 0, d10.data.label);
  check("demo10 schema_version present", typeof d10.data.schema_version === "string", d10.data.schema_version);
}

const d58 = await getJson("/api/demo?size=58");
check("demo58 HTTP 200", d58.response.status === 200, `status=${d58.response.status}`);
check("demo58 cache header", d58.response.headers.get("x-demo-mode") === "58-file-list-cache", d58.response.headers.get("x-demo-mode") ?? "none");
if (d58.response.ok) {
  validateRun(d58.data, { tag: "demo58", papers: 10, failed: 0 });
  check("demo58 files=58", d58.data.files?.length === 58, `actual=${d58.data.files?.length}`);
  check("demo58 all files listed", d58.data.files?.every((file) => file.status === "listed"));
  check("demo58 cache_only=true", d58.data.cache_only === true);
  check("demo58 parse_live=false", d58.data.parse_live === false);
  check("demo58 mode=demo58", d58.data.mode === "demo58", d58.data.mode);
  check("demo58 label marks cache", /58/.test(d58.data.label ?? "") && /缓存|清单/.test(d58.data.label ?? ""), d58.data.label);
  check("demo58 stats listed_files=58", d58.data.stats?.listed_files === 58, `actual=${d58.data.stats?.listed_files}`);
}

const dDefault = await getJson("/api/demo");
check("demo default size=10", dDefault.response.status === 200 && dDefault.data?.papers?.length === 11, `status=${dDefault.response.status} papers=${dDefault.data?.papers?.length}`);

const d12 = await getJson("/api/demo?size=12");
check("demo12 HTTP 400", d12.response.status === 400, `status=${d12.response.status}`);
check(
  "demo12 readable Chinese error",
  typeof d12.data?.error === "string" && /size=10|size=58|演示/.test(d12.data.error),
  d12.data?.error ?? "no error body",
);

const repeats = [];
for (let index = 0; index < 3; index += 1) {
  const round = await getJson("/api/demo?size=10");
  repeats.push({
    status: round.response.status,
    papers: round.data?.papers?.length,
    gaps: round.data?.gaps?.length,
    topics: round.data?.topics?.length,
  });
}
check(
  "3 consecutive demo10 loads stable",
  repeats.every((round) => round.status === 200 && round.papers === 11 && round.gaps === 5 && round.topics === 15),
  JSON.stringify(repeats),
);

console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
