// Shared types used by the server and the browser.

export type Credential = "MD" | "DO" | "NP" | "PA" | "RN" | "Other";

/** admin manages accounts; provider adds record files and reconciles them. */
export type Role = "admin" | "provider";

export type ProviderProfile = {
  credentials: Credential;
  specialty: string;
  npi?: string;
};

/** A logged-in account as the app sees it (never includes the password hash). */
export type User = {
  id: string;
  role: Role;
  email: string;
  name: string;
  createdAt: string;
} & Partial<ProviderProfile>;

/** A provider account: a user with a profile. */
export type Provider = User & ProviderProfile & { role: "provider" };

/** What is saved in data/accounts.json. */
export type StoredAccount = User & { passwordHash: string };

/** A friendly error that is safe to show in the UI. */
export type AppError = {
  title: string;
  message: string;
  status?: number | null;
  code?: string;
  requestId?: string;
};

/** One request made to Sully, recorded for the developer panel. */
export type ApiCall = {
  id: string;
  label: string;
  method: string;
  path: string;
  requestHeaders: Record<string, string>;
  requestBody?: string; // truncated for display
  status: number | null;
  ok: boolean;
  latencyMs: number;
  requestId?: string;
  responsePreview?: string;
  error?: string;
  curl: string;
  demo: boolean;
  note?: string;
  usage?: { promptTokens: number; completionTokens: number };
  at: string;
};

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

// ---------- Pages ----------

/** What the page header says (read by Text to JSON, compared with the chart's patient in plain code). */
export type PageHeader = {
  patientName: string | null;
  dob: string | null; // YYYY-MM-DD
  docType: string | null; // "Emergency Department Note", "Laboratory Report"
  date: string | null; // date of service, YYYY-MM-DD
  /** HH:MM, when the page states a time. */
  time?: string | null;
  /** What kind of source the page is (a patient's list, pill bottles, a pharmacy fill history ...). */
  kind?: SourceKind | null;
  author: string | null;
  facility: string | null;
};

/**
 * patient_list    a list the patient or family wrote or gave (intake form, wallet card, typed list)
 * pill_bottles    bottles or packages someone looked at (brown-bag review)
 * pharmacy_fills  a pharmacy's fill or dispense history
 * clinic_note     a primary care or other outpatient visit note
 * specialist_note a specialist's visit note
 * discharge       a hospital discharge summary, discharge medication list or discharge prescriptions
 * hospital_note   an emergency, admission, inpatient or operative note
 * form            a medication form filled by a clinician (school, daycare, work)
 * message         a portal message or phone note
 * other           anything else (fax cover, lab report, letter)
 */
export type SourceKind = "patient_list" | "pill_bottles" | "pharmacy_fills" | "clinic_note" | "specialist_note" | "discharge" | "hospital_note" | "form" | "message" | "other";

/**
 * ok             read and used
 * other_patient  the header names another patient: excluded, never used in an answer
 * duplicate      word for word the same as an earlier page: not read again
 * blank          no text worth reading (cover sheets with no clinical content still count as ok)
 */
export type PageStatus = "ok" | "other_patient" | "duplicate" | "blank";

export type Page = {
  n: number;
  text: string;
  /** text = the PDF's own text layer or pasted text; ocr = read from the page image on this server. */
  source: "text" | "ocr";
  /** OCR mean confidence, 0-100. */
  confidence?: number;
  /** True when a page image is stored (data/charts/<id>/page-<n>.png). */
  image?: boolean;
  status: PageStatus;
  duplicateOf?: number;
  header?: PageHeader;
  /** Why the page was excluded, in plain words. */
  note?: string;
};

// ---------- Medicines ----------

/**
 * How a page states a medicine:
 *   prescribed  a clinician orders, continues, changes, holds or stops it (a note's plan or medication list, a discharge list, a form)
 *   reported    the patient or family says they take it (a home medication history, an intake list)
 *   bottle      a label on a bottle or package someone looked at
 *   filled      a pharmacy dispensed it
 *   given       given once in a clinic or hospital (an IV antibiotic before surgery): never a home medicine
 */
