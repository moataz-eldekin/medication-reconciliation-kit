# Notes for coding agents

- Read `../README.md` and `README.md` first. The Sully docs this app follows are in `docs-sully/`.
- Every Sully request is billable. Never retry one automatically. Text to JSON results are cached per chunk of pages, by the hash of the schema and the chunk's text (`lib/extract.ts`, `lib/pipeline.ts`).
- Keep each Text to JSON chunk small (`CHUNK_CHARS` in `lib/config.ts`). A long chunk with many entries runs past the gateway's time limit (a 524 after about 125 seconds).
- M1 only ever sees the numbered medicine mentions of the discrepancies, never the pages. Keep it that way: it is what keeps text hidden in a record away from the model.
- Pages about another patient, repeated pages and text addressed to an AI are handled in plain code (`lib/medrec.ts`, `lib/facts.ts`, `lib/pages.ts`). Never let the model decide which pages belong to the patient.
- Which medicines are the same, the prescribed and patient versions, and every discrepancy are plain code (`lib/medrec.ts`, `lib/medicines.ts`, `config/medicines.json`). M1 writes only the notes, each sentence citing mention ids; plain code checks them (`lib/checks.ts`) and removes a sentence that still fails after the one rewrite.
- The app never picks a version and never gives advice. The reviewer decides each medicine.
- OCR runs locally with tesseract.js (`lib/pages.ts`). Page images never leave the server.
- Code the browser imports (`lib/sig.ts`, `lib/labels.ts`, `lib/format.ts`) must not import Node modules.
