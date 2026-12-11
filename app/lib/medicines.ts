/**
 * Plain code that reads how a medicine is written. Sully is not called here.
 *
 *   keyOf        "Toprol XL", "metoprolol succinate ER", "Lasix" -> the generic name in config/medicines.json
 *   doseOf       strength x amount -> the dose per time ("25 mg" x "2 tablets" = 50 mg)
 *   timesOf      "BID", "twice daily", "q12h" -> "2"; "QHS", "nightly" -> "night"; "every 4 hours as needed" -> prn
 *   formOf       the words that change what the medicine is: ER, XL, SR, DR, chewable, succinate, tartrate
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { FORM_WORDS_SHOWN, formatDose, TIMES_WORDS, timesWords } from "./sig";
export { FORM_WORDS_SHOWN, formatDose, TIMES_WORDS, timesWords };

export type MedicineInfo = { group: string; brands?: string[]; highRisk?: boolean; otc?: boolean };
export type MedicineConfig = {
  fillGapDays: number;
  historyDays: number;
  duplicateGroups: Record<string, string>;
  duplicateTogether: string[][];
  notDuplicate: string[][];
  lowDoseExempt: Record<string, { belowMg: number }>;
  allergyGroups: Record<string, { words: string[]; medicines: string[] }>;
  formEquivalents?: Record<string, Record<string, string>>;
  medicines: Record<string, MedicineInfo>;
};

let cached: MedicineConfig | null = null;
export function medicineConfig(): MedicineConfig {
  if (!cached) cached = JSON.parse(readFileSync(path.join(process.cwd(), "config", "medicines.json"), "utf8")) as MedicineConfig;
  return cached;
}

const FORM_WORDS = /\b(extended[- ]release|delayed[- ]release|immediate[- ]release|sustained[- ]release|er|xr|xl|sr|cr|la|dr|ec|ir|odt|chewable|chew|succinate|tartrate)\b/gi;
const PACK_WORDS = /\b(tablets?|tabs?|capsules?|caps?|hfa|inhaler|inh|mdi|diskus|respimat|pen|flexpen|kwikpen|solostar|vial|injection|inj|solution|suspension|syrup|oral|po|drops?|ophthalmic|cream|ointment|patch|otc|rx|generic|brand)\b/gi;

const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\d+(?:[.,]\d+)?\s*(mg|mcg|g|units?|meq|ml|%|iu)\b(\s*\/\s*(ml|puff|actuation|dose))?/g, " ")
    .replace(FORM_WORDS, " ")
    .replace(PACK_WORDS, " ")
    .replace(/[^a-z0-9\s/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

let index: Array<[string, string]> | null = null;
/** Every name the config knows (generic names, brands, and "glargine" for "insulin glargine"), longest first. */
function names(): Array<[string, string]> {
  if (index) return index;
  const out: Array<[string, string]> = [];
  for (const [key, info] of Object.entries(medicineConfig().medicines)) {
    out.push([key, key]);
    for (const b of info.brands ?? []) out.push([b.toLowerCase(), key]);
    if (key.startsWith("insulin ")) out.push([key.slice(8), key]);
    if (key.includes("-")) out.push([key.replace(/-/g, " "), key], [key.replace(/-/g, "/"), key]);
  }
  index = out.sort((a, b) => b[0].length - a[0].length);
  return index;
}

