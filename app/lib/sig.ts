/** How a medicine's dose is shown. No Node imports, so the browser can use it too. */
import type { Mention } from "./types";

export function formatDose(d: { value: number; unit: string } | null): string | null {
  if (!d) return null;
  if (d.unit === "mg" && d.value < 1) return `${Number((d.value * 1000).toFixed(2))} mcg`;
  return `${Number(d.value.toFixed(3))} ${d.unit}`;
}

export const TIMES_WORDS: Record<string, string> = { "1": "once a day", night: "once a day at bedtime", "2": "twice a day", "3": "three times a day", "4": "four times a day", "6": "every 4 hours", weekly: "once a week", qod: "every other day" };
export const timesWords = (times: string | null, prn: boolean) => (times ? `${TIMES_WORDS[times] ?? times}${prn ? " as needed" : ""}` : prn ? "as needed" : null);

export const FORM_WORDS_SHOWN: Record<string, string> = { ir: "immediate release", er: "extended release", xl: "XL", sr: "SR", dr: "delayed release", chewable: "chewable", odt: "dissolving tablet" };

/** "40 mg twice a day", "30 units at bedtime", "2.5 mg, dose not written". */
export function sigOf(m: Mention): string {
  const dose = formatDose(m.perDose) ?? ([m.strength, m.amount].filter(Boolean).join(", ") || null);
  const often = timesWords(m.times, m.prn) ?? m.frequency;
  const form = m.form.length ? ` ${m.form.map((f) => FORM_WORDS_SHOWN[f] ?? f).join(" ")}` : "";
  return `${dose ?? "dose not written"}${form}${often ? ` ${often}` : ", how often not written"}`.trim();
}
