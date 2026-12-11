import { NextResponse } from "next/server";
import { requireChartAccess } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { toFhirBundle } from "@/lib/fhir";

/** GET /api/charts/[id]/fhir: the reconciled list as a FHIR R4 Bundle of MedicationStatement resources. No Sully call. */
export async function GET(_request: Request, ctx: RouteContext<"/api/charts/[id]/fhir">) {
  const access = await requireChartAccess((await ctx.params).id);
  if (access instanceof NextResponse) return access;
  if (!access.chart.medrec) return errorResponse({ title: "Nothing yet", message: "Reconcile the records first." }, 409);
  return new NextResponse(JSON.stringify(toFhirBundle(access.chart), null, 2), {
    headers: { "content-type": "application/fhir+json", "content-disposition": `attachment; filename="medication-list-${access.chart.id.slice(0, 8)}.json"` },
  });
}
