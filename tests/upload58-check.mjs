// Test-only API checks for 11-100 upload -> demo-58 cache, >100 -> 413.
// Usage: node tests/upload58-check.mjs http://127.0.0.1:3123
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

const profile = {
  direction: "建设管理",
  interests: ["BIM 互操作"],
  data_available: ["项目文档"],
  methods: ["案例研究"],
  advisor_requirements: "偏实证",
  constraints: "一学期",
};

function makeFiles(count) {
  return Array.from({ length: count }, (_, index) => {
    const name = `upload-${String(index + 1).padStart(3, "0")}.pdf`;
    const content = `dummy pdf content ${index + 1}`;
    return { name, size: Buffer.byteLength(content), file: new File([content], name, { type: "application/pdf" }) };
  });
}

async function upload(count) {
  const files = makeFiles(count);
  const form = new FormData();
  form.append("profile", JSON.stringify(profile));
  for (const entry of files) form.append("files", entry.file, entry.name);
  const response = await fetch(`${base}/api/analyze`, { method: "POST", body: form });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data, files };
}

for (const count of [11, 58, 100]) {
  const { response, data, files } = await upload(count);
  const expectedLabel =
    count <= 58 ? "58 篇上传清单 / 缓存结果" : `${count} 篇上传清单 / 缓存结果`;
  check(`${count} files: HTTP 200`, response.status === 200, `status=${response.status}`);
  check(`${count} files: X-Run-Mode=upload-cache`, response.headers.get("x-run-mode") === "upload-cache", response.headers.get("x-run-mode") ?? "none");
  check(`${count} files: mode=demo58`, data?.mode === "demo58", data?.mode);
  check(`${count} files: cache_only=true`, data?.cache_only === true);
  check(`${count} files: parse_live=false`, data?.parse_live === false);
  check(`${count} files: is_demo=true`, data?.is_demo === true);
  check(`${count} files: label=${expectedLabel}`, data?.label === expectedLabel, data?.label);
  check(`${count} files: uploaded list count`, data?.files?.length === count, `actual=${data?.files?.length}`);
  check(
    `${count} files: uploaded names/sizes preserved`,
    data?.files?.every(
      (entry, index) =>
        entry.name === files[index].name && entry.size === files[index].size,
    ),
  );
  check(`${count} files: all rows status=listed`, data?.files?.every((entry) => entry.status === "listed"));
  check(
    `${count} files: stats total/listed/parsed/failed`,
    data?.stats?.total_files === count &&
      data?.stats?.listed_files === count &&
      data?.stats?.parsed_files === 0 &&
      data?.stats?.failed_files === 0,
    JSON.stringify(data?.stats),
  );
  check(`${count} files: cached papers=10`, data?.papers?.length === 10, `actual=${data?.papers?.length}`);
  check(`${count} files: cached evidence=20`, data?.evidence?.length === 20, `actual=${data?.evidence?.length}`);
  check(
    `${count} files: cached evidence all exact`,
    data?.evidence?.every((entry) => entry.validator_result === "exact_match" && entry.page_verified === true),
  );
  check(`${count} files: cached gaps=5`, data?.gaps?.length === 5, `actual=${data?.gaps?.length}`);
  check(`${count} files: cached topics=15`, data?.topics?.length === 15, `actual=${data?.topics?.length}`);
  check(`${count} files: no token/cost usage`, data?.token_usage?.total === 0 && data?.cost_estimate === 0, `${data?.token_usage?.total}/${data?.cost_estimate}`);
  check(`${count} files: model=demo-cache`, data?.model === "demo-cache", data?.model);
  check(`${count} files: status=completed`, data?.status === "completed", data?.status);
}

const over = await upload(101);
check("101 files: HTTP 413", over.response.status === 413, `status=${over.response.status}`);
check("101 files: code=too_many_files", over.data?.code === "too_many_files", over.data?.code);
check("101 files: max_files=100", over.data?.max_files === 100, String(over.data?.max_files));
check(
  "101 files: readable error mentions 100 and 1-10/11-58",
  typeof over.data?.error === "string" && /100/.test(over.data.error) && /1–10|1-10/.test(over.data.error),
  over.data?.error,
);

// 1-10 uploads still require a key; only 11-100 use cache without a key.
const one = await upload(1);
check("1 file without key: HTTP 503", one.response.status === 503, `status=${one.response.status}`);
check("1 file without key: llm_not_configured", one.data?.code === "llm_not_configured", one.data?.code);

console.log(rows.join("\n"));
console.log(`SUMMARY | pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
