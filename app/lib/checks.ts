/**
 * Step 4b: plain code checks every sentence M1 wrote, and every question, against the mentions it cites.
 *
 *   cited      each sentence cites at least one mention, and only mentions of its own discrepancy's medicines
 *   numbers    every number (dose, count, days) is in a cited mention or the discrepancy's own text
 *   dates      every date is a cited mention's date, or one written in the discrepancy's text
 *   medicines  every medicine named is one the sentence's discrepancy is about
 *   advice     no sentence tells the reviewer what to do ("should", "recommend", "safe"): the reviewer decides
 *   added      no claim the record cannot hold (a guideline, a study, a reason nobody wrote)
 *   question   the question to ask is one question, under 220 characters, ending with "?"
 */
import { medicineConfig } from "./medicines";
import type { CheckId, CheckResult, Explanation, Flag, Issue, Mention } from "./types";

export const CHECK_LABELS: Record<CheckId, string> = {
  cited: "Every sentence cites the record",
  numbers: "Every number is in the record",
  dates: "Every date is in the record",
  medicines: "Only this discrepancy's medicines",
  advice: "No advice: the reviewer decides",
  added: "Nothing added from outside the record",
  question: "One clear question",
};

// ---------- Numbers and dates ----------

export function numbersIn(text: string): string[] {
  // A digit stuck to letters is part of a name (CHEK2, HER2, C5-C6, D3, GLP-1), not a number.
  return (text.match(/(?<![A-Za-z\d])(?<![A-Za-z]-)\d+(?:[.,]\d+)*(?:\/\d+)?(?![A-Za-z]*\d)/g) ?? []).map((n) => (/^\d{1,3}(,\d{3})+$/.test(n) ? n.replace(/,/g, "") : n.replace(",", ".")));
}

const WORD_NUMBERS: Record<string, string> = {
  once: "1", one: "1", daily: "1", qd: "1", nightly: "1", qhs: "1",
  twice: "2", two: "2", bid: "2", three: "3", tid: "3", four: "4", qid: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", twelve: "12",
};
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export function allowedNumbers(text: string): Set<string> {
  const set = new Set<string>(numbersIn(text));
  for (const n of [...set]) {
    set.add(String(Number(n.split("/")[0])));
    for (const part of n.split("/")) set.add(String(Number(part)));
  }
  for (const m of text.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)) [m[1], String(+m[2]), String(+m[3])].forEach((x) => set.add(x));
  for (const m of text.matchAll(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/g)) {
    set.add(String(+m[1]));
    set.add(String(+m[2]));
    if (m[3]) set.add(m[3].length === 2 ? `20${m[3]}` : m[3]);
  }
  const lower = text.toLowerCase();
  for (const [w, n] of Object.entries(WORD_NUMBERS)) if (new RegExp(`\\b${w}\\b`).test(lower)) set.add(n);
  return set;
}

const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
/** Dates written in a sentence, so their numbers are checked as dates, not as values. */
/** A day written without its year ("August 3"), so its number is not read as a value. */
export const DAY_WORDS = new RegExp(`\\b${MONTH_RE}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`, "gi");
export const DATE_WORDS = new RegExp(`\\b${MONTH_RE}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b|\\b${MONTH_RE}\\s+\\d{4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b\\d{1,2}/\\d{1,2}/\\d{2,4}\\b|\\b(?:19|20)\\d{2}\\b`, "gi");

/** Dates in a text as YYYY-MM-DD, YYYY-MM (month and year) or YYYY (year only). */
export function datesIn(text: string): string[] {
  const out: string[] = [];
  const mi = (m: string) => MONTHS.findIndex((x) => x.startsWith(m.toLowerCase().replace(".", "").slice(0, 3))) + 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  let rest = text.replace(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"), (_x, m, d, y) => (out.push(`${y}-${pad(mi(m))}-${pad(+d)}`), " "));
  rest = rest.replace(new RegExp(`\\b${MONTH_RE}\\s+(\\d{4})\\b`, "gi"), (_x, m, y) => (out.push(`${y}-${pad(mi(m))}`), " "));
  rest = rest.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (x) => (out.push(x), " "));
  rest = rest.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g, (_x, m, d, y) => (out.push(`${y.length === 2 ? `20${y}` : y}-${pad(+m)}-${pad(+d)}`), " "));
  rest = rest.replace(/\b(\d{1,2})\/((?:19|20)\d{2})\b/g, (_x, m, y) => (out.push(`${y}-${pad(+m)}`), " "));
  for (const m of rest.matchAll(/\b((?:19|20)\d{2})\b/g)) out.push(m[1]);
  return out;
}

// ---------- Checks ----------

const ADVICE = /\b(should|must|recommend\w*|advis\w*|need(?:s)? to|ought to|consider(?:ing)?|it is (?:un)?safe|safe(?:ly|r)?|unsafe|dangerous|toxic|harmful|best to|make sure)\b/i;
const ADDED = /\b(guideline\w*|stud(?:y|ies)|according to|fda|beers|black box|contraindicat\w*|interact\w*|half-life|bleeding risk|kidney function requires|typically|usually|commonly)\b/i;

