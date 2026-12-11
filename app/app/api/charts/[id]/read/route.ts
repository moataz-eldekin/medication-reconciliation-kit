import { after, NextResponse } from "next/server";
import { requireChartAccess } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { claimRead, runRead } from "@/lib/pipeline";
import { getChart } from "@/lib/store";

export const maxDuration = 300;

/**
 * POST /api/charts/[id]/read: reconcile. Text to JSON reads the pages (once per chunk, cached), plain
 * code compares the sources and finds the discrepancies, M1 writes a note on each. Returns at once; the
 * page polls GET /api/charts/[id].
 * Owner only. A second request while one is running gets 409.
 */
export async function POST(_request: Request, ctx: RouteContext<"/api/charts/[id]/read">) {
  const access = await requireChartAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  if (!(await claimRead(access.chart.id))) return errorResponse({ title: "Already running", message: "These records are already being reconciled." }, 409);
  after(() => runRead(access.chart.id));
  return NextResponse.json({ chart: await getChart(access.chart.id) });
}
