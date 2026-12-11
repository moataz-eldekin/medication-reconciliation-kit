/**
 * The reconciled list as a FHIR R4 Bundle: one MedicationStatement per medicine with a decision
 * (continue, change, stop, hold, not taking), with the reviewer's dose and directions. Rows still to
 * ask about are "unknown". Plain code, no Sully call.
 */
import { sigOf } from "./medrec";
import type { Chart, DecisionAction } from "./types";

const STATUS: Record<DecisionAction, string> = { continue: "active", change: "active", stop: "stopped", hold: "on-hold", not_taking: "not-taken", ask: "unknown" };

export function toFhirBundle(chart: Chart) {
  const m = chart.medrec!;
  const byId = new Map(m.mentions.map((x) => [x.id, x]));
  const patientRef = `urn:uuid:patient-${chart.id}`;
  const entries = m.rows
    .filter((r) => r.standing !== "hospital")
    .map((r) => {
      const d = r.decision;
      const shown = byId.get(r.prescribed ?? r.patient ?? r.mentions[r.mentions.length - 1]);
      const text = d?.sig || (shown ? sigOf(shown) : "");
      return {
        fullUrl: `urn:uuid:medstatement-${chart.id}-${r.key.replace(/[^a-z0-9]+/g, "-")}`,
        resource: {
          resourceType: "MedicationStatement",
          status: d ? STATUS[d.action] : "unknown",
          medicationCodeableConcept: { text: r.name },
          subject: { reference: patientRef, display: chart.patient.name },
          effectiveDateTime: chart.reconcileDate,
          dateAsserted: chart.signed?.at ?? d?.at ?? chart.medrec!.at,
          informationSource: d ? { display: d.by } : undefined,
          dosage: text ? [{ text }] : undefined,
          note: [d?.note ? { text: d.note } : null, !d ? { text: "No decision yet." } : null, ...r.flags.map((id) => m.flags.find((f) => f.id === id)).filter(Boolean).map((f) => ({ text: `${f!.id}: ${f!.text}` }))].filter(Boolean),
        },
      };
    });
  return {
    resourceType: "Bundle",
    type: "collection",
    timestamp: new Date().toISOString(),
    entry: [
      { fullUrl: patientRef, resource: { resourceType: "Patient", name: [{ text: chart.patient.name }], birthDate: chart.patient.dob, gender: chart.patient.sex === "female" || chart.patient.sex === "male" ? chart.patient.sex : undefined } },
      ...entries,
    ],
  };
}
