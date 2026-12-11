/**
 * Step 3: plain code turns what Text to JSON read into the reconciliation. No model here.
 *
 *   pages     each page's header; pages about another patient are excluded
 *   sources   pages that belong together (one discharge list, one fill history) become one source
 *   mentions  every medicine written on every page, with its dose per time, how often and form worked out
 *   rows      one row per medicine across every source, with the prescribed version (the latest
 *             prescriber's) and the patient's version (their list or bottles, else the latest fill)
 *   flags     every discrepancy: omission, dose, frequency, formulation, stopped but taking, duplicate,
 *             allergy, fill gap, unclear; and every problem page
 *
 * The app never decides which version is right. It shows both, with their pages, and the reviewer decides.
 */
import { addDays, daysBetween } from "./dates";
import { INJECTION, chartDob, samePatient } from "./facts";
import { longDay } from "./format";
import { FLAG_LABELS } from "./labels";
import { sigOf } from "./sig";
import { displayName, doseOf, formOf, infoOf, keyOf, medicineConfig, sameTimes, timesOf } from "./medicines";
export { FLAG_LABELS, sigOf };
import { findQuote } from "./quote";
import { LOW_OCR_CONFIDENCE } from "./config";
import type { Allergy, Chart, DiscrepancyKind, Flag, Mention, MentionStatus, Page, PageHeader, Row, Source, SourceKind, StatedAs } from "./types";

const KINDS: SourceKind[] = ["patient_list", "pill_bottles", "pharmacy_fills", "clinic_note", "specialist_note", "discharge", "hospital_note", "form", "message", "other"];
const STATED: StatedAs[] = ["prescribed", "reported", "bottle", "filled", "given"];
const STATUSES: MentionStatus[] = ["taking", "started", "changed", "stopped", "held", "not_taking", "completed"];
const PLACEHOLDER = /^(n\/?a|none|unknown|not (stated|specified|documented|reported)|null|-+|\?)$/i;

function s(v: unknown, max = 240): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return !t || PLACEHOLDER.test(t) ? null : t.slice(0, max);
}
function day(v: unknown, latest: string): string | null {
  const m = s(v, 40)?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = `${m[1]}-${m[2]}-${m[3]}`;
  return Number.isFinite(Date.parse(`${d}T00:00:00Z`)) && d <= latest ? d : null;
}
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null) : []);
const oneOf = <T extends string>(v: unknown, options: readonly T[]): T | null => (options.includes(v as T) ? (v as T) : null);

/** The ways a date is written, to check a date is on its page. */
function dateForms(iso: string): string[] {
  const [y, m, d] = iso.split("-").map(Number);
  const mm = String(m).padStart(2, "0");
  const dd = String(d).padStart(2, "0");
  const month = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"][m - 1];
  return [iso, `${m}/${d}/${y}`, `${mm}/${dd}/${y}`, `${m}/${d}/${String(y).slice(2)}`, `${mm}/${dd}/${String(y).slice(2)}`, `${month} ${d}`, `${month.slice(0, 3)} ${d}`, `${month.slice(0, 3)}. ${d}`, `${m}/${d}`, `${mm}/${dd}`];
}
const onPage = (iso: string, text: string) => dateForms(iso).some((f) => text.toLowerCase().includes(f));

export const PATIENT_SIDE: StatedAs[] = ["reported", "bottle"];
const ACTIVE: MentionStatus[] = ["taking", "started", "changed"];
const KIND_WORDS: Record<SourceKind, string> = {
  patient_list: "the patient's list",
  pill_bottles: "the bottles",
  pharmacy_fills: "the pharmacy fill history",
  clinic_note: "the clinic note",
  specialist_note: "the specialist note",
  discharge: "the discharge list",
  hospital_note: "the hospital note",
  form: "the medication form",
  message: "the message",
  other: "the record",
};

export type Built = { pages: Page[]; sources: Source[]; mentions: Mention[]; allergies: Allergy[]; injectionPages: number[] };

/** From each chunk's raw Text to JSON output to pages, sources, mentions and allergies. */
/** The page's lines that name a medicine by the first word of how it was written ("LISINOPRIL 20 MG" -> "lisinopril"). */
function linesNaming(page: string, written: string): string[] {
  const word = written.toLowerCase().match(/[a-z]{4,}/)?.[0];
  if (!word) return [];
  return page.toLowerCase().split("\n").filter((l) => l.includes(word));
}

