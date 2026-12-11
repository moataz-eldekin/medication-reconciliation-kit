import { NextResponse } from "next/server";
import { requireChartAccess } from "@/lib/auth";
import { errorResponse, readJsonBody } from "@/lib/http";
import { setDecision } from "@/lib/pipeline";
import type { DecisionAction } from "@/lib/types";

const ACTIONS: DecisionAction[] = ["continue", "change", "stop", "hold", "not_taking", "ask"];

/**
 * PUT /api/charts/[id]/rows/[key]: the reviewer's decision on one medicine.
 *   {action, sig?, note?}   action is continue, change, stop, hold, not_taking or ask
 * DELETE clears it. Any change clears the sign-off. Owner only. No Sully call.
 */
export async function PUT(request: Request, ctx: RouteContext<"/api/charts/[id]/rows/[key]">) {
  const { id, key } = await ctx.params;
  const access = await requireChartAccess(id, true);
  if (access instanceof NextResponse) return access;
  const row = access.chart.medrec?.rows.find((r) => r.key === decodeURIComponent(key));
  if (!row) return errorResponse({ title: "Not found", message: "That medicine is not on this list." }, 404);
  const body = await readJsonBody(request);
  const action = String(body?.action ?? "") as DecisionAction;
  if (!ACTIONS.includes(action)) return errorResponse({ title: "Pick a decision", message: "Choose continue, change, stop, hold, not taking or ask." });
  const sig = String(body?.sig ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const note = String(body?.note ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
  if (action === "change" && !sig) return errorResponse({ title: "Add the new dose", message: "Write the dose and directions to keep." });
  const chart = await setDecision(id, row.key, { action, sig, note, by: access.user.name });
  return NextResponse.json({ chart });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/charts/[id]/rows/[key]">) {
  const { id, key } = await ctx.params;
  const access = await requireChartAccess(id, true);
  if (access instanceof NextResponse) return access;
  const chart = await setDecision(id, decodeURIComponent(key), null);
  return NextResponse.json({ chart });
}
