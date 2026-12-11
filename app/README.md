# Medication reconciliation app

The Next.js app for the [Medication Reconciliation Kit](../README.md).

## Setup

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000. Without a Sully key the app runs in **demo mode**: the 8 sample patients replay a recorded live run (the read and M1's notes), and no Sully request is sent. OCR still runs, locally. Your own records need keys.

| Variable | What it does |
|---|---|
| `SULLY_ACCOUNT_ID`, `SULLY_API_KEY` | Your Sully API credentials from [dashboard.api.sully.ai](https://dashboard.api.sully.ai). Leave the key empty for demo mode. |
| `SULLY_API_BASE_URL` | `https://api.sully.ai` |
| `SESSION_SECRET` | Signs the session cookie. Use `openssl rand -hex 32`. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The admin account created on first run. |

The medicine names, brands, classes, duplicate pairs and their exceptions, allergy classes, high-risk and over-the-counter marks and the fill gap (30 days) are in [`config/medicines.json`](config/medicines.json). The organization name printed on the list is in [`config/clinic.json`](config/clinic.json). Both are written for this kit; have a pharmacist review them.

## Logins

| Role | Default login | Can do |
|---|---|---|
| Admin | `admin@example.com` / `change-me` | Manage provider accounts, view every reconciliation (read only) |
| Provider | `dr.rivera@example.com` / `change-me` | Add sources, reconcile, decide each medicine, sign, print, export FHIR |

Change both passwords before anyone else can reach the app.

## Where things are

| Path | What it is |
|---|---|
| `lib/pages.ts` | PDF text layer, OCR for scans and photos (tesseract.js), TIFF and image pages, pasted text, blank and repeated pages |
| `lib/extract.ts` | The Text to JSON schema (page headers with the source kind; every medicine and allergy with its page and exact words) and the chunks of pages |
| `lib/medicines.ts` | Names to generics, dose per time, how often, release form, from `config/medicines.json` |
| `lib/medrec.ts` | Pages about another patient, sources, mentions, rows, the prescribed and patient versions, every discrepancy and page flag |
| `lib/explain.ts` | M1's notes: the prompt, the numbered mentions, the JSON it returns |
| `lib/checks.ts` | Plain-code checks on every note sentence and question |
| `lib/pipeline.ts` | The run: read, compare, notes, the one rewrite and the last pass; decisions and sign-off |
| `lib/fhir.ts` | The FHIR R4 Bundle of MedicationStatements |
| `app/(print)/transcript/[id]` | The printable reconciled list |
| `scripts/eval.py` | The live eval against `test-data/charts/*/expected.json` |
| `scripts/make-scans.mjs` | Renders each sample's scanned page as an image |

Records are stored as JSON under `data/` (gitignored). Use a real database before real patient data.
