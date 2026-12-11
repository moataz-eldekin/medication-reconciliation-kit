import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PrintBar } from "@/components/chart/PrintBar";
import { LocalDay } from "@/components/LocalDay";
import { canView, requirePageUser } from "@/lib/auth";
import { getClinic } from "@/lib/clinic";
import { longDay } from "@/lib/format";
import { DECISION_LABELS, FLAG_LABELS } from "@/lib/labels";
import { sigOf } from "@/lib/sig";
import { getChart } from "@/lib/store";
import type { Chart, Mention, Row } from "@/lib/types";

/**
 * The reconciled medication list, print-ready (Print, or Save as PDF in the print dialog): each
 * medicine with the reviewer's decision and directions, the discrepancies with M1's notes and the
 * pages they come from, the allergies, and who signed.
 */
export default async function ReconciledListPage({ params }: PageProps<"/transcript/[id]">) {
  await connection();
  const user = await requirePageUser();
  const { id } = await params;
  const chart = await getChart(id);
  if (!chart || !canView(user, chart) || !chart.medrec) notFound();
  const clinic = getClinic();
  const m = chart.medrec;
  const byId = new Map(m.mentions.map((x) => [x.id, x]));
  const notes = new Map(m.notes.map((n) => [n.flagId, n]));
  const rows = m.rows.filter((r) => r.standing !== "hospital");
  const groups: Array<[string, Row[]]> = [
    ["Continue", rows.filter((r) => r.decision?.action === "continue" || r.decision?.action === "change")],
    ["Stop or hold", rows.filter((r) => r.decision?.action === "stop" || r.decision?.action === "hold" || r.decision?.action === "not_taking")],
    ["Ask the patient", rows.filter((r) => r.decision?.action === "ask")],
    ["No decision yet", rows.filter((r) => !r.decision)],
  ];
  const discrepancies = m.flags.filter((f) => !["other_patient", "duplicate_page", "injection", "low_ocr"].includes(f.kind));
  const allergies = [...new Map(m.allergies.map((a) => [a.substance.toLowerCase(), a])).values()];

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-6 px-6 py-10 font-serif print:max-w-none print:px-0 print:py-0">
      <PrintBar text={plainText(chart, groups, byId)} backHref={`/charts/${chart.id}`} />

      <section className="flex flex-col gap-3 font-sans">
        <div className="flex flex-col text-[13px] text-graphite">
          <span className="font-medium text-ink">{clinic.name}</span>
          {[clinic.address, clinic.phone ? `Phone ${clinic.phone}` : null].filter(Boolean).join(" · ")}
        </div>
        <h1 className="text-[28px] font-medium tracking-[-0.02em]">Reconciled medication list</h1>
        <dl className="grid grid-cols-[160px_1fr] gap-y-1 text-[14px]">
          <dt className="text-graphite">Patient</dt>
          <dd>
            {chart.patient.name}
            {chart.patient.dob ? `, born ${longDay(chart.patient.dob)}` : ""}
            {chart.patient.sex ? `, ${chart.patient.sex}` : ""}
          </dd>
          <dt className="text-graphite">Reconciled for</dt>
          <dd>
            {chart.title}, {longDay(chart.reconcileDate)}
          </dd>
          <dt className="text-graphite">Sources</dt>
          <dd>{m.sources.map((s) => `${s.title}${s.date ? ` (${longDay(s.date)})` : ""}`).join("; ")}</dd>
          <dt className="text-graphite">Allergies</dt>
          <dd>{allergies.length ? allergies.map((a) => `${a.substance}${a.reaction ? ` (${a.reaction})` : ""}`).join(", ") : "None written on any page"}</dd>
          <dt className="text-graphite">Signed</dt>
          <dd>
            {chart.signed ? (
              <>
                {chart.signed.by}, <LocalDay iso={chart.signed.at} />
              </>
            ) : (
              "Not signed yet"
            )}
          </dd>
        </dl>
      </section>

      {groups.map(([title, list]) =>
        list.length ? (
          <section key={title} className="flex flex-col gap-2 break-inside-avoid">
            <h2 className="border-b border-ink pb-1 font-sans text-[14px] font-semibold tracking-[0.02em] uppercase">{title}</h2>
            <table className="w-full font-sans text-[14px]">
              <tbody>
                {list.map((r) => (
                  <tr key={r.key} className="border-b border-fog align-top">
                    <td className="w-[30%] py-1.5 pr-3 font-medium">{r.name}</td>
                    <td className="py-1.5 pr-3">{directions(r, byId)}</td>
                    <td className="w-[28%] py-1.5 text-graphite">
                      {r.decision ? DECISION_LABELS[r.decision.action] : ""}
                      {r.decision?.note ? `. ${r.decision.note}` : ""}
                      {r.flags.length ? ` (${r.flags.join(", ")})` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null,
      )}

      {discrepancies.length ? (
        <section className="flex flex-col gap-3 border-t border-ink pt-4 font-sans text-[13px]">
          <h2 className="text-[14px] font-semibold tracking-[0.02em] uppercase">Discrepancies found</h2>
          {discrepancies.map((f) => {
            const n = notes.get(f.id);
            return (
              <div key={f.id} className="flex flex-col gap-0.5 break-inside-avoid">
                <p>
                  <span className="font-semibold">
                    {f.id} {FLAG_LABELS[f.kind]}:
                  </span>{" "}
                  {f.text} ({f.pages.length === 1 ? "p." : "pp."} {f.pages.join(", ")})
                </p>
                {n?.sentences.length ? <p className="text-graphite">{n.sentences.map((s) => s.text).join(" ")}</p> : null}
                {n?.ask ? <p className="text-graphite">Ask: {n.ask}</p> : null}
              </div>
            );
          })}
        </section>
      ) : null}

      <footer className="border-t border-fog pt-3 font-sans text-[12px] text-graphite">
        Prepared with Sully. Text to JSON read the medicines on every page; plain code compared the sources and found the discrepancies; Sully M1 wrote the notes, which plain code checked. The reviewer made every decision. Check the source pages before you act. Not medical advice.
      </footer>
    </div>
  );
}

function directions(r: Row, byId: Map<string, Mention>): string {
  if (r.decision?.sig) return r.decision.sig;
  const x = byId.get(r.prescribed ?? r.patient ?? r.mentions[r.mentions.length - 1]);
  return x ? sigOf(x) : "";
}

function plainText(chart: Chart, groups: Array<[string, Row[]]>, byId: Map<string, Mention>): string {
  const out = [`Reconciled medication list: ${chart.patient.name}`, `${chart.title}, ${longDay(chart.reconcileDate)}`, chart.signed ? `Signed by ${chart.signed.by}` : "Not signed yet", ""];
  for (const [title, list] of groups) {
    if (!list.length) continue;
    out.push(title.toUpperCase());
    for (const r of list) out.push(`- ${r.name}: ${directions(r, byId)}${r.decision ? ` (${DECISION_LABELS[r.decision.action]}${r.decision.note ? `. ${r.decision.note}` : ""})` : ""}`);
    out.push("");
  }
  return out.join("\n").trim();
}
