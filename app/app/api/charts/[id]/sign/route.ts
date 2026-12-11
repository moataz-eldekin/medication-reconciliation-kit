import { NextResponse } from "next/server";
import { requireChartAccess } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { signList } from "@/lib/pipeline";

/** POST /api/charts/[id]/sign: the reviewer signs the reconciled list. Every medicine needs a decision first. */
export async function POST(_request: Request, ctx: RouteContext<"/api/charts/[id]/sign">) {
  const access = await requireChartAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  const rows = access.chart.medrec?.rows.filter((r) => r.standing !== "hospital") ?? [];
  if (!rows.length) return errorResponse({ title: "Nothing to sign", message: "Reconcile the records first." }, 409);
  const left = rows.filter((r) => !r.decision);
  if (left.length) return errorResponse({ title: "Decide every medicine", message: `${left.length} medicine${left.length === 1 ? " has" : "s have"} no decision yet: ${left.slice(0, 5).map((r) => r.name).join(", ")}${left.length > 5 ? " ..." : ""}.` }, 409);
  return NextResponse.json({ chart: await signList(access.chart.id, access.user.name) });
}