const word = (n: string) => new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}($|[^a-z])`);

/** The medicine's key: a config name or brand inside the written name, else the generic the extractor gave, else the cleaned name. */
export function keyOf(written: string, generic: string | null): { key: string; known: boolean } {
  const meds = medicineConfig().medicines;
  const tries = [clean(written), generic ? clean(generic) : ""].filter(Boolean);
  for (const t of tries) if (meds[t]) return { key: t, known: true };
  // "Lasix", "Toprol XL", "insulin glargine (Lantus)", "Tylenol Extra Strength".
  const raw = written.toLowerCase();
  for (const t of [...tries, raw]) {
    for (const [n, key] of names()) if (word(n).test(t)) return { key, known: true };
  }
  // An unknown name keeps only its first part: "Vitamins and supplements, names not known" -> "vitamins and supplements".
  const name = clean(written.split(/[,;:]/)[0]) || tries[0] || clean(generic ?? "") || written.toLowerCase().trim();
  return { key: name, known: false };
}

export function infoOf(key: string): MedicineInfo | undefined {
  return medicineConfig().medicines[key];
}

/** "furosemide" -> "Furosemide"; "insulin glargine" -> "Insulin glargine". */
export const displayName = (key: string) => key.replace(/^./, (c) => c.toUpperCase());

// ---------- Dose ----------

const UNIT: Record<string, string> = { mg: "mg", mcg: "mcg", "µg": "mcg", ug: "mcg", g: "mg", gram: "mg", grams: "mg", unit: "units", units: "units", u: "units", iu: "units", meq: "meq", ml: "ml" };
const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, "1/2": 0.5, "½": 0.5 };

/** "25 mg", "1 g", "110 mcg", "100 units/mL" -> a value in mg, mcg, units or mEq. Concentrations (per mL) are not a dose. */
export function amountIn(text: string | null): { value: number; unit: string } | null {
  if (!text) return null;
  // "1,000 mg" is a thousand; "2,5 mg" is two and a half.
  const m = text.toLowerCase().replace(/(\d),(\d{3})\b/g, "$1$2").match(/(\d+(?:[.,]\d+)?)\s*(mg|mcg|µg|ug|grams?|g|units?|u|iu|meq|ml)\b(\s*\/\s*ml)?/);
  if (!m || m[3]) return null;
  const n = Number(m[1].replace(",", "."));
  const unit = UNIT[m[2]] ?? m[2];
  return { value: m[2].startsWith("g") ? n * 1000 : n, unit };
}

/** How many tablets, puffs or capsules: "2 tablets" -> 2, "1-2 tabs" -> 2 (the most), "one" -> 1. */
function countIn(text: string | null): number | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (/\d+(?:\.\d+)?\s*(mg|mcg|g|units?|meq)\b/.test(t)) return null;
  const range = t.match(/(\d+(?:\.\d+)?)\s*(?:-|to|or)\s*(\d+(?:\.\d+)?)/);
  if (range) return Number(range[2]);
  const n = t.match(/(\d+(?:\.\d+)?|½|1\/2)/);
  if (n) return n[1] === "½" || n[1] === "1/2" ? 0.5 : Number(n[1]);
  for (const [w, v] of Object.entries(COUNT_WORDS)) if (new RegExp(`\\b${w.replace("/", "\\/")}\\b`).test(t)) return v;
  return null;
}

/** The dose per time: an amount with its own unit ("30 units", "40 mg"), else the count times the strength. mg-family values are in mg. */
export function doseOf(strength: string | null, amount: string | null): { value: number; unit: string } | null {
  // "6 x 2.5 mg tablets" is 15 mg.
  const times = amount?.toLowerCase().match(/^\s*(\d+(?:\.\d+)?)\s*(?:x|×|times)\s*(.+)$/);
  const each = times ? amountIn(times[2]) : null;
  const own = each ? { value: each.value * Number(times![1]), unit: each.unit } : amountIn(amount);
  const base = own ?? (() => {
    const s = amountIn(strength);
    if (!s) return null;
    const c = countIn(amount);
    return { value: s.value * (c ?? 1), unit: s.unit };
  })();
  if (!base) return null;
  if (base.unit === "mcg") return { value: Number((base.value / 1000).toFixed(4)), unit: "mg" };
  return { value: Number(base.value.toFixed(4)), unit: base.unit };
}

// ---------- How often ----------

/** How often, as a code. prn is separate: "every 4 hours as needed" is prn with times "6". */
const HEADING_WORDS = [/\b(morning|breakfast|am)\b/, /\b(noon|lunch|midday|afternoon)\b/, /\b(evening|dinner|supper|pm)\b/, /\b(bedtime|night|hs)\b/];
const headings = (t: string) => (/\b(and|,|\+|&)\b|,/.test(t) ? HEADING_WORDS.filter((w) => w.test(t)).length : 0);

export function timesOf(text: string | null): { times: string | null; prn: boolean } {
  if (!text) return { times: null, prn: false };
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ")} `;
  const prn = /\b(prn|as needed|if needed|when needed|as required)\b/.test(t);
  let times: string | null = null;
  if (/\b(once (a |per |every )?week|weekly|every week|q ?week|qwk|1x\/week|one day a week)\b/.test(t)) times = "weekly";
  else if (/\b(every other day|qod|alternate days|every 48 hours|q ?48 ?h)\b/.test(t)) times = "qod";
  else if (/\b(q ?4 ?h|every 4 hours|every four hours|q4-6h|q 4-6|every 4 to 6 hours|every 4-6 hours)\b/.test(t)) times = "6";
  else if (/\b(q ?6 ?h|every 6 hours|qid|four times|4 times (a|per) day)\b/.test(t)) times = "4";
  else if (/\b(q ?8 ?h|every 8 hours|tid|three times|3 times (a|per) day)\b/.test(t)) times = "3";
  else if (/\b(q ?12 ?h|every 12 hours|bid|twice|2 times (a|per) day)\b/.test(t)) times = "2";
  // Time-of-day headings: "morning, noon and bedtime" is 3 times, "morning and evening" twice.
  else if (headings(t) >= 2) times = String(headings(t));
  else if (/\b(qhs|hs|at bedtime|bedtime|nightly|every night|at night|qpm|every evening|in the evening)\b/.test(t)) times = "night";
  else if (/\b(daily|once a day|once daily|qd|q ?24 ?h|every morning|qam|each morning|every day|in the morning|once)\b/.test(t)) times = "1";
  // A single time-of-day heading on a patient's list ("MORNING", "with breakfast") is once a day.
  else if (/^\s*(morning|with breakfast|breakfast|am|noon|lunch|with lunch|evening|with dinner|dinner|supper)\s*$/.test(t)) times = "1";
  else if (/\b(with meals|before meals|ac)\b/.test(t)) times = "3";
  return { times, prn };
}