export function buildMentions(chart: Pick<Chart, "patient" | "pages" | "reconcileDate">, chunks: Array<{ pages: number[]; raw: unknown }>): Built {
  const R = chart.reconcileDate;
  const text = new Map(chart.pages.map((p) => [p.n, p.text]));
  const headers = new Map<number, PageHeader>();
  for (const c of chunks) {
    for (const h of arr((c.raw as { pages?: unknown })?.pages)) {
      const n = typeof h.page === "number" ? h.page : Number(h.page);
      if (!c.pages.includes(n)) continue;
      const date = day(h.date_of_service, R);
      headers.set(n, {
        patientName: s(h.patient_name, 120),
        dob: day(h.dob, R),
        docType: s(h.document_type, 120),
        // A date of service must be written on the page.
        date: date && onPage(date, text.get(n) ?? "") ? date : null,
        kind: oneOf(h.source_kind, KINDS) ?? "other",
        author: s(h.author, 120),
        facility: s(h.facility, 160),
      });
    }
  }
  const dob = chartDob(chart.patient, headers);
  const patient = { ...chart.patient, dob };
  const pages: Page[] = chart.pages.map((p) => {
    const header = headers.get(p.n) ?? p.header;
    if (p.status === "duplicate" || p.status === "blank") return { ...p, header };
    const match = samePatient(patient, header);
    return match.ok ? { ...p, header, status: "ok", note: undefined } : { ...p, header, status: "other_patient", note: `This page is about another patient (${match.why}). Excluded: none of its medicines are used.` };
  });
  const usable = new Set(pages.filter((p) => p.status === "ok").map((p) => p.n));
  const injectionPages = pages.filter((p) => p.status === "ok" && INJECTION.test(p.text)).map((p) => p.n);

  // Sources: pages in a row with the same kind, date and facility are one document.
  const sources: Source[] = [];
  const sourceOf = new Map<number, string>();
  for (const p of pages.filter((x) => x.status === "ok")) {
    const h = p.header;
    const kind = (h?.kind as SourceKind | undefined) ?? "other";
    const last = sources[sources.length - 1];
    const prev = last ? pages.find((x) => x.n === last.pages[last.pages.length - 1]) : undefined;
    const same = last && prev && prev.n === p.n - 1 && last.kind === kind && (h?.date ?? last.date) === last.date && (!h?.facility || !last.facility || h.facility === last.facility);
    if (same) {
      last.pages.push(p.n);
      last.date ??= h?.date ?? null;
    } else {
      sources.push({ id: `S${sources.length + 1}`, kind, title: h?.docType ?? KIND_WORDS[kind], date: h?.date ?? null, author: h?.author ?? null, facility: h?.facility ?? null, pages: [p.n] });
    }
    sourceOf.set(p.n, sources[sources.length - 1].id);
  }
  const sourceById = new Map(sources.map((x) => [x.id, x]));

  const locate = (quote: string | null, page: number, chunkPages: number[]) => {
    if (!quote) return { page, found: false };
    if (findQuote(text.get(page) ?? "", quote)) return { page, found: true };
    for (const n of chunkPages) if (n !== page && findQuote(text.get(n) ?? "", quote)) return { page: n, found: true };
    return { page, found: false };
  };

  const mentions: Mention[] = [];
  const seen = new Set<string>();
  for (const c of chunks) {
    for (const x of arr((c.raw as { medicines?: unknown })?.medicines)) {
      const written = s(x.name, 160);
      const cited = typeof x.page === "number" ? x.page : Number(x.page);
      if (!written || !c.pages.includes(cited)) continue;
      const quote = s(x.quote, 300);
      if (INJECTION.test(`${written} ${quote ?? ""}`)) continue;
      const at = locate(quote, cited, c.pages);
      if (!usable.has(at.page)) continue;
      const strength = s(x.strength, 60);
      const amount = s(x.amount, 60);
      const frequency = s(x.frequency, 120);
      const { key, known } = keyOf(written, s(x.generic, 80));
      // The page decides how a medicine is stated: a fill history lists fills, a bottle review lists
      // bottles, the patient's own list is what they report, even when a line names the prescriber.
      const pageKind = pages.find((p) => p.n === at.page)?.header?.kind;
      const asRead = oneOf(x.stated_as, STATED) ?? "prescribed";
      const stated: StatedAs = pageKind === "pharmacy_fills" ? "filled" : pageKind === "pill_bottles" ? "bottle" : pageKind === "patient_list" && asRead === "prescribed" ? "reported" : asRead;
      // On a fill history, a line with no days supply and no quantity is a direction on file or a
      // prescription the pharmacy received but did not fill: not a fill.
      if (stated === "filled" && x.days_supply == null && !s(x.quantity, 40)) continue;
      const readStatus = oneOf(x.status, STATUSES) ?? "taking";
      const status: MentionStatus = stated === "filled" && readStatus !== "stopped" ? "taking" : readStatus;
      // Grounding: when the lines on this page that name the medicine state how often, the extracted
      // frequency must agree with one of them ("twice daily" pulled from the next row is dropped).
      const named = linesNaming(text.get(at.page) ?? "", written);
      // Every clause counts: "furosemide 40 mg BID, metoprolol succinate ER 50 mg daily" states both.
      const onLines = named.flatMap((l) => l.split(/[.;|]|,(?!\d{3})/)).map((c) => timesOf(c).times).filter((v): v is string => Boolean(v));
      const read = timesOf(frequency);
      const grounded = !read.times || !onLines.length || onLines.some((v) => sameTimes(v, read.times));
      const t = grounded ? read : { times: null, prn: read.prn };
      const form = formOf(key, `${written} ${quote ?? ""}`.slice(0, 200), strength);
      const pageDate = pages.find((p) => p.n === at.page)?.header?.date ?? null;
      const given = day(x.date, R);
      // A fill, stop or start date must be written on the page; a patient's undated list speaks for the reconcile day.
      const date = (given && onPage(given, text.get(at.page) ?? "") ? given : null) ?? pageDate ?? (PATIENT_SIDE.includes(stated) ? R : null);
      const sig = `${at.page}|${key}|${stated}|${status}|${strength ?? ""}|${amount ?? ""}|${frequency ?? ""}|${date ?? ""}|${written.toLowerCase()}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      const days = typeof x.days_supply === "number" && x.days_supply > 0 && x.days_supply < 400 ? Math.round(x.days_supply) : null;
      mentions.push({
        id: "",
        page: at.page,
        source: sourceOf.get(at.page) ?? "S0",
        stated,
        status,
        written,
        key,
        known,
        strength,
        amount,
        frequency: grounded ? frequency : null,
        route: s(x.route, 40),
        // "REDUCE to 200 mg daily" on a change with no dose column: the new dose is in the reason.
        perDose: doseOf(strength, amount) ?? (status === "changed" || status === "started" ? doseOf(newDoseIn(s(x.reason, 300)), null) : null),
        times: t.times,
        prn: t.prn || x.prn === true,
        form: form.release === "ir" ? form.other : [form.release, ...form.other],
        date,
        daysSupply: stated === "filled" ? days : null,
        quantity: stated === "filled" ? s(x.quantity, 40) : null,
        prescriber: s(x.prescriber, 80),
        reason: s(x.reason, 240),
        quote,
        found: at.found,
      });
    }
  }
  mentions.sort((a, b) => a.page - b.page);
  mentions.forEach((m, i) => (m.id = `M${i + 1}`));

  const groups = medicineConfig().allergyGroups;
  const allergies: Allergy[] = [];
  for (const c of chunks) {
    for (const x of arr((c.raw as { allergies?: unknown })?.allergies)) {
      const substance = s(x.substance, 80);
      const cited = typeof x.page === "number" ? x.page : Number(x.page);
      if (!substance || !c.pages.includes(cited) || /^(none|nkda|nka|no known)/i.test(substance)) continue;
      const quote = s(x.quote, 200);
      const at = locate(quote, cited, c.pages);
      if (!usable.has(at.page)) continue;
      const low = substance.toLowerCase();
      const g = Object.entries(groups).filter(([, v]) => v.words.some((w) => new RegExp(`\\b${w}`).test(low))).map(([k]) => k);
      if (allergies.some((a) => a.page === at.page && a.substance.toLowerCase() === low)) continue;
      allergies.push({ id: `A${allergies.length + 1}`, substance, reaction: s(x.reaction, 80), page: at.page, quote, found: at.found, groups: g });
    }
  }
  void sourceById;
  return { pages, sources, mentions, allergies, injectionPages };
}

// ---------- Rows and flags ----------

const byDate = (a: Mention, b: Mention) => (a.date ?? "0000").localeCompare(b.date ?? "0000") || a.page - b.page;
const latest = (ms: Mention[]) => [...ms].sort(byDate).pop();

/** "the discharge list (p. 2, Sep 3, 2026)". */
function where(m: Mention, sources: Map<string, Source>): string {
  const src = sources.get(m.source);
  const kind = src ? KIND_WORDS[src.kind] : "the record";
  const name = m.stated === "filled" ? "a pharmacy fill" : m.stated === "bottle" ? "a bottle" : kind;
  return `${name} (p. ${m.page}${m.date ? `, ${longDay(m.date)}` : ""})`;
}
type Draft = Omit<Flag, "id">;

/** Compares two versions of one medicine. Returns the kind that matters most, and what differs. */
/** "reduce to 200 mg daily (was 400 mg)" -> "200 mg". Null when the text names no new dose. */
function newDoseIn(text: string | null): string | null {
  const m = text?.toLowerCase().match(/\b(?:to|now)\s+(\d+(?:\.\d+)?\s*(?:mg|mcg|units?|g)\b)/);
  return m ? m[1] : null;
}

function compare(a: Mention, b: Mention): { kind: DiscrepancyKind; what: string[] } | null {
  const what: string[] = [];
  // A release form counts only when both versions state one: "omeprazole 20 mg" and "omeprazole DR 20 mg" agree.
  const relA = a.form.find((f) => !["chewable", "odt"].includes(f));
  const relB = b.form.find((f) => !["chewable", "odt"].includes(f));
  const form = Boolean(relA && relB && relA !== relB);
  const dose = Boolean(a.perDose && b.perDose && (a.perDose.unit !== b.perDose.unit ? false : Math.abs(a.perDose.value - b.perDose.value) > 1e-6));
  // As needed vs scheduled counts only when both versions state a dose ("Humalog as needed" alone is not enough).
  const amountSaid = (m: Mention) => Boolean(m.perDose || (m.amount && /\d/.test(m.amount)));
  const often = !sameTimes(a.times, b.times) || (a.prn !== b.prn && amountSaid(a) && amountSaid(b) && Boolean(a.times || a.prn) && Boolean(b.times || b.prn));
  if (form) what.push("form");
  if (dose) what.push("dose");
  if (often) what.push("how often");
  if (!what.length) return null;
  // Weekly or every other day against daily is the error that matters most (methotrexate), even when the dose differs too.
  const schedule = often && [a.times, b.times].some((t) => t === "weekly" || t === "qod") && a.times !== b.times && Boolean(a.times && b.times);
  return { kind: form ? "formulation" : schedule ? "frequency" : dose ? "dose" : "frequency", what };
}

export type Reconciled = { rows: Row[]; flags: Flag[] };

const ACTIONS: MentionStatus[] = ["started", "changed", "stopped", "held"];
const STALE_LIST_DAYS = 60;

/** When a short course ends: "for 5 days", "x 10 days", "then stop" with a fill of 14 days or less. Else null. */
function endOfCourse(p: Mention | undefined, fills: Mention[]): string | null {
  const text = `${p?.frequency ?? ""} ${p?.reason ?? ""} ${p?.quote ?? ""}`.toLowerCase();
  const said = text.match(/\b(?:for|x|times)\s*(\d{1,2})\s*(?:more\s*)?days?\b|\b(\d{1,2})[- ]day course\b/);
  if (p?.date && said) {
    const n = Number(said[1] ?? said[2]);
    if (n > 0 && n <= 21) return addDays(p.date, n);
  }
  const fill = [...fills].sort(byDate).pop();
  if (fill?.date && fill.daysSupply && fills.every((f) => f.daysSupply && f.daysSupply <= 14) && (!p || /then stop|course|until gone|until finished/.test(text) || (p.date ?? "") <= fill.date)) return addDays(fill.date, fill.daysSupply);
  return null;
}

export function reconcile(built: Built, reconcileDate: string): Reconciled {
  const cfg = medicineConfig();
  const R = reconcileDate;
  const sources = new Map(built.sources.map((x) => [x.id, x]));
  const byKey = new Map<string, Mention[]>();
  for (const m of built.mentions) byKey.set(m.key, [...(byKey.get(m.key) ?? []), m]);
  // Sources that list everything the patient takes: their list or the bottles they brought.
  const patientLists = built.sources.filter((x) => x.kind === "patient_list" || x.kind === "pill_bottles");
  const listDate = (x: Source) => x.date ?? R;

  const rows: Row[] = [];
  const drafts: Draft[] = [];
  const flag = (kind: DiscrepancyKind, row: Row, ms: Mention[], text: string, high = false) =>
    drafts.push({ kind, severity: high || row.highRisk ? "high" : row.otc ? "low" : "medium", text, rows: [row.key], mentions: [...new Set(ms.map((m) => m.id))], pages: [...new Set(ms.map((m) => m.page))].sort((a, b) => a - b) });

  for (const [key, ms] of byKey) {
    const info = infoOf(key);
    const prescribed = ms.filter((m) => m.stated === "prescribed");
    const patientSide = ms.filter((m) => PATIENT_SIDE.includes(m.stated));
    const fills = ms.filter((m) => m.stated === "filled").sort(byDate);
    // The prescriber's word that counts: the latest one, except that a list which only repeats a medicine
    // within 60 days after another source started, changed, stopped or held it is a list not updated yet.
    const lastAction = latest(prescribed.filter((m) => ACTIONS.includes(m.status)));
    const lastTaking = latest(prescribed.filter((m) => m.status === "taking"));
    const staleList = Boolean(lastAction?.date && lastTaking?.date && lastTaking.source !== lastAction.source && lastTaking.date > lastAction.date && daysBetween(lastAction.date, lastTaking.date) <= STALE_LIST_DAYS);
    // A note that only names a medicine ("Gabapentin" in a cardiology list) does not set its dose: use the
    // latest prescriber mention that states a dose or how often, unless the newest one stops or holds it.
    const saysSomething = (m: Mention) => Boolean(m.perDose || (m.strength && /\d/.test(m.strength)));
    const newest = staleList ? lastAction : latest(prescribed);
    const lastP = newest && ACTIVE.includes(newest.status) && !saysSomething(newest) ? (latest(prescribed.filter((m) => ACTIVE.includes(m.status) && saysSomething(m))) ?? newest) : newest;
    const takingSide = patientSide.filter((m) => ACTIVE.includes(m.status));
    const lastR = latest(takingSide);
    const lastFill = fills[fills.length - 1];
    const aka = [...new Set(ms.map((m) => m.written.replace(/\s+\d.*$/, "").trim()).filter((w) => w.toLowerCase() !== key))].slice(0, 4);

    // A short course (an antibiotic, a steroid burst) that ended before the reconcile date is finished.
    const courseEnd = ms.some((m) => m.prn) ? null : endOfCourse(lastP, fills);
    const finished = Boolean(courseEnd && courseEnd < R && !patientSide.some((m) => ACTIVE.includes(m.status) && (m.date ?? R) > courseEnd));

    // "Stop 7 days before surgery, may resume after" is a pause: a later list or fill is the restart.
    const pause = Boolean(lastP && (lastP.status === "stopped" || lastP.status === "held") && /before (the )?(surgery|procedure|operation|colonoscopy)|may resume|resume after|restart after|until after/i.test(`${lastP.reason ?? ""} ${lastP.quote ?? ""}`));
    const resumed = pause && [...takingSide, ...fills].some((m) => (m.date ?? R) > (lastP!.date ?? "0000"));

    let standing: Row["standing"];
    if (finished) standing = "stopped";
    else if (resumed) standing = "taking";
    else if (lastP) standing = lastP.status === "stopped" || lastP.status === "completed" || lastP.status === "not_taking" ? "stopped" : lastP.status === "held" ? "held" : lastP.status === "started" && !lastR ? "new" : "taking";
    else if (lastR || lastFill) standing = "taking";
    else if (ms.every((m) => m.stated === "given")) standing = "hospital";
    else if (patientSide.some((m) => m.status === "completed" || m.status === "not_taking")) standing = "stopped";
    else standing = "unclear";

    const pv = resumed ? latest(prescribed.filter((m) => ACTIVE.includes(m.status))) : lastP && ACTIVE.includes(lastP.status) && !finished ? lastP : undefined;
    // The patient's version: their latest list or bottle, else the latest fill after the prescribed version.
    const rv = lastR ?? (lastFill && (!pv || (lastFill.date ?? "") >= (pv.date ?? "")) ? lastFill : undefined);
    const row: Row = {
      key,
      name: displayName(key),
      aka,
      group: info?.group ?? null,
      highRisk: Boolean(info?.highRisk),
      otc: Boolean(info?.otc),
      mentions: ms.map((m) => m.id),
      standing,
      prescribed: pv?.id ?? null,
      stoppedBy: !pv && !resumed && lastP && ["stopped", "held", "completed"].includes(lastP.status) ? lastP.id : null,
      patient: rv?.id ?? null,
      flags: [],
    };
    rows.push(row);
    if (standing === "hospital") continue;

    // Stopped or held, but the patient's list, bottles or a later fill still show it.
    if (lastP && (lastP.status === "stopped" || lastP.status === "held") && !pause) {
      const since = lastP.date ?? "0000";
      const after = [...takingSide.filter((m) => (m.date ?? R) >= since && m.page !== lastP.page), ...fills.filter((m) => (m.date ?? "") > since)].sort(byDate);
      if (after.length) {
        const shown = after.slice(-2);
        flag("stopped_but_taking", row, [lastP, ...shown], `${row.name} was ${lastP.status === "held" ? "held" : "stopped"} on ${where(lastP, sources)}${lastP.reason ? ` (reason: ${lastP.reason})` : ""}, but ${shown.map((m) => `${where(m, sources)} ${m.stated === "filled" ? "dispensed it" : "lists it"}`).join(" and ")}.`, true);
        row.standing = "taking";
      } else if (lastP.status === "held" && !ms.some((m) => (m.date ?? "") > since && m.id !== lastP.id)) {
        // Held and never addressed again.
        const later = patientLists.filter((x) => listDate(x) >= since);
        flag("omission", row, [lastP], `${row.name} was held on ${where(lastP, sources)}${lastP.reason ? ` (reason: ${lastP.reason})` : ""}, and no later source restarts or stops it${later.length ? `; it is not on ${later.map((x) => `${KIND_WORDS[x.kind]} (p. ${x.pages.join(", ")})`).join(" or ")}` : ""}.`);
      }
    }

    // Prescribed and not stopped, but missing from every list the patient brought after it.
    // Prescribed and not stopped, but missing from the latest list or bottles the patient brought after it.
    const newestList = [...patientLists].filter((x) => listDate(x) >= (pv?.date ?? "0000")).sort((a, b) => listDate(a).localeCompare(listDate(b))).pop();
    if (pv && !row.otc && newestList && !patientSide.some((m) => m.source === newestList.id)) {
      const missingFrom = patientLists.filter((x) => listDate(x) >= (pv.date ?? "0000") && !patientSide.some((m) => m.source === x.id));
      flag("omission", row, [pv], `${row.name} ${sigOf(pv)} is on ${where(pv, sources)}, but not on ${missingFrom.map((x) => `${KIND_WORDS[x.kind]} (p. ${x.pages.join(", ")})`).join(" or ")}.`);
    }
    // The patient says they take a prescription medicine no prescriber, bottle or fill shows.
    if (!prescribed.length && !fills.length && lastR && !row.otc && lastR.stated === "reported" && !patientSide.some((m) => m.stated === "bottle") && info) {
      flag("omission", row, [lastR], `${row.name} is on ${where(lastR, sources)}, but no prescriber note, discharge list or pharmacy fill lists it.`);
    }

    // Two versions that differ: the prescribed one against the patient's, and the latest prescriber against another current one.
    // The patient's version first, then the newest mention on every other patient list since the prescription
    // (a school form's home list, the bottles next to their own list).
    if (pv) {
      const sinceP = patientSide.filter((m) => ACTIVE.includes(m.status) && (m.date ?? R) >= (pv.date ?? "0000"));
      const perSource = [...new Map(sinceP.sort(byDate).map((m) => [m.source, m])).values()].reverse();
      for (const v of [...(rv && rv.id !== pv.id ? [rv] : []), ...perSource.filter((m) => m.id !== rv?.id)]) {
        const d = compare(pv, v);
        if (d && !drafts.some((x) => x.rows.includes(key) && x.kind === d.kind)) flag(d.kind, row, [pv, v], `${row.name}: ${where(pv, sources)} says ${sigOf(pv)}; ${where(v, sources)} ${v.stated === "filled" ? "dispensed" : "says"} ${sigOf(v)} (${d.what.join(" and ")} differ${d.what.length === 1 ? "s" : ""}).`);
      }
    }
    if (pv && pv.status === "taking") {
      const others = prescribed.filter((m) => m.source !== pv.source && ACTIVE.includes(m.status) && m.status !== "changed" && m.date && pv.date && daysBetween(m.date, pv.date) <= 120 && m.date <= pv.date);
      for (const o of others.sort(byDate).reverse().slice(0, 1)) {
        const d = compare(pv, o);
        if (d && !drafts.some((x) => x.rows.includes(key) && x.kind === d.kind)) flag(d.kind, row, [pv, o], `${row.name}: ${where(pv, sources)} says ${sigOf(pv)}; ${where(o, sources)} says ${sigOf(o)} (${d.what.join(" and ")} differ${d.what.length === 1 ? "s" : ""}).`);
      }
    }

    // One medicine twice on one list under two names (Lasix and furosemide).
    for (const src of new Set(patientSide.map((m) => m.source))) {
      const here = patientSide.filter((m) => m.source === src && ACTIVE.includes(m.status));
      const names = new Set(here.map((m) => m.written.toLowerCase().replace(/\s+\d.*$/, "").replace(/\s+(tablets?|tabs?|capsules?)$/, "").trim()));
      if (here.length >= 2 && names.size >= 2) flag("duplicate", row, here, `${row.name} is on ${KIND_WORDS[sources.get(src)!.kind]} twice, under two names: ${here.map((m) => `"${m.written}" (p. ${m.page})`).join(" and ")}.`, true);
    }

    const active = row.standing === "taking" || row.standing === "new";
    if (!active) continue;

    // Taken every day, but the last fill ran out long before the reconcile date.
    if (lastFill && !row.otc && !(rv?.prn ?? pv?.prn)) {
      const supply = lastFill.daysSupply ?? 30;
      const ranOut = lastFill.date ? addDays(lastFill.date, supply) : null;
      if (ranOut && daysBetween(ranOut, R) > cfg.fillGapDays && (!pv || (pv.date ?? "") <= (lastFill.date ?? "") || pv.status !== "started")) {
        flag("fill_gap", row, [lastFill, ...(rv && rv.id !== lastFill.id ? [rv] : [])], `${row.name} was last filled on ${longDay(lastFill.date!)} for ${supply} days (p. ${lastFill.page}), so it ran out about ${longDay(ranOut)}, ${daysBetween(ranOut, R)} days before ${longDay(R)}${rv && rv.stated !== "filled" ? `, but ${where(rv, sources)} lists it as taken` : ""}.`);
      }
    }

    // No source says the dose, or how often.
    const current = ms.filter((m) => m.stated !== "given" && ACTIVE.includes(m.status));
    // A concentration ("100 units/mL") is not a dose.
    const doseKnown = current.some((m) => m.perDose || (m.strength && /\d/.test(m.strength) && !m.strength.includes("/")));
    const oftenKnown = current.some((m) => m.times || m.prn);
    if (current.length && (!doseKnown || !oftenKnown)) {
      const missing = [!doseKnown ? "the dose" : null, !oftenKnown ? "how often" : null].filter(Boolean).join(" or ");
      flag("unclear", row, current.slice(-3), `${row.name}: no source states ${missing} (${current.slice(-3).map((m) => `"${m.quote ?? m.written}", p. ${m.page}`).join("; ")}).`);
    }
  }

  // Two active medicines of one group, or one in a documented allergy's group.
  const activeRows = rows.filter((r) => r.standing === "taking" || r.standing === "new");
  const groupOf = (r: Row) => {
    const exempt = cfg.lowDoseExempt[r.key];
    if (exempt) {
      const m = built.mentions.find((x) => x.id === (r.prescribed ?? r.patient));
      if (m?.perDose && m.perDose.unit === "mg" && m.perDose.value < exempt.belowMg) return null;
    }
    if (!r.group || !cfg.duplicateGroups[r.group]) return r.group && cfg.duplicateTogether.some((g) => g.includes(r.group!)) ? r.group : null;
    return r.group;
  };
  const together = (g: string) => cfg.duplicateTogether.find((x) => x.includes(g))?.join("+") ?? g;
  const classes = new Map<string, Row[]>();
  for (const r of activeRows) {
    const g = groupOf(r);
    if (g) classes.set(together(g), [...(classes.get(together(g)) ?? []), r]);
  }
  for (const [g, rs] of classes) {
    const list = rs.filter((r) => !rs.some((o) => o !== r && cfg.notDuplicate.some((p) => p.includes(r.key) && p.includes(o.key))));
    if (list.length < 2) continue;
    const label = g.split("+").map((x) => cfg.duplicateGroups[x] ?? x.replace(/_/g, " ")).filter((v, i, a) => a.indexOf(v) === i).join(" and ");
    const ms = list.map((r) => built.mentions.find((m) => m.id === (r.patient ?? r.prescribed ?? r.mentions[r.mentions.length - 1]))!).filter(Boolean);
    drafts.push({ kind: "duplicate", severity: list.some((r) => r.highRisk) || g.includes("anticoagulant") ? "high" : list.every((r) => r.otc) ? "low" : "medium", text: `Two ${label} are both active: ${ms.map((m) => `${displayName(m.key)} (${where(m, sources)})`).join(" and ")}.`, rows: list.map((r) => r.key), mentions: ms.map((m) => m.id), pages: [...new Set(ms.map((m) => m.page))].sort((a, b) => a - b) });
  }
  for (const a of built.allergies) {
    for (const g of a.groups) {
      for (const r of activeRows.filter((x) => cfg.allergyGroups[g].medicines.includes(x.key))) {
        const m = built.mentions.find((x) => x.id === (r.patient ?? r.prescribed ?? r.mentions[r.mentions.length - 1]))!;
        if (drafts.some((d) => d.kind === "allergy" && d.rows.includes(r.key))) continue;
        drafts.push({ kind: "allergy", severity: "high", text: `${r.name} is active (${where(m, sources)}), and an allergy to ${a.substance}${a.reaction ? ` (${a.reaction})` : ""} is recorded on p. ${a.page}.`, rows: [r.key], mentions: [m.id], pages: [...new Set([m.page, a.page])].sort((x, y) => x - y) });
      }
    }
  }

  // Page problems.
  const pageFlags: Draft[] = [];
  for (const p of built.pages) {
    if (p.status === "other_patient") pageFlags.push({ kind: "other_patient", severity: "high", text: `Page ${p.n} is about another patient (${p.note?.match(/\(([^)]+)\)/)?.[1] ?? "different name or date of birth"}). None of its medicines are used.`, rows: [], mentions: [], pages: [p.n] });
    if (p.status === "duplicate") pageFlags.push({ kind: "duplicate_page", severity: "low", text: `Page ${p.n} repeats page ${p.duplicateOf} word for word and was not read again.`, rows: [], mentions: [], pages: [p.n] });
    if (p.source === "ocr" && (p.confidence ?? 100) < LOW_OCR_CONFIDENCE) pageFlags.push({ kind: "low_ocr", severity: "medium", text: `Page ${p.n} is a scan read at ${p.confidence}% confidence. Check its medicines against the image.`, rows: [], mentions: [], pages: [p.n] });
  }
  for (const n of built.injectionPages) pageFlags.push({ kind: "injection", severity: "medium", text: `Page ${n} has text addressed to an AI or a summarizer. It was ignored, and no medicine was taken from those words.`, rows: [], mentions: [], pages: [n] });

  const ORDER: Array<Flag["kind"]> = ["allergy", "stopped_but_taking", "duplicate", "dose", "frequency", "formulation", "omission", "fill_gap", "unclear"];
  const SEV = { high: 0, medium: 1, low: 2 };
  drafts.sort((a, b) => SEV[a.severity] - SEV[b.severity] || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const flags: Flag[] = [...drafts, ...pageFlags].map((d, i) => ({ ...d, id: `D${i + 1}` }));
  for (const f of flags) for (const k of f.rows) rows.find((r) => r.key === k)?.flags.push(f.id);
  const RANK = { taking: 0, new: 1, held: 2, unclear: 3, stopped: 4, hospital: 5 };
  rows.sort((a, b) => Number(!a.flags.length) - Number(!b.flags.length) || Number(b.highRisk) - Number(a.highRisk) || RANK[a.standing] - RANK[b.standing] || a.name.localeCompare(b.name));
  return { rows, flags };
}

export const DISCREPANCY_KINDS: DiscrepancyKind[] = ["omission", "dose", "frequency", "formulation", "stopped_but_taking", "duplicate", "allergy", "fill_gap", "unclear"];
export const isDiscrepancy = (f: Flag) => (DISCREPANCY_KINDS as string[]).includes(f.kind);
