"use client";

import { Check, ChevronLeft, ChevronRight, Download, ExternalLink, Image as ImageIcon, LoaderCircle, PenLine, Play, RotateCcw, Trash2, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge, DemoBadge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { ErrorNotice } from "@/components/ui/ErrorNotice";
import { Select } from "@/components/ui/Field";
import { api, asAppError, postJson } from "@/lib/client";
import { chartStatus, formatDate, formatDay, STATUS_LABELS, undecided } from "@/lib/format";
import { findQuote } from "@/lib/quote";
import type { AppError, Chart, DecisionAction, Explanation, Flag, Mention, Page, Row, Source } from "@/lib/types";
import { ApiCallsPanel } from "./ApiCallsPanel";
import { DECISION_LABELS, FLAG_LABELS, KIND_LABELS, STANDING_LABELS, STATED_LABELS } from "@/lib/labels";
import { sigOf as mentionSig } from "@/lib/sig";

type ChartResponse = { chart: Chart };
const TEXT_TO_JSON_PRICE = 0.05;

export function ChartView({ initialChart, readOnly, formerProvider, chunkCount, demo }: { initialChart: Chart; readOnly: boolean; formerProvider: boolean; chunkCount: number; demo: boolean }) {
  const router = useRouter();
  const [chart, setChart] = useState(initialChart);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<"medicines" | "sources">("medicines");

  const running = chart.read.status === "running";
  const m = chart.medrec;
  const done = chart.read.status === "done" && Boolean(m);
  const status = chartStatus(chart);
  const mentionById = useMemo(() => new Map((m?.mentions ?? []).map((x) => [x.id, x])), [m]);
  const sourceById = useMemo(() => new Map((m?.sources ?? []).map((x) => [x.id, x])), [m]);
  const noteById = useMemo(() => new Map((m?.notes ?? []).map((x) => [x.flagId, x])), [m]);
  const discrepancies = (m?.flags ?? []).filter((f) => !["other_patient", "duplicate_page", "injection", "low_ocr"].includes(f.kind));
  const pageFlags = (m?.flags ?? []).filter((f) => ["other_patient", "duplicate_page", "injection", "low_ocr"].includes(f.kind));
  const rows = (m?.rows ?? []).filter((r) => r.standing !== "hospital");
  const hospitalOnly = (m?.rows ?? []).filter((r) => r.standing === "hospital");
  const left = undecided(chart);
  const cached = Boolean(m?.key);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      try {
        setChart((await api<ChartResponse>(`/api/charts/${chart.id}`)).chart);
      } catch {
        // keep the last known state
      }
    }, 2000);
    return () => clearInterval(t);
  }, [running, chart.id]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(asAppError(err));
    } finally {
      setBusy(false);
    }
  }

  const pick = (id: string) => {
    setSelected(id);
    const x = mentionById.get(id);
    if (x) setPage(x.page);
  };
  const openPage = (n: number) => {
    setSelected(null);
    setPage(n);
  };
  const run = () => act(async () => setChart((await postJson<ChartResponse>(`/api/charts/${chart.id}/read`, {})).chart));
  const remove = () =>
    act(async () => {
      if (!window.confirm("Delete these records and the reconciliation? This cannot be undone.")) return;
      await api(`/api/charts/${chart.id}`, { method: "DELETE" });
      router.push("/");
      router.refresh();
    });
  const decide = (key: string, body: { action: DecisionAction; sig: string; note: string } | null) =>
    act(async () => {
      const url = `/api/charts/${chart.id}/rows/${encodeURIComponent(key)}`;
      const r = body ? await api<ChartResponse>(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) : await api<ChartResponse>(url, { method: "DELETE" });
      setChart(r.chart);
    });
  const sign = () => act(async () => setChart((await postJson<ChartResponse>(`/api/charts/${chart.id}/sign`, {})).chart));

  const firstName = chart.patient.name.split(" ")[0];
  const calls = chart.calls.filter((c) => !c.demo);
  const okCalls = calls.filter((c) => c.ok);
  const tokens = calls.reduce((n, c) => n + (c.usage ? c.usage.promptTokens + c.usage.completionTokens : 0), 0);
  const spent =
    okCalls.filter((c) => c.path.includes("text-to-json")).length * TEXT_TO_JSON_PRICE +
    okCalls.reduce((n, c) => n + (c.usage ? (c.usage.promptTokens * 1.5 + c.usage.completionTokens * 4.6) / 1_000_000 : 0), 0);
  const excluded = chart.pages.filter((p) => p.status !== "ok").length;

  return (
    <div className="flex flex-col">
      <section className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-6 pt-10 pb-10">
        <p className="text-[14px] text-graphite">
          {chart.title} · {chart.sourceName}
        </p>
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <h1 className="font-serif text-[40px] leading-[1.1] tracking-[-0.03em] md:text-[48px]">
            Reconcile {firstName}&apos;s <span className="text-sky">medicines</span>
          </h1>
          <div className="flex flex-wrap gap-2">
            {done ? (
              <>
                <Link href={`/transcript/${chart.id}`} target="_blank" className={buttonClass("secondary", "sm")}>
                  <ExternalLink aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                  Reconciled list and PDF
                </Link>
                <a href={`/api/charts/${chart.id}/fhir`} className={buttonClass("secondary", "sm")}>
                  <Download aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                  FHIR JSON
                </a>
              </>
            ) : null}
            {readOnly ? null : (
              <Button variant="secondary" size="sm" onClick={remove} disabled={busy || running}>
                <Trash2 aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                Delete
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={status === "signed" ? "sky" : "outline"}>{STATUS_LABELS[status]}</Badge>
          <Badge tone="outline">Reconcile date {formatDay(chart.reconcileDate)}</Badge>
          <Badge tone="outline">{chart.pages.length} pages</Badge>
          {chart.pages.some((p) => p.source === "ocr") ? <Badge tone="outline">{chart.pages.filter((p) => p.source === "ocr").length} read by OCR</Badge> : null}
          {done ? <Badge tone="outline">{m!.sources.length} sources</Badge> : null}
          {done ? <Badge tone="outline">{rows.length} medicines</Badge> : null}
          {chart.patient.dob ? <Badge tone="outline">Born {formatDay(chart.patient.dob)}</Badge> : null}
          <Badge tone="outline">Provider: {chart.provider.name}</Badge>
          {formerProvider ? <Badge>Former provider</Badge> : null}
          {readOnly ? <Badge tone="outline">Read only</Badge> : null}
          {chart.demo ? <DemoBadge /> : null}
        </div>
      </section>

      <section className="bg-cream">
        <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-6 py-10">
          {!readOnly && !done && !running ? (
            <div className="flex flex-col gap-4 rounded-[16px] border border-ink bg-paper p-6 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-col gap-1">
                <h2 className="text-[20px] font-medium">Compare every source</h2>
                <p className="text-[14px] text-graphite">Text to JSON reads every medicine on every page. Plain code puts each medicine on one row across the sources and flags every discrepancy. M1 writes a note on each one and the question that settles it. You decide each row.</p>
              </div>
              <div className="flex flex-col gap-1 md:items-end">
                <Button onClick={run} disabled={busy}>
                  {chart.read.status === "error" ? <RotateCcw aria-hidden className="h-4 w-4" strokeWidth={1.5} /> : <Play aria-hidden className="h-4 w-4" strokeWidth={1.5} />}
                  {chart.read.status === "error" ? "Try again" : "Reconcile"}
                </Button>
                <span className="text-[12px] text-graphite">
                  {chart.demo ? "Demo mode: nothing is sent." : cached ? "Pages already read: only M1 is paid." : `About $${(chunkCount * TEXT_TO_JSON_PRICE + 0.02).toFixed(2)}: ${chunkCount} Text to JSON request${chunkCount === 1 ? "" : "s"} for ${chart.pages.length - excluded} pages, and M1's notes.`}
                </span>
              </div>
            </div>
          ) : null}

          {running ? (
            <div role="status" className="flex items-center gap-3 rounded-[16px] border border-fog bg-paper p-6">
              <LoaderCircle aria-hidden className="h-5 w-5 animate-spin" strokeWidth={1.5} />
              <div className="flex flex-col">
                <span className="font-medium">{chart.read.progress ?? "Working"}...</span>
                <span className="text-[14px] text-graphite">Text to JSON reads the pages in parts, plain code compares the sources, then M1 writes the notes. Usually 20 to 60 seconds.</span>
              </div>
            </div>
          ) : null}
          {chart.read.status === "error" && chart.read.error ? <ErrorNotice error={chart.read.error} /> : null}
          {error ? <ErrorNotice error={error} /> : null}

          {done ? (
            <div className="grid items-start gap-6 lg:grid-cols-[1.3fr_1fr]">
              <div className="flex min-w-0 flex-col gap-6">
                <Discrepancies flags={discrepancies} pageFlags={pageFlags} notes={noteById} mentions={mentionById} selected={selected} onPick={pick} onPage={openPage} demo={chart.demo} />

                <div className="flex flex-col gap-5 rounded-[16px] border border-fog bg-paper p-6 md:p-8">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div role="tablist" aria-label="View" className="flex w-fit gap-1 rounded-[24px] border border-fog p-1">
                      {(["medicines", "sources"] as const).map((t) => (
                        <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-full px-4 py-1.5 text-[14px] ${tab === t ? "bg-ink font-medium text-paper" : "hover:bg-cream"}`}>
                          {t === "medicines" ? `Medicines · ${rows.length}` : `Sources · ${m!.sources.length}`}
                        </button>
                      ))}
                    </div>
                    {m!.allergies.length ? (
                      <span className="text-[14px]">
                        <span className="font-medium">Allergies:</span>{" "}
                        {[...new Map(m!.allergies.map((a) => [a.substance.toLowerCase(), a])).values()].map((a, i) => (
                          <span key={a.id}>
                            {i ? ", " : ""}
                            <button type="button" className="underline" onClick={() => openPage(a.page)}>
                              {a.substance}
                              {a.reaction ? ` (${a.reaction})` : ""}
                            </button>
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-[14px] text-graphite">No allergy written on any page.</span>
                    )}
                  </div>
                  {tab === "sources" ? (
                    <Sources sources={m!.sources} pages={chart.pages} mentions={m!.mentions} onPage={openPage} />
                  ) : (
                    <div className="flex flex-col gap-4">
                      {rows.map((r) => (
                        <RowCard key={r.key} row={r} mentions={mentionById} sources={sourceById} selected={selected} onPick={pick} readOnly={readOnly} busy={busy} onDecide={(b) => decide(r.key, b)} />
                      ))}
                      {hospitalOnly.length ? <p className="text-[14px] text-graphite">Given in a clinic or hospital only, not home medicines: {hospitalOnly.map((r) => r.name).join(", ")}.</p> : null}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-3 rounded-[16px] border border-ink bg-paper p-6 md:flex-row md:items-center md:justify-between">
                  <div className="flex flex-col gap-1">
                    <h2 className="text-[18px] font-medium">{chart.signed ? `Signed by ${chart.signed.by}` : "Sign the reconciled list"}</h2>
                    <p className="text-[14px] text-graphite">
                      {chart.signed ? `${formatDate(chart.signed.at)}. Changing a decision clears the signature.` : left ? `${left} medicine${left === 1 ? "" : "s"} still need${left === 1 ? "s" : ""} a decision.` : "Every medicine has a decision."}
                    </p>
                  </div>
                  {readOnly || chart.signed ? null : (
                    <Button onClick={sign} disabled={busy || left > 0}>
                      <PenLine aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                      Sign the list
                    </Button>
                  )}
                </div>
              </div>

              <PagePane chart={chart} page={page} setPage={openPage} mention={selected ? mentionById.get(selected) : undefined} onClear={() => setSelected(null)} />
            </div>
          ) : null}

          <ApiCallsPanel calls={chart.calls} />
          {calls.length ? (
            <p className="text-[14px] text-graphite">
              {calls.filter((c) => c.path.includes("text-to-json")).length} Text to JSON requests · {calls.filter((c) => c.path.includes("chat")).length} M1 calls
              {tokens ? ` · ${tokens.toLocaleString()} M1 tokens` : ""} · about ${spent.toFixed(3)} at list prices
            </p>
          ) : null}
          {demo && !chart.sample ? <p className="text-[14px] text-graphite">Demo mode only replays the sample patients. Add your Sully keys to reconcile your own records.</p> : null}
        </div>
      </section>
    </div>
  );
}

// ---------- Discrepancies ----------

function Discrepancies({ flags, pageFlags, notes, mentions, selected, onPick, onPage, demo }: { flags: Flag[]; pageFlags: Flag[]; notes: Map<string, Explanation>; mentions: Map<string, Mention>; selected: string | null; onPick: (id: string) => void; onPage: (n: number) => void; demo: boolean }) {
  return (
    <div className="flex flex-col gap-4 rounded-[16px] border border-ink bg-paper p-6 md:p-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-[20px] font-medium">
          {flags.length ? `${flags.length} discrepanc${flags.length === 1 ? "y" : "ies"} to resolve` : "No discrepancies found"}
        </h2>
        <p className="text-[14px] text-graphite">Plain code found each one and wrote the first line. {demo ? "" : "M1 wrote the note and the question; plain code checked every number, date and medicine in them."} The app never picks a version: you decide below.</p>
      </div>
      {flags.map((f) => {
        const n = notes.get(f.id);
        return (
          <div key={f.id} className="flex flex-col gap-2 border-t border-fog pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[13px] font-semibold">{f.id}</span>
              <Badge tone={f.severity === "high" ? "sky" : "fog"}>{FLAG_LABELS[f.kind]}</Badge>
              {f.severity === "high" ? <span className="text-[12px] font-medium">High risk</span> : null}
              <span className="flex flex-wrap gap-1">
                {f.pages.map((p) => (
                  <button key={p} type="button" onClick={() => onPage(p)} className="rounded-[30px] border border-fog px-2 py-0.5 font-mono text-[11px] hover:border-ink">
                    p. {p}
                  </button>
                ))}
              </span>
            </div>
            <p className="text-[15px]">{f.text}</p>
            {n?.sentences.length ? (
              <div className="flex flex-col gap-1.5 rounded-[12px] bg-cream p-3 text-[14px]">
                {n.sentences.map((s) => (
                  <p key={s.id}>
                    {s.text}{" "}
                    {s.mentions.map((id) => (
                      <MentionChip key={id} mention={mentions.get(id)} id={id} active={selected === id} onClick={() => onPick(id)} />
                    ))}
                  </p>
                ))}
                {n.ask ? (
                  <p>
                    <span className="font-medium">Ask: </span>
                    {n.ask}
                  </p>
                ) : null}
              </div>
            ) : null}
            {n?.dropped.length ? (
              <details className="text-[12px] text-graphite">
                <summary className="cursor-pointer">Removed by the checks: {n.dropped.length}</summary>
                {n.dropped.map((d, i) => (
                  <p key={i} className="mt-1">
                    &quot;{d.text}&quot; {d.why}
                  </p>
                ))}
              </details>
            ) : null}
          </div>
        );
      })}
      {pageFlags.length ? (
        <div className="flex flex-col gap-2 border-t border-fog pt-4">
          <span className="text-[14px] font-medium">Pages</span>
          {pageFlags.map((f) => (
            <p key={f.id} className="flex items-start gap-2 text-[14px]">
              <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>
                <span className="font-medium">{FLAG_LABELS[f.kind]}:</span> {f.text}{" "}
                {f.pages.map((p) => (
                  <button key={p} type="button" onClick={() => onPage(p)} className="underline">
                    p. {p}
                  </button>
                ))}
              </span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function MentionChip({ mention, id, active, onClick }: { mention?: Mention; id: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={mention ? `${mention.written}, p. ${mention.page}` : id} className={`mr-1 inline-flex rounded-[30px] border px-2 py-0.5 align-middle font-mono text-[11px] ${active ? "border-ink bg-sky/50" : "border-fog bg-paper hover:border-ink"}`}>
      {id}
      {mention ? ` · p. ${mention.page}` : ""}
    </button>
  );
}

// ---------- Rows ----------

function RowCard({ row, mentions, sources, selected, onPick, readOnly, busy, onDecide }: { row: Row; mentions: Map<string, Mention>; sources: Map<string, Source>; selected: string | null; onPick: (id: string) => void; readOnly: boolean; busy: boolean; onDecide: (b: { action: DecisionAction; sig: string; note: string } | null) => void }) {
  const pv = row.prescribed ? mentions.get(row.prescribed) : undefined;
  const rv = row.patient ? mentions.get(row.patient) : undefined;
  const stop = row.stoppedBy ? mentions.get(row.stoppedBy) : undefined;
  const all = row.mentions.map((id) => mentions.get(id)).filter((x): x is Mention => Boolean(x));
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<DecisionAction | "">(row.decision?.action ?? "");
  const [sig, setSig] = useState(row.decision?.sig ?? (pv ? mentionSig(pv) : rv ? mentionSig(rv) : ""));
  const [note, setNote] = useState(row.decision?.note ?? "");
  const version = (label: string, x?: Mention) => (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-[12px] text-graphite">{label}</span>
      {x ? (
        <span className="text-[14px]">
          {mentionSig(x)}{" "}
          <MentionChip mention={x} id={x.id} active={selected === x.id} onClick={() => onPick(x.id)} />
          <span className="text-[12px] text-graphite">{sources.get(x.source)?.title ?? ""}</span>
        </span>
      ) : label === "Prescribed" && stop ? (
        <span className="text-[14px]">
          {stop.status === "held" ? "Held" : stop.status === "completed" ? "Finished" : "Stopped"}
          {stop.reason ? `: ${stop.reason}` : ""}{" "}
          <MentionChip mention={stop} id={stop.id} active={selected === stop.id} onClick={() => onPick(stop.id)} />
          <span className="text-[12px] text-graphite">{sources.get(stop.source)?.title ?? ""}</span>
        </span>
      ) : (
        <span className="text-[14px] text-graphite">Not on any {label === "Prescribed" ? "prescriber's list" : "list, bottle or fill"}</span>
      )}
    </div>
  );
  return (
    <div className={`flex flex-col gap-3 rounded-[12px] border p-4 ${row.flags.length ? "border-ink" : "border-fog"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[16px] font-medium">{row.name}</span>
        {row.aka.length ? <span className="text-[13px] text-graphite">also written {row.aka.join(", ")}</span> : null}
        {row.highRisk ? <Badge tone="sky">High risk</Badge> : null}
        {row.otc ? <Badge tone="outline">Over the counter</Badge> : null}
        <Badge tone="outline">{STANDING_LABELS[row.standing]}</Badge>
        {row.flags.map((id) => (
          <span key={id} className="font-mono text-[12px] font-semibold">
            {id}
          </span>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {version("Prescribed", pv)}
        {version("What the patient takes", rv)}
      </div>
      <button type="button" onClick={() => setOpen(!open)} className="w-fit text-[13px] underline">
        {open ? "Hide" : "Show"} all {all.length} mention{all.length === 1 ? "" : "s"}
      </button>
      {open ? (
        <ul className="flex flex-col gap-1 text-[13px]">
          {all.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-1">
              <MentionChip mention={x} id={x.id} active={selected === x.id} onClick={() => onPick(x.id)} />
              <span className="text-graphite">{STATED_LABELS[x.stated]}</span>
              <span>&quot;{x.written}&quot; {mentionSig(x)}</span>
              <span className="text-graphite">
                · {x.status}
                {x.date ? ` · ${formatDay(x.date)}` : ""}
                {x.daysSupply ? ` · ${x.daysSupply} days` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {readOnly ? (
        row.decision ? <p className="text-[14px]">Decision: {DECISION_LABELS[row.decision.action]}{row.decision.sig ? `, ${row.decision.sig}` : ""}</p> : null
      ) : (
        <div className="flex flex-col gap-2 border-t border-fog pt-3">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Decision for ${row.name}`}>
            {(Object.keys(DECISION_LABELS) as DecisionAction[]).map((a) => (
              <button key={a} type="button" role="radio" aria-checked={action === a} onClick={() => setAction(a)} className={`rounded-[30px] border px-3 py-1 text-[13px] ${action === a ? "border-ink bg-ink text-paper" : "border-fog hover:border-ink"}`}>
                {DECISION_LABELS[a]}
              </button>
            ))}
          </div>
          {action ? (
            <div className="flex flex-col gap-2 md:flex-row">
              {action === "continue" || action === "change" ? <input aria-label="Dose and directions" value={sig} onChange={(e) => setSig(e.target.value)} placeholder="Dose and directions" className="min-w-0 flex-1 rounded-[4px] border border-fog px-3 py-1.5 text-[14px] focus:border-ink focus:outline-none" /> : null}
              <input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="min-w-0 flex-1 rounded-[4px] border border-fog px-3 py-1.5 text-[14px] focus:border-ink focus:outline-none" />
              <Button size="sm" onClick={() => onDecide({ action, sig: action === "continue" || action === "change" ? sig : "", note })} disabled={busy}>
                <Check aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                Save
              </Button>
              {row.decision ? (
                <Button size="sm" variant="secondary" onClick={() => onDecide(null)} disabled={busy} aria-label="Clear decision">
                  <X aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                </Button>
              ) : null}
            </div>
          ) : null}
          {row.decision ? (
            <p className="text-[13px] text-graphite">
              Saved: {DECISION_LABELS[row.decision.action]}
              {row.decision.sig ? `, ${row.decision.sig}` : ""} · {row.decision.by}, {formatDate(row.decision.at)}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Sources({ sources, pages, mentions, onPage }: { sources: Source[]; pages: Page[]; mentions: Mention[]; onPage: (n: number) => void }) {
  return (
    <ul className="flex flex-col gap-3">
      {sources.map((s) => (
        <li key={s.id} className="flex flex-col gap-0.5 border-b border-fog pb-3 text-[14px]">
          <span>
            <span className="font-mono font-semibold">{s.id}</span> {s.title} <Badge tone="outline">{KIND_LABELS[s.kind]}</Badge>
          </span>
          <span className="text-graphite">
            {[s.date ? formatDay(s.date) : "No date", s.facility, s.author].filter(Boolean).join(" · ")} · {mentions.filter((x) => x.source === s.id).length} medicine mentions ·{" "}
            {s.pages.map((p) => (
              <button key={p} type="button" onClick={() => onPage(p)} className="mr-1 underline">
                p. {p}
              </button>
            ))}
          </span>
        </li>
      ))}
      {pages.filter((p) => p.status !== "ok").map((p) => (
        <li key={p.n} className="text-[14px] text-graphite">
          Page {p.n}: {p.status === "other_patient" ? "another patient, excluded" : p.status === "duplicate" ? `repeat of page ${p.duplicateOf}` : "blank"}
        </li>
      ))}
    </ul>
  );
}

// ---------- Page ----------

function PagePane({ chart, page, setPage, mention, onClear }: { chart: Chart; page: number; setPage: (n: number) => void; mention?: Mention; onClear: () => void }) {
  const p: Page | undefined = chart.pages.find((x) => x.n === page) ?? chart.pages[0];
  const [showImage, setShowImage] = useState(false);
  const markRef = useRef<HTMLElement>(null);
  const at = p && mention && mention.page === p.n ? findQuote(p.text, mention.quote) : null;
  useEffect(() => {
    markRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [mention?.id, page]);
  if (!p) return null;
  const total = chart.pages.length;
  let body: ReactNode = p.text || "(no text)";
  if (at)
    body = (
      <>
        {p.text.slice(0, at.start)}
        <mark ref={markRef} className="rounded-[4px] bg-sky/60 px-0.5 text-ink">
          {p.text.slice(at.start, at.end)}
        </mark>
        {p.text.slice(at.end)}
      </>
    );
  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-fog bg-paper p-6 md:p-8 lg:sticky lg:top-6 lg:max-h-[calc(100vh-48px)] lg:overflow-hidden">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex w-full min-w-0 items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setPage(Math.max(1, p.n - 1))} disabled={p.n <= 1} aria-label="Previous page">
            <ChevronLeft aria-hidden className="h-4 w-4" strokeWidth={1.5} />
          </Button>
          <Select aria-label="Page" value={p.n} onChange={(e) => setPage(Number(e.target.value))} className="min-w-0 flex-1 py-1.5 text-[14px]">
            {chart.pages.map((x) => (
              <option key={x.n} value={x.n}>
                Page {x.n} of {total}
                {x.header?.docType ? ` · ${x.header.docType}` : ""}
                {x.status !== "ok" ? ` (${x.status === "other_patient" ? "excluded" : x.status})` : ""}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="secondary" onClick={() => setPage(Math.min(total, p.n + 1))} disabled={p.n >= total} aria-label="Next page">
            <ChevronRight aria-hidden className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>
        {p.image ? (
          <Button size="sm" variant="secondary" onClick={() => setShowImage(!showImage)}>
            <ImageIcon aria-hidden className="h-4 w-4" strokeWidth={1.5} />
            {showImage ? "Show text" : "Show scan"}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {p.header?.date ? <Badge tone="outline">{formatDay(p.header.date)}</Badge> : null}
        {p.header?.kind ? <Badge tone="outline">{KIND_LABELS[p.header.kind]}</Badge> : null}
        <Badge tone="outline">{p.source === "ocr" ? `Read by OCR · ${p.confidence ?? "?"}% confidence` : "Text"}</Badge>
        {p.status !== "ok" ? <Badge tone="sky">{p.status === "other_patient" ? "Excluded: another patient" : p.status === "duplicate" ? `Repeat of page ${p.duplicateOf}` : "Blank"}</Badge> : null}
      </div>
      {p.note ? <p className="rounded-[16px] border border-ink p-3 text-[14px]">{p.note}</p> : null}
      {mention ? (
        <div className="flex items-start gap-2 rounded-[16px] bg-cream p-3 text-[14px]">
          <span className="flex-1">
            <span className="font-mono font-semibold">{mention.id}</span> {STATED_LABELS[mention.stated]}: &quot;{mention.written}&quot; {mentionSig(mention)}.{" "}
            {mention.page !== p.n ? `On page ${mention.page}.` : at ? "Highlighted below." : mention.quote ? `Not found word for word on this page: "${mention.quote}"` : "No quote."}
          </span>
          <button type="button" onClick={onClear} aria-label="Clear highlight" className="rounded-full p-1 hover:bg-paper">
            <X aria-hidden className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      ) : (
        <p className="text-[14px] text-graphite">Click a mention (M3) or a page number to see the words it came from.</p>
      )}
      {showImage && p.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/charts/${chart.id}/pages/${p.n}`} alt={`Scan of page ${p.n}`} className="min-h-0 w-full overflow-y-auto rounded-[4px] border border-fog object-contain" />
      ) : (
        <pre className={`min-h-0 overflow-y-auto font-sans text-[15px] leading-relaxed whitespace-pre-wrap ${p.status === "other_patient" ? "opacity-50" : ""}`}>{body}</pre>
      )}
    </div>
  );
}