export type StatedAs = "prescribed" | "reported" | "bottle" | "filled" | "given";

/** What the mention says about the medicine on that page's date. */
export type MentionStatus = "taking" | "started" | "changed" | "stopped" | "held" | "not_taking" | "completed";

/** One medicine written on one page. `M12` = the 12th mention in page order. Never merged: the table shows each one. */
export type Mention = {
  id: string;
  page: number;
  /** The source (document) the page belongs to. */
  source: string;
  stated: StatedAs;
  status: MentionStatus;
  /** The name as written, e.g. "Lasix 20 mg tab". */
  written: string;
  /** The medicine's key in config/medicines.json (its generic name), or a cleaned name when the config does not know it. */
  key: string;
  /** True when config/medicines.json knows the medicine. */
  known: boolean;
  /** The strength of one unit, as written ("25 mg", "110 mcg/puff"). */
  strength: string | null;
  /** How much per dose, as written ("2 tablets", "30 units", "2 puffs"). */
  amount: string | null;
  /** How often, as written ("BID", "every 4 hours as needed"). */
  frequency: string | null;
  route: string | null;
  /** Plain code: the dose per time in the medicine's unit (25 mg x 2 tablets = 50 mg), when it can be worked out. */
  perDose: { value: number; unit: string } | null;
  /** Plain code: how often, as a code: "1", "2", "3", "4", "night", "weekly", "q4h" ... with prn separate. */
  times: string | null;
  prn: boolean;
  /** Plain code: the form words that change what the medicine is ("er", "xl", "sr", "succinate", "tartrate", "chewable"). Empty for plain tablets. */
  form: string[];
  /** The date this mention speaks for: a fill date, a stop date, else its page's date. */
  date: string | null;
  /** Fills only. */
  daysSupply: number | null;
  quantity: string | null;
  prescriber: string | null;
  /** Why it was started, changed, held or stopped, as written. */
  reason: string | null;
  quote: string | null;
  /** The quote was found word for word on the page. */
  found: boolean;
};

/** One document: the pages that belong together (same kind, date and facility, in a row). `S2` = the 2nd source. */
export type Source = {
  id: string;
  kind: SourceKind;
  title: string;
  date: string | null;
  author: string | null;
  facility: string | null;
  pages: number[];
};

export type Allergy = { id: string; substance: string; reaction: string | null; page: number; quote: string | null; found: boolean; /** The allergy groups it belongs to in config/medicines.json. */ groups: string[] };

/**
 * omission            prescribed and not stopped, but on none of the patient's lists or bottles; or the patient takes a
 *                     prescription medicine no prescriber lists; or held and never restarted or stopped
 * dose                the amount per dose differs between the prescribed version and what the patient takes
 * frequency           how often differs (daily vs twice a day, every day vs as needed, weekly vs daily)
 * formulation         the same medicine in another form (ER vs immediate release, succinate vs tartrate)
 * stopped_but_taking  stopped or held on a date, but the patient's list, bottles or a later fill show it after that date
 * duplicate           one medicine listed twice under two names, or two medicines of one class both active
 * allergy             an active medicine in the group of a documented allergy
 * fill_gap            taken every day, but the last fill ran out more than the configured days before the reconcile date
 * unclear             no source states the dose or how often
 */
export type DiscrepancyKind = "omission" | "dose" | "frequency" | "formulation" | "stopped_but_taking" | "duplicate" | "allergy" | "fill_gap" | "unclear";
/** Problems with the pages themselves. */
export type PageFlagKind = "other_patient" | "duplicate_page" | "injection" | "low_ocr";
export type FlagKind = DiscrepancyKind | PageFlagKind;

/** A problem plain code found. `D3` = the 3rd one. The reviewer sees every one. */
export type Flag = {
  id: string;
  kind: FlagKind;
  severity: "high" | "medium" | "low";
  /** What is wrong, in plain words, with pages. Written by plain code. */
  text: string;
  /** Row keys (medicines) it is about. */
  rows: string[];
  mentions: string[];
  pages: number[];
};

