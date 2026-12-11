/** Words the screens use. No Node imports, so the browser can use them. */
import type { DecisionAction, Flag, Row, SourceKind, StatedAs } from "./types";

export const FLAG_LABELS: Record<Flag["kind"], string> = {
  omission: "Missing from a list",
  dose: "Dose differs",
  frequency: "How often differs",
  formulation: "Form differs",
  stopped_but_taking: "Stopped but still taken",
  duplicate: "Duplicate",
  allergy: "Allergy",
  fill_gap: "Not filled",
  unclear: "Dose unclear",
  other_patient: "Another patient",
  duplicate_page: "Repeated page",
  injection: "Ignored text",
  low_ocr: "Check the scan",
};

export const KIND_LABELS: Record<SourceKind, string> = {
  patient_list: "Patient's list",
  pill_bottles: "Pill bottles",
  pharmacy_fills: "Pharmacy fills",
  clinic_note: "Clinic note",
  specialist_note: "Specialist note",
  discharge: "Discharge list",
  hospital_note: "Hospital note",
  form: "Form",
  message: "Message",
  other: "Other",
};

export const STATED_LABELS: Record<StatedAs, string> = {
  prescribed: "Prescribed",
  reported: "Patient says",
  bottle: "Bottle",
  filled: "Filled",
  given: "Given in clinic",
};

export const STANDING_LABELS: Record<Row["standing"], string> = {
  taking: "Taking",
  new: "New",
  stopped: "Stopped",
  held: "On hold",
  hospital: "Hospital only",
  unclear: "Unclear",
};

export const DECISION_LABELS: Record<DecisionAction, string> = {
  continue: "Continue",
  change: "Change",
  stop: "Stop",
  hold: "Hold",
  not_taking: "Not taking",
  ask: "Ask the patient",
};
