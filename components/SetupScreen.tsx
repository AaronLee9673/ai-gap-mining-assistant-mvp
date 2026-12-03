"use client";

import { useRef, useState } from "react";
import type { ResearchProfile } from "@/lib/schema";

export interface ProfileInput {
  direction: string;
  interests: string[];
  data_available: string[];
  methods: string[];
  advisor_requirements: string;
  constraints: string;
}

interface SetupScreenProps {
  initialProfile: ResearchProfile | null;
  onSave: (profile: ProfileInput) => void;
}

const DIRECTION_SUGGESTIONS = [
  "建设管理",
  "智能建造",
  "工程项目管理",
  "建筑经济",
  "可持续建设",
];

const INTEREST_SUGGESTIONS = [
  "BIM 互操作",
  "数字孪生",
  "项目治理",
  "绿色建筑",
  "ESG",
  "劳动力韧性",
  "产值研究",
];

const DATA_OPTIONS = ["项目文档", "公开数据", "自采问卷", "自采访谈", "暂无"];
const METHOD_OPTIONS = [
  "案例研究",
  "问卷",
  "访谈",
  "实验",
  "文本分析",
  "定量/面板",
  "混合方法",
  "仿真",
  "质性编码",
];

const SAMPLE_PROFILE: ProfileInput = {
  direction: "建设管理（智能建造与项目管理）",
  interests: ["BIM 互操作", "数字孪生", "项目治理"],
  data_available: ["项目文档", "自采访谈"],
  methods: ["案例研究", "问卷"],
  advisor_requirements: "偏实证，最好有案例或项目数据；选题要能在 1 学期内完成。",
  constraints: "一学期；可接触 2–3 个在建项目；需符合研究伦理。",
};