/** Once a day in the morning and once at night are both once a day. */
export const sameTimes = (a: string | null, b: string | null) => !a || !b || a === b || (["1", "night"].includes(a) && ["1", "night"].includes(b));


// ---------- Form ----------

const FORM_CODE: Record<string, string> = {
  "extended release": "er", "extended-release": "er", er: "er", xr: "er", cr: "er", la: "er",
  xl: "xl", sr: "sr", "sustained release": "sr", "sustained-release": "sr",
  "delayed release": "dr", "delayed-release": "dr", dr: "dr", ec: "dr",
  ir: "ir", "immediate release": "ir", "immediate-release": "ir",
  odt: "odt", chewable: "chewable", chew: "chewable",
  succinate: "succinate", tartrate: "tartrate",
};
/** Per medicine: form words that mean the same thing ("Toprol XL" is metoprolol succinate ER). */
const EQUIVALENT: Record<string, Record<string, string>> = {
  metoprolol: { xl: "er", succinate: "er", tartrate: "ir" },
  metformin: { xl: "er" },
  glipizide: { xl: "er" },
  bupropion: {},
};
const BRAND_FORMS: Record<string, string> = { "toprol": "er", "toprol-xl": "er", "glucophage xr": "er", "glumetza": "er", "fortamet": "er", "glucotrol xl": "er", "wellbutrin sr": "sr", "wellbutrin xl": "xl", "oxycontin": "er", "lopressor": "ir" };

/** The release form, as a code: "ir" when nothing says otherwise. Chewable and ODT are kept separately. */
export function formOf(key: string, written: string, strength: string | null): { release: string; other: string[] } {
  const t = `${written} ${strength ?? ""}`.toLowerCase();
  const eq = { ...(medicineConfig().formEquivalents?.[key] ?? {}), ...(EQUIVALENT[key] ?? {}) };
  let release = "ir";
  const other: string[] = [];
  for (const m of t.matchAll(FORM_WORDS)) {
    const code = FORM_CODE[m[1].toLowerCase()] ?? FORM_CODE[m[1].toLowerCase().replace(/\s+/, " ")];
    if (!code) continue;
    const c = eq[code] ?? code;
    if (c === "chewable" || c === "odt") other.push(c);
    else if (c !== "ir" || release === "ir") release = c;
  }
  for (const [b, f] of Object.entries(BRAND_FORMS)) if (new RegExp(`\\b${b}\\b`).test(t)) release = eq[f] ?? f;
  return { release, other: [...new Set(other)] };
}