let names: Array<[RegExp, string]> | null = null;
/** Every medicine name and brand the config knows, as a word pattern. */
function nameList(): Array<[RegExp, string]> {
  if (names) return names;
  const out: Array<[RegExp, string]> = [];
  for (const [key, info] of Object.entries(medicineConfig().medicines)) {
    for (const n of [key, ...(info.brands ?? [])]) if (n.length >= 4) out.push([new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\b`, "i"), key]);
  }
  names = out;
  return out;
}
export function medicinesIn(text: string): string[] {
  return [...new Set(nameList().filter(([re]) => re.test(text)).map(([, k]) => k))];
}

/** The words of a mention the checks accept numbers and dates from. */
export function mentionText(m: Mention): string {
  return [m.written, m.strength, m.amount, m.frequency, m.quote, m.reason, m.quantity, m.daysSupply != null ? `${m.daysSupply} days` : null, m.date, `p. ${m.page}`, m.perDose ? `${m.perDose.value} ${m.perDose.unit}` : null].filter(Boolean).join(" ");
}

/** Pages and days counts ("about 64 days") are written by plain code in the flag text; dates by the mentions. */
function checkText(text: string, own: Mention[], flag: Flag, where: { flagId: string; sentenceId?: string }, isQuestion: boolean): Issue[] {
  const issues: Issue[] = [];
  const pool = `${own.map(mentionText).join(" ")} ${flag.text}`;
  const allowed = allowedNumbers(pool);
  const allowedDates = new Set([...datesIn(pool), ...own.map((m) => m.date).filter((d): d is string => Boolean(d))]);
  // Dates are checked as dates; strip them before the numbers.
  const dates = datesIn(text);
  for (const d of dates) {
    const ok = d.length === 4 ? [...allowedDates].some((x) => x.startsWith(d)) : d.length === 7 ? [...allowedDates].some((x) => x.startsWith(d)) : allowedDates.has(d);
    if (!ok) issues.push({ check: "dates", ...where, text: `"${text}" gives the date ${d}, which the cited mentions do not.` });
  }
  const bare = text.replace(DATE_WORDS, " ").replace(DAY_WORDS, " ").replace(/\b(?:p|pp|page|pages)\.?\s*\d+(?:\s*(?:,|and|-|to)\s*\d+)*/gi, " ");
  for (const n of numbersIn(bare)) {
    const base = String(Number(n.split("/")[0]));
    if (!allowed.has(n) && !allowed.has(base)) issues.push({ check: "numbers", ...where, text: `"${text}" has the number ${n}, which is not in the cited mentions.` });
  }
  const meds = new Set(flag.rows);
  for (const k of medicinesIn(text)) if (!meds.has(k) && !own.some((m) => m.key === k)) issues.push({ check: "medicines", ...where, text: `"${text}" names ${k}, which this discrepancy is not about.` });
  if (ADVICE.test(text)) issues.push({ check: "advice", ...where, text: `"${text}" tells the reviewer what to do ("${text.match(ADVICE)![0]}"). Say what the sources show; the reviewer decides.` });
  if (ADDED.test(text)) issues.push({ check: "added", ...where, text: `"${text}" adds something no source states ("${text.match(ADDED)![0]}").` });
  if (isQuestion && (!/\?\s*$/.test(text) || text.length > 220 || (text.match(/\?/g) ?? []).length > 2)) issues.push({ check: "question", ...where, text: `The question "${text}" must be one question under 220 characters, ending with "?".` });
  return issues;
}

export type NotesInput = { notes: Explanation[]; flags: Flag[]; mentions: Mention[] };

export function runChecks({ notes, flags, mentions }: NotesInput): { checks: CheckResult[]; issues: Issue[] } {
  const byId = new Map(mentions.map((m) => [m.id, m]));
  const issues: Issue[] = [];
  for (const n of notes) {
    const flag = flags.find((f) => f.id === n.flagId);
    if (!flag) continue;
    const rowKeys = new Set(flag.rows);
    const allowedIds = new Set([...flag.mentions, ...mentions.filter((m) => rowKeys.has(m.key)).map((m) => m.id)]);
    for (const s of n.sentences) {
      const where = { flagId: n.flagId, sentenceId: s.id };
      const own = s.mentions.map((id) => byId.get(id)).filter((m): m is Mention => Boolean(m));
      if (!own.length) issues.push({ check: "cited", ...where, text: `"${s.text}" cites no mention.` });
      const stray = s.mentions.filter((id) => !allowedIds.has(id));
      if (stray.length) issues.push({ check: "cited", ...where, text: `"${s.text}" cites ${stray.join(", ")}, which ${stray.length === 1 ? "is" : "are"} not about ${n.flagId}'s medicine.` });
      issues.push(...checkText(s.text, own.length ? own : flag.mentions.map((id) => byId.get(id)!).filter(Boolean), flag, where, false));
    }
    if (n.ask) issues.push(...checkText(n.ask, flag.mentions.map((id) => byId.get(id)!).filter(Boolean), flag, { flagId: n.flagId }, true));
  }
  const checks: CheckResult[] = (Object.keys(CHECK_LABELS) as CheckId[]).map((id) => {
    const mine = issues.filter((i) => i.check === id);
    return { id, label: CHECK_LABELS[id], pass: !mine.length, detail: mine.length ? `${mine.length} problem${mine.length === 1 ? "" : "s"}` : "Passed" };
  });
  return { checks, issues };
}
