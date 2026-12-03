import { NextResponse } from "next/server";
import { loadDemoRun, parseDemoSize } from "@/lib/demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawSize = url.searchParams.get("size");
  const size = rawSize == null ? 10 : parseDemoSize(rawSize);
  if (size == null) {
    return NextResponse.json(
      { error: "演示模式只支持 size=10 或 size=58。" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  try {
    const run = await loadDemoRun(size);
    return NextResponse.json(run, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-Demo-Mode": size === 58 ? "58-file-list-cache" : "10-paper-cache",
      },
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        scope: "demo",
        event: "demo_load_failed",
        size,
        message: error instanceof Error ? error.message : "unknown",
      }),
    );
    return NextResponse.json(
      { error: "演示缓存加载失败，请检查 data/demo-10.json 与 data/demo-58.json。" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