function splitInterests(value: string): string[] {
  return value
    .split(/[,，、;；\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export default function SetupScreen({ initialProfile, onSave }: SetupScreenProps) {
  const [direction, setDirection] = useState(initialProfile?.direction ?? "");
  const [interests, setInterests] = useState(initialProfile?.interests.join("，") ?? "");
  const [data, setData] = useState<string[]>(
    initialProfile?.data_available.filter((entry) => entry !== "未知") ?? [],
  );
  const [methods, setMethods] = useState<string[]>(
    initialProfile?.methods.filter((entry) => entry !== "未知") ?? [],
  );
  const extraMethodInitial =
    initialProfile?.methods.find((entry) => !METHOD_OPTIONS.includes(entry) && entry !== "未知") ??
    "";
  const [otherMethod, setOtherMethod] = useState(extraMethodInitial);
  const [advisor, setAdvisor] = useState(initialProfile?.advisor_requirements ?? "");
  const [constraints, setConstraints] = useState(initialProfile?.constraints ?? "");
  const [error, setError] = useState("");
  const directionRef = useRef<HTMLInputElement>(null);
  const interestRef = useRef<HTMLInputElement>(null);

  function toggleData(value: string) {
    setData((previous) =>
      previous.includes(value) ? previous.filter((entry) => entry !== value) : [...previous, value],
    );
  }

  function toggleMethod(value: string) {
    setMethods((previous) =>
      previous.includes(value)
        ? previous.filter((entry) => entry !== value)
        : [...previous, value],
    );
  }

  function addInterest(value: string) {
    const current = splitInterests(interests);
    if (!current.includes(value)) setInterests([...current, value].join("，"));
    interestRef.current?.focus();
  }

  function fillSample() {
    setDirection(SAMPLE_PROFILE.direction);
    setInterests(SAMPLE_PROFILE.interests.join("，"));
    setData(SAMPLE_PROFILE.data_available);
    setMethods(SAMPLE_PROFILE.methods);
    setOtherMethod("");
    setAdvisor(SAMPLE_PROFILE.advisor_requirements);
    setConstraints(SAMPLE_PROFILE.constraints);
    setError("");
  }

  function submit() {
    const normalizedDirection = direction.trim();
    const normalizedInterests = splitInterests(interests);
    if (!normalizedDirection || !normalizedInterests.length) {
      setError("方向与兴趣关键词为必填项；数据、方法、导师要求可以留空并记为“未知”。");
      if (!normalizedDirection) directionRef.current?.focus();
      else interestRef.current?.focus();
      return;
    }
    if (normalizedDirection.length > 500 || normalizedInterests.some((entry) => entry.length > 500)) {
      setError("单项内容不能超过 500 字。");
      return;
    }
    setError("");
    const finalMethods = [...methods];
    const custom = otherMethod.trim();
    if (custom && !finalMethods.includes(custom)) finalMethods.push(custom);
    onSave({
      direction: normalizedDirection,
      interests: normalizedInterests,
      data_available: data.length ? data : ["未知"],
      methods: finalMethods.length ? finalMethods : ["未知"],
      advisor_requirements: advisor.trim() || "未知",
      constraints: constraints.trim() || "未知",
    });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit();
  }

  return (
    <>
      <section className="grid-2 setup-grid">
        <div className="card">
          <div className="eyebrow">步骤 1 / 3</div>
          <h1>先让工具认识你</h1>
          <p className="lede">
            用最少的信息告诉工具：你关心什么、手上有什么数据、会什么方法。方向与兴趣必填；其余可以留空并记为“未知”。
          </p>
          <div className="spacer-16" />
          <form id="profile-form" onSubmit={handleSubmit} noValidate>
            <div className="stack">
              <label className="field">
                <span>
                  方向 / 学科 <span className="req">必填</span>
                </span>
                <input
                  ref={directionRef}
                  type="text"
                  value={direction}
                  maxLength={500}
                  onChange={(event) => setDirection(event.target.value)}
                  placeholder="例：建设管理（智能建造与项目管理）"
                  autoComplete="off"
                />
                <div className="suggest-row">
                  <span className="suggest-label">建议：</span>
                  {DIRECTION_SUGGESTIONS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className="chip-btn"
                      onClick={() => setDirection(value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </label>

              <label className="field">
                <span>
                  兴趣关键词 <span className="req">必填</span>
                </span>
                <input
                  ref={interestRef}
                  type="text"
                  value={interests}
                  maxLength={500}
                  onChange={(event) => setInterests(event.target.value)}
                  placeholder="用逗号分隔，例：BIM 互操作，数字孪生"
                  autoComplete="off"
                />
                <span className="help">这些词会影响缺口排序与选题可行性。</span>
                <div className="suggest-row">
                  <span className="suggest-label">建议：</span>
                  {INTEREST_SUGGESTIONS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className="chip-btn"
                      onClick={() => addInterest(value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </label>

              <fieldset className="fieldset">
                <legend>
                  可用数据 <span className="help">（可不选，视为未知）</span>
                </legend>
                <div className="chips">
                  {DATA_OPTIONS.map((value) => (
                    <label className="chip-check" key={value}>
                      <input
                        type="checkbox"
                        checked={data.includes(value)}
                        onChange={() => toggleData(value)}
                      />
                      {value}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="fieldset">
                <legend>
                  擅长方法 <span className="help">（可不选，视为未知）</span>
                </legend>
                <div className="chips">
                  {METHOD_OPTIONS.map((value) => (
                    <label className="chip-check" key={value}>
                      <input
                        type="checkbox"
                        checked={methods.includes(value)}
                        onChange={() => toggleMethod(value)}
                      />
                      {value}
                    </label>
                  ))}
                </div>
                <label className="field field-tight">
                  其他方法 <span className="help">（可自行填写）</span>
                  <input
                    type="text"
                    value={otherMethod}
                    maxLength={500}
                    onChange={(event) => setOtherMethod(event.target.value)}
                    placeholder="例：社会网络分析、田野调查、元分析"
                  />
                </label>
                <p className="help">
                  数据 = 你手上能拿到的材料；方法 = 你准备采用的研究设计。两者都可留空，工具会标为“未知”，而不是编造。
                </p>
              </fieldset>

              <label className="field">
                导师要求 <span className="help">（可选）</span>
                <textarea
                  value={advisor}
                  maxLength={500}
                  onChange={(event) => setAdvisor(event.target.value)}
                  placeholder="例：偏实证，最好有案例数据；一学期内完成。"
                />
              </label>

              <label className="field">
                时间 / 伦理约束 <span className="help">（可选）</span>
                <textarea
                  value={constraints}
                  maxLength={500}
                  onChange={(event) => setConstraints(event.target.value)}
                  placeholder="例：一学期；需通过伦理审查；可接触 2–3 个项目。"
                />
              </label>

              <div className="error-text" role="alert" aria-live="polite">
                {error}
              </div>
            </div>

            <div className="form-actions">
              <button type="button" className="btn secondary" onClick={fillSample}>
                使用示例画像
              </button>
              <button type="submit" className="btn primary">
                下一步：上传文献
              </button>
            </div>
          </form>
        </div>

        <aside className="card soft">
          <h2>这一步为什么重要？</h2>
          <ul className="side-list">
            <li>缺口排序会参考你的兴趣与数据条件，并展示证据、画像、可行性三因子。</li>
            <li>选题可行性会判断：数据能否拿到、方法是否匹配、时间是否够、导师要求是否满足。</li>
            <li>“未知”是允许的；工具会把它标成待确认，而不是编造。</li>
            <li>本 MVP 不落盘保存上传文件；刷新、关闭或重置后会话数据清空。</li>
          </ul>
          <div className="spacer-14" />
          <div className="note">
            方向 / 兴趣必填；数据 / 方法 / 导师可留空，自动记为“未知”。本页不会上传任何内容。
          </div>
          <details className="info-box">
            <summary>第三方 API 与隐私披露</summary>
            <p>
              真实分析时，文献片段会发送至第三方 LLM API；是否用于训练以供应商条款为准。请勿上传涉密、未授权或未发表的敏感文献。
            </p>
            <p>演示模式使用本地缓存，不调用 LLM，也不需要 API Key。</p>
          </details>
        </aside>
      </section>

      <div className="setup-fixed-actions">
        <button type="button" className="btn secondary" onClick={fillSample}>
          使用示例画像
        </button>
        <button type="submit" form="profile-form" className="btn primary">
          下一步：上传文献
        </button>
      </div>
    </>
  );
}
