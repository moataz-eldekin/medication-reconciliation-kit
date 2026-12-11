/**
 * Step 4: Sully M1 writes a note on each discrepancy plain code found: what differs, in one or two
 * sentences citing the mentions (M ids), and the one question that settles it, for the patient or
 * the prescriber. M1 sees only the discrepancies and the mentions of their medicines, never the pages.
 *
 * Plain code checks every sentence and question (lib/checks.ts). If any check fails, M1 gets one
 * rewrite with the problems listed. A sentence that still fails is removed; a failing question is
 * left out. The plain-code text of each discrepancy is always shown, so nothing is lost.
 */
import { mentionText } from "./checks";
import { M1_MODEL, SullyError, chat, type ChatMessage, type ChatRequest } from "./sully";
import { longDay } from "./format";
import type { ApiCall, Chart, Explanation, Flag, Mention, Source } from "./types";

/** At most this many discrepancies go to M1 in one request (the rest keep their plain-code text). */
export const MAX_NOTES = 24;

export function systemPrompt(): string {
  return `You write notes for a clinician who is reconciling one patient's medicines. Plain code compared every source (the patient's list, the bottles, pharmacy fills, clinic notes, discharge lists) and found the discrepancies below. For each one, write:

1. "sentences": one or two short sentences that say what differs and when, in plain words, from the mentions only. Cite every mention a sentence uses by its id (M3). Name the sources ("the discharge list on September 3", "the bottles she brought"), the doses and the dates exactly as the mentions give them. If a mention gives a reason ("held for AKI"), you may state it.
2. "ask": one question the clinician can ask the patient, the family or the prescriber to settle it. Plain words, under 200 characters, ending with "?".

Rules:
- Use only the mentions. Never add a dose, date, reason, risk, interaction or guideline that no mention states.
- Never tell the clinician what to do. No "should", "must", "recommend", "consider", "safe" or "dangerous". Say what the sources show; the clinician decides.
- Name only the medicines of that discrepancy.
- No page numbers in the sentences: the app shows the pages.

Return JSON only:
{"notes": [{"flag": "D1", "sentences": [{"text": "...", "mentions": ["M3", "M9"]}], "ask": "...?"}]}
One entry per discrepancy, in the order given.`;
}

const STATED_WORDS: Record<Mention["stated"], string> = { prescribed: "prescribed", reported: "patient reports", bottle: "bottle label", filled: "pharmacy fill", given: "given in clinic or hospital" };

export function mentionLine(m: Mention, sources: Map<string, Source>): string {
  const src = sources.get(m.source);
  const fields = [
    `${m.id}`,
    `source: ${src ? `${src.title}${src.date ? `, ${longDay(src.date)}` : ""}` : "unknown"}`,
    `kind: ${STATED_WORDS[m.stated]}`,
    `status: ${m.status}`,
    `written: "${m.written}"`,
    m.strength ? `strength: ${m.strength}` : null,
    m.amount ? `amount: ${m.amount}` : null,
    m.frequency ? `how often: ${m.frequency}` : null,
    m.date ? `date: ${longDay(m.date)}` : null,
    m.daysSupply ? `days supply: ${m.daysSupply}` : null,
    m.quantity ? `quantity: ${m.quantity}` : null,
    m.reason ? `reason: ${m.reason}` : null,
    m.quote ? `words on the page: "${m.quote}"` : null,
  ];
  return `- ${fields.filter(Boolean).join(" | ")}`;
}

export function notesMessage(chart: Pick<Chart, "patient" | "reconcileDate">, flags: Flag[], mentions: Mention[], sources: Source[]): string {
  const src = new Map(sources.map((s) => [s.id, s]));
  const blocks = flags.map((f) => {
    const keys = new Set(f.rows);
    const ms = mentions.filter((m) => keys.has(m.key) || f.mentions.includes(m.id));
    return `${f.id} (${f.kind.replace(/_/g, " ")}): ${f.text}\nMentions:\n${ms.map((m) => mentionLine(m, src)).join("\n")}`;
  });
  return `Patient: ${chart.patient.name}. Reconcile date: ${longDay(chart.reconcileDate)}.

Discrepancies:

${blocks.join("\n\n")}`;
}

