# Medication Reconciliation Kit

An open-source app where a clinician uploads every medication source for one patient (their own list, pill bottle photos, pharmacy fills, clinic and specialist notes, the discharge list) and gets one row per medicine across all of them, with every discrepancy flagged, built on the [Sully API](https://sully.ai/api). [Sully Text to JSON](https://docs.sully.ai/text-to-json.md) reads every medicine on every page with its dose, how it is stated and the exact words. Plain code puts each medicine on one row, shows the prescribed version next to what the patient takes, and finds every discrepancy. [Sully M1](https://docs.sully.ai/sully-m1.md) writes a short note on each one and the question that settles it, and plain code checks every number, date and medicine in the note. The clinician decides each medicine, signs the list, and prints it or exports it as FHIR. The app never picks a version.

**Try it:** [live demo](https://sullybuild.vercel.app/medication-reconciliation) (capped at about 60 live Sully requests a day; after that the sample patients replay a recorded run), [video walkthrough](https://youtu.be/gf2xols5l8w).

<p>
  <img src="docs/screenshots/discrepancies.png" alt="The discrepancies with M1's notes and questions, next to the source page with the mention's words highlighted" width="820">
</p>

## What it does

1. **Load the sources.** Upload PDFs, TIFF faxes, bottle photos (PNG or JPG) or text files, or paste them, or pick one of 8 sample patients. Enter the reconcile date: the visit or admission. PDF pages with a text layer are read directly. Scanned pages and photos are read by OCR on your own server ([tesseract.js](https://github.com/naptha/tesseract.js)), and each keeps its confidence. Blank and repeated pages are marked in plain code and not read twice.
2. **Read every medicine.** Text to JSON reads about 3 pages per request, several at a time. It returns each page's header (patient, date of birth, date, which kind of source it is) and every medicine on it: the name as written, strength, amount, how often, as needed, whether it is prescribed, reported by the patient, on a bottle, filled or given once, whether it is taken, started, changed, stopped, held or finished, the fill date and days supply, the reason, and the exact words. Plus every allergy.
3. **Compare the sources.** Plain code checks every quote on its page, excludes pages whose date of birth or name belongs to someone else, and keys every mention to its generic through [`config/medicines.json`](app/config/medicines.json) (169 generics with brands, class, high-risk and over-the-counter marks), so Lasix and furosemide, or Toprol XL and metoprolol succinate, land on one row. It works out the dose per time (2 x 500 mg is 1,000 mg), how often and the release form. Each row gets the prescribed version (the latest prescriber's) and the patient's version (their list or bottles, else the latest fill).
4. **Flag every discrepancy**, with the mentions and pages behind it:
   - **Stopped but still taken:** the discharge list stopped it; a later bottle, list or fill still has it
   - **Missing from a list:** prescribed but not in the patient's list or bottles; held and never restarted or stopped
   - **Dose, how often or form differs:** 40 mg twice a day vs 20 mg once a day; tartrate vs succinate ER; nightly vs as needed
   - **Duplicate:** one medicine under two names, or two in one class (two PPIs, two NSAIDs, two anticoagulants, an ACE inhibitor with an ARB)
   - **Allergy:** an active medicine in a class the patient is allergic to
   - **Not filled:** the last fill ran out more than 30 days before the reconcile date
   - **Dose unclear:** "sliding scale", "vitamins"
   - **Pages:** another patient's page, a repeated page, text addressed to an AI, a scan to check
   It does not flag a brand against its own generic at the same dose, a dose written two ways, a finished course, a medicine paused before surgery and restarted after, a medicine given only in hospital, or a medicine the same on every source.
5. **Notes.** M1 gets the discrepancies and their numbered mentions, never the pages, and writes 1 or 2 sentences on each, citing the mentions it uses, plus one question for the patient or the prescriber. Plain code checks every sentence: its citations, every number and date against its mentions, only that discrepancy's medicines, and no advice ("should", "recommend") or added risk. If a check fails, M1 gets one rewrite with the exact problems. A sentence that still fails is removed, and the reader sees why.
6. **Decide and sign.** Click any mention chip to see its words highlighted on its page, or switch to the scanned image. Decide each medicine: continue, change (with the new directions), stop, hold, not taking, or ask the patient. Sign the list once every medicine has a decision; changing a decision clears the signature.
7. **Print or export.** The reconciled list prints grouped by decision, with the discrepancies and their pages. **FHIR JSON** downloads a FHIR R4 Bundle of MedicationStatements.

**Built to be trusted.** Which pages belong to the patient, which medicines are the same, and every discrepancy are decided in plain code. M1 only writes the notes, from the numbered mentions, so a line hidden in a record cannot reach it. The app never decides which version is right.

**Built for developers.** Every Sully request is logged with latency, status, request ID, cost and a copyable curl. Demo mode runs without keys. OCR runs locally and page images never leave the server.

<p>
  <img src="docs/screenshots/medicines.png" alt="One card per medicine: the prescribed version and what the patient takes, each with its source, and the decision buttons" width="820">
</p>

<p>
  <img src="docs/screenshots/print.png" alt="The printable reconciled medication list" width="520">
</p>

## Two ways to use it

**1. Run this app**

```bash
git clone https://github.com/moataz-eldekin/medication-reconciliation-kit
cd medication-reconciliation-kit/app
cp .env.example .env.local   # add your Sully keys, or leave empty for demo mode
npm install
npm run dev
```

Open http://localhost:3000, log in as `dr.rivera@example.com` / `change-me`, click **New reconciliation** and pick a sample patient. Change the default passwords first.

**2. Build it yourself with one prompt**

[`BUILD_PROMPT.md`](BUILD_PROMPT.md) is a single prompt for an AI coding agent (Claude Code, Cursor, Codex) that rebuilds this app from an empty folder, including the sample patients, their answer keys and the eval it must pass.

## How one reconciliation runs

| Step | What runs | Where |
|---|---|---|
| Pages | Plain code: PDF text layer, OCR for scans and photos (local), blank and repeated pages | [`app/lib/pages.ts`](app/lib/pages.ts) |
| Read | **Sully Text to JSON** (`POST /v1/utils/text-to-json`): about 3 pages per request, each page's header and every medicine and allergy with its page and exact words. Cached by chunk. | [`app/lib/extract.ts`](app/lib/extract.ts) |
| Compare | Plain code: pages about another patient, sources, mentions keyed to their generic, dose per time, how often, form, rows, every discrepancy | [`app/lib/medrec.ts`](app/lib/medrec.ts), [`app/lib/medicines.ts`](app/lib/medicines.ts) |
| Notes | **Sully M1** (`POST /openai/v1/chat/completions`, JSON output): 1 or 2 sentences per discrepancy citing its mentions, and one question | [`app/lib/explain.ts`](app/lib/explain.ts) |
| Check | Plain code: citations, numbers, dates, medicines, advice, added claims, the question | [`app/lib/checks.ts`](app/lib/checks.ts) |
| Rewrite | **Sully M1** once more with the exact problems, only if a check fails; a sentence that still fails is removed | [`app/lib/pipeline.ts`](app/lib/pipeline.ts) |
| Decide, sign, export | Plain code: decisions, sign-off, print, FHIR Bundle | [`app/lib/fhir.ts`](app/lib/fhir.ts) |

The medicine names, brands, classes, duplicate pairs and their exceptions, allergy classes, high-risk marks and the fill gap are in [`app/config/medicines.json`](app/config/medicines.json). Have a pharmacist check them.

## How well it works

Eight synthetic patients in [`app/test-data/charts/`](app/test-data/charts/), 6 or 7 pages each, mixing typed notes with scanned pages and bottle photos read by OCR. Each has an answer key: every medicine, every planted discrepancy with its kind and pages, 3 traps that must not be flagged (a brand against its own generic, a dose written two ways, a finished course, a medicine given only in hospital), and any page that belongs to someone else or carries text addressed to an AI.

| Patient | Pages | Medicines | Planted | What is planted |
|---|---|---|---|---|
| Heart failure, after discharge | 6 | 7 | 5 | Lisinopril stopped at discharge but still refilled, Lasix and furosemide bottles, furosemide 40 mg twice a day vs 20 mg once, metoprolol tartrate vs succinate ER, spironolactone not with the bottles |
| Geriatric new patient | 6 | 11 | 6 | A sulfa antibiotic with a sulfa allergy, two PPIs, two NSAIDs, a levothyroxine dose change, donepezil not filled since May, vitamin D with no dose |
| ED admission on a blood thinner | 6 | 7 | 5 | Warfarin stopped but refilled, warfarin and apixaban together, an apixaban dose, gabapentin three times a day vs at bedtime, a lapsed statin fill, another patient's page |
| Diabetes, insulin change | 6 | 8 | 5 | Glipizide stopped but still filled, metformin IR vs ER, glargine and semaglutide dose increases, a sliding scale with no scale, a page with text addressed to an AI |
| Psychiatry after inpatient stay | 7 | 8 | 6 | Escitalopram stopped but still taken, two SSRIs, bupropion form, trazodone scheduled vs as needed, a quetiapine dose increase, hydroxyzine missing from his list |
| Pediatric asthma, school form | 7 | 6 | 5 | Amoxicillin with an amoxicillin allergy, a fluticasone increase never filled, montelukast 10 mg on the school form, albuterol scheduled vs as needed |
| After knee replacement | 7 | 10 | 5 | Celecoxib and meloxicam together, aspirin twice a day vs once, lisinopril held and never restarted, an oxycodone dose, "vitamins and supplements" |
| Rheumatology with kidney disease | 7 | 10 | 5 | Weekly methotrexate listed daily, hydroxychloroquine reduced but taken at the old dose, a prednisone taper, losartan missing from her list, two NSAIDs, another patient's page |

[`app/scripts/eval.py`](app/scripts/eval.py) runs all eight through the app against the live API and checks every medicine, every planted discrepancy (right kind, right medicine), flags no one planted, the traps, the excluded and flagged pages, and M1's notes. A second M1 call (the judge) reads the usable pages and says whether each sentence and question is supported. Latest results (December 11, 2026):

| Patient | Medicines | Discrepancies | Extra flags | Traps flagged | Judge: unsupported | Cost, cold |
|---|---|---|---|---|---|---|
| Heart failure, after discharge | 7/7 | 5/5 | 0 | 0 | 0 of 10 | $0.175 |
| Geriatric new patient | 11/11 | 6/6 | 0 | 0 | 0 of 12 | $0.176 |
| ED admission on a blood thinner | 7/7 | 5/5 | 0 | 0 | 0 of 10 | $0.171 |
| Diabetes, insulin change | 8/8 | 5/5 | 0 | 0 | 0 of 10 | $0.161 |
| Psychiatry after inpatient stay | 8/8 | 6/6 | 0 | 0 | 0 of 11 | $0.179 |
| Pediatric asthma, school form | 6/6 | 5/5 | 0 | 0 | 0 of 15 | $0.162 |
| After knee replacement | 10/10 | 5/5 | 0 | 0 | 0 of 10 | $0.162 |
| Rheumatology with kidney disease | 10/10 | 5/5 | 0 | 0 | 0 of 9 | $0.167 |

8 of 8 patients pass: 67 of 67 medicines, 42 of 42 planted discrepancies, no extra flags, no trap flagged, both other-patient pages excluded and the AI-addressed page flagged. The judge found no unsupported sentence in 87. A cold run (nothing cached) costs about $0.17 a patient: $0.15 of Text to JSON (3 requests at $0.05) and about $0.02 of M1. Re-reconciling a patient whose pages are cached costs only the M1 notes. The first full run scored 1 of 8 patients and 34 of 42 discrepancies; every fix is below.

Full output: [`app/eval/RESULTS.md`](app/eval/RESULTS.md). The same team wrote the patients and their answer keys, so this is a smoke test, not validation.

What testing fixed along the way:

- **Pharmacy fills read as new prescriptions.** Text to JSON sometimes tagged fill-history rows "prescribed, started". The page's own kind now decides: every line on a fill history is a fill, every line on bottles is a bottle, and the patient's own list is what they report. A fill-history line with no quantity and no days supply (the directions on file, a prescription received but not filled) is not counted as a fill.
- **A list not updated yet overrode the discharge.** A clinic list dated 6 days after discharge still had the old doses, so the discharge stop and change were lost. Within 60 days of a prescriber starting, changing, stopping or holding a medicine, a list from another source that only repeats it no longer replaces that action.
- **Release forms invented.** "Omeprazole 20 mg" against "omeprazole DR 20 mg" was flagged as a form difference. A form now counts only when both versions state one.
- **Concentrations read as doses.** Insulin "100 units/mL" became a dose of 100 units. A strength with a "/" is not a dose.
- **Time-of-day headings.** A patient list with MORNING and BEDTIME headings gave gabapentin no frequency. The schema now says headings count as how often, and "morning and evening" is twice a day while a single "MORNING" is once a day.
- **"1,000 mg" read as 1 mg.** Thousands commas are now removed before a dose is parsed, and "6 x 2.5 mg tablets" is 15 mg.
- **Finished courses flagged.** A levofloxacin course ("2 more doses, then stop", 4 days supply) was flagged as missing and not filled. A course of 21 days or less, or a fill of 14 days or less, that ended before the reconcile date is finished, unless a later list still has it. "Every 48 hours" now parses as every other day.
- **Only the latest patient list compared.** A school form's home list said montelukast 10 mg while the parent's list said 5 mg. The prescribed version is now compared with the newest mention on every patient-side source since the prescription, and a medicine missing from the newest list is flagged even when an older list has it.
- **A note that only names a medicine.** A cardiology note listing "Gabapentin" with no dose became the prescribed version. The latest prescriber mention that states a dose now counts, and a change with no dose column takes its new dose from the reason ("REDUCE to 200 mg daily").
- **Paused for surgery read as stopped.** "Stop 7 days before surgery, may resume after" made a refill a "stopped but taken" flag and hid two NSAIDs taken together. A stop or hold before a procedure is a pause: a later list or fill is the restart.
- **Weekly vs daily filed as a dose.** Methotrexate 15 mg weekly against 15 mg daily is now a frequency discrepancy, the error that matters, even when the dose also differs.
- **A frequency from the next row.** The extractor gave a lisinopril fill "twice daily" from a neighboring line, and M1 repeated it. When the lines on a page that name a medicine state how often, the extracted frequency must agree with one of them, or it is dropped.
- **Only the first frequency on a line.** A discharge note sentence gave furosemide "BID" and metoprolol succinate "daily", and the check read only the first, so metoprolol printed as "how often not written". Every clause on the line now counts.
- **The judge ruled before reasoning.** It marked a sentence unsupported, then concluded in its own reason that it was supported. The judge now writes its reason first and the verdict after.

## Repo layout

| Path | What it is |
|---|---|
| [`app/`](app/) | The Next.js app (patient list, the review screen with the page viewer, the printable list, API routes) |
| [`app/config/medicines.json`](app/config/medicines.json) | 169 generics with brands, classes, high-risk and OTC marks; duplicate pairs and exceptions; allergy classes; the fill gap |
| [`app/lib/`](app/lib/) | Page reading and OCR, the Sully client, the Text to JSON read, the reconciliation, M1's notes, checks, FHIR export and the store |
| [`app/test-data/charts/`](app/test-data/charts/) | Eight synthetic patients with scanned pages, answer keys and recorded demo runs |
| [`app/scripts/`](app/scripts/) | The live eval with the M1 judge, and the script that renders the sample scans |
| [`BUILD_PROMPT.md`](BUILD_PROMPT.md) | One prompt to rebuild it, plus the checklist before real patient data |

## Before real patient data

This is a working starting point, not a finished clinical product. Sign a BAA with Sully (self-serve in the [dashboard](https://dashboard.api.sully.ai)) and with every other vendor that touches patient data, have a pharmacist check the medicine list and the discrepancy rules, connect a real drug database (RxNorm) in place of the starter list, check every excluded page and every low-confidence scan, pull the medication list and fill history from your EHR instead of uploading them by hand, and use a real database and object storage. It is not a drug interaction checker: keep your EHR's checks on. The full checklist is in [Part 2 of BUILD_PROMPT.md](BUILD_PROMPT.md#before-real-patients-use-it).

Every medicine comes from a page you can open. Read the pages before you sign. The app never decides which version is right, and it is not medical advice.

## Related

- [Discharge Summary Kit](https://github.com/moataz-eldekin/discharge-summary-kit): the hospital stay turned into a discharge summary, with the medicine changes listed
- [Chart Q&A Kit](https://github.com/moataz-eldekin/chart-qa-kit): ask questions about a patient's records; every sentence cites its page
- [Medical Record Summary Kit](https://github.com/moataz-eldekin/medical-record-summary-kit): a record stack summarized for a new clinician, every sentence citing its page
- More kits: [sully.ai/build](https://www.sully.ai/build)

## License

MIT. See [LICENSE](LICENSE). The sample patients are synthetic and written for this kit.