/** What the reviewer decided for one medicine. */
export type DecisionAction = "continue" | "change" | "stop" | "hold" | "not_taking" | "ask";
export type Decision = { action: DecisionAction; /** The dose and directions to keep, as the reviewer writes them. */ sig: string; note: string; by: string; at: string };

/** One medicine across every source. */
export type Row = {
  key: string;
  /** Generic name, e.g. "Furosemide". */
  name: string;
  /** Other names the sources use for it ("Lasix"). */
  aka: string[];
  group: string | null;
  highRisk: boolean;
  otc: boolean;
  mentions: string[];
  /**
   * Plain code's reading of where it stands on the reconcile date:
   *   taking     the latest prescriber continues it, or the patient takes it and nothing stops it
   *   new        started by the latest prescriber, not yet on the patient's side
   *   stopped    the latest prescriber stopped it (or a course was completed)
   *   held       held and not restarted
   *   hospital   given in a hospital or clinic only
   *   unclear    the sources do not say
   */
  standing: "taking" | "new" | "stopped" | "held" | "hospital" | "unclear";
  /** The mention that states the prescribed version (the latest prescriber's), and the patient's version. */
  prescribed: string | null;
  /** The prescriber mention that stopped or held it, when that is the latest word (shown in place of a prescribed version). */
  stoppedBy?: string | null;
  patient: string | null;
  flags: string[];
  decision?: Decision;
};

// ---------- What M1 writes ----------

export type Sentence = {
  id: string;
  text: string;
  /** Mention ids it states. */
  mentions: string[];
};

export type CheckId = "cited" | "numbers" | "dates" | "medicines" | "advice" | "added" | "question";
export type Issue = { check: CheckId; text: string; flagId?: string; sentenceId?: string; noRewrite?: boolean };
export type CheckResult = { id: CheckId; label: string; pass: boolean; detail: string };

/** M1's note on one discrepancy: what differs, in 1-2 sentences, and the one question that settles it. */
export type Explanation = {
  flagId: string;
  sentences: Sentence[];
  /** The question to ask the patient or the prescriber. Null when it failed a check. */
  ask: string | null;
  dropped: Array<{ text: string; why: string }>;
};

export type ReadInfo = { sources: number; medicines: number; discrepancies: number; usable: number; excluded: number };

export type Step<T> = {
  status: "idle" | "running" | "done" | "error";
  startedAt?: string;
  finishedAt?: string;
  progress?: string;
  result?: T;
  error?: AppError;
};

export type MedRec = {
  sources: Source[];
  mentions: Mention[];
  allergies: Allergy[];
  rows: Row[];
  flags: Flag[];
  /** M1's notes, one per discrepancy. */
  notes: Explanation[];
  checks: CheckResult[];
  issues: Issue[];
  /** 1 = M1's first try passed, 2 = after the one rewrite, 0 = no M1 call. */
  attempts: number;
  /** M1's JSON for the kept attempt (the eval saves it to replay the sample in demo mode). */
  source?: unknown;
  /** Raw Text to JSON output per chunk, cached by chunk hash. */
  chunks: Record<string, unknown>;
  key: string;
  at: string;
};

// ---------- Charts ----------

/** One patient's records to reconcile. */
export type Chart = {
  id: string;
  createdAt: string;
  updatedAt: string;
  demo: boolean;
  provider: Pick<Provider, "id" | "name" | "credentials" | "specialty">;
  /** The patient, as staff entered them. Pages naming anyone else are excluded. */
  patient: { name: string; dob?: string; sex?: string };
  /** What the reconciliation is for, e.g. "Post-discharge visit". */
  title: string;
  /** The day the medicines are reconciled. An undated patient list counts as this day. */
  reconcileDate: string;
  pages: Page[];
  sample?: string;
  sourceName: string;
  medrec?: MedRec;
  /** Reading and reconciling: Text to JSON, plain code, then M1's notes. */
  read: Step<ReadInfo>;
  /** Set when the reviewer signs off the reconciled list. */
  signed?: { by: string; at: string };
  calls: ApiCall[];
};