export function notesRequest(messages: ChatMessage[]): ChatRequest {
  return { model: M1_MODEL, messages, response_format: { type: "json_object" }, temperature: 0, max_completion_tokens: 4000, reasoning_effort: "none" };
}

export function rewriteMessage(issues: Array<{ text: string; flagId?: string }>): string {
  return `The app checked your notes and found these problems:
${issues.slice(0, 24).map((i) => `- ${i.flagId ? `${i.flagId}: ` : ""}${i.text}`).join("\n")}

Return every note again in the same JSON shape and fix every problem. If a sentence cannot be fixed from the mentions, leave it out. Keep every dose and date exactly as the mentions say.`;
}

export async function callNotes(messages: ChatMessage[], label: string): Promise<{ raw: unknown; call: ApiCall }> {
  const { content, call } = await chat(notesRequest(messages), label);
  const raw = parseJson(content);
  if (!raw) throw new SullyError({ title: "Notes could not be read", message: "M1 did not return valid JSON. Run it again; the request is in the API calls panel.", requestId: call.requestId }, call);
  return { raw, call };
}

export function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}

/** Mention ids written into the text ("(M3)", "[M3, M9]") are removed: the app shows them as chips. */
function cleanText(t: string): string {
  return t
    .replace(/\(?\s*\bmentions?\s*[:=]?\s*[[(]?\s*["']?M\d+["']?(\s*,\s*["']?M\d+["']?)*\s*[\])]?\s*\)?/gi, " ")
    .replace(/[[(]\s*["']?M\d+["']?(\s*,\s*["']?M\d+["']?)*\s*[\])]/g, " ")
    .replace(/\(\s*(?:p|pp|page|pages)\.?\s*\d+(?:\s*(?:,|and|-)\s*\d+)*\s*\)/gi, " ")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
}

/** M1's JSON to notes, keeping only the discrepancies asked about and real mention ids. */
export function validateNotes(raw: unknown, flags: Flag[], mentions: Mention[]): Explanation[] {
  const ids = new Set(mentions.map((m) => m.id));
  const list = Array.isArray((raw as { notes?: unknown })?.notes) ? ((raw as { notes: unknown[] }).notes as Array<Record<string, unknown>>) : [];
  const out: Explanation[] = [];
  for (const f of flags) {
    const n = list.find((x) => x && typeof x === "object" && String(x.flag ?? "").trim().toUpperCase() === f.id);
    if (!n) {
      out.push({ flagId: f.id, sentences: [], ask: null, dropped: [] });
      continue;
    }
    const dropped: Explanation["dropped"] = [];
    const sentences = (Array.isArray(n.sentences) ? n.sentences : [])
      .slice(0, 3)
      .map((x, i) => {
        const o = (x ?? {}) as { text?: unknown; mentions?: unknown };
        const text = typeof o.text === "string" ? cleanText(o.text).slice(0, 500) : "";
        const cited = Array.isArray(o.mentions) ? o.mentions.map((m) => String(m).trim().toUpperCase()).filter((m) => ids.has(m)) : [];
        // Ids written in the text count as cited.
        for (const m of (typeof o.text === "string" ? o.text : "").match(/\bM\d+\b/g) ?? []) if (ids.has(m) && !cited.includes(m)) cited.push(m);
        return { id: `${f.id}.${i + 1}`, text, mentions: [...new Set(cited)] };
      })
      .filter((s) => {
        if (s.text.length >= 8) return true;
        if (s.text) dropped.push({ text: s.text, why: "Too short to be a sentence." });
        return false;
      });
    const ask = typeof n.ask === "string" ? cleanText(n.ask).slice(0, 300) || null : null;
    out.push({ flagId: f.id, sentences, ask, dropped });
  }
  return out;
}

export { mentionText };
