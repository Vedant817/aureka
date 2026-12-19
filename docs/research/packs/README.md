# Organizer packs (extracted 19 Dec 2026)

Source: `Hackathon Final (1)02e060b.zip` (28 files, organizer-supplied) plus the
attached roadmap PDF and the AWS sandbox user manual that were sitting at the
repo root. Filenames were sanitized (spaces to underscores) only; contents are
byte-identical extracts. The root copies were deleted after extraction.

| Directory | Contents |
|---|---|
| `brief/` | Problem statement brief description workbook |
| `uc1-chatbot/` | UC1 conversational search assistant problem statement |
| `uc2-ipo-note/` | UC2 IPO note pack: governance, public input data (incl. Tonbo RHP), redacted internal data, expected output |
| `uc3-bharat-voice/` | UC3 pack we build for: problem statement (docx + official PDF), dummy data workbook, knowledge base (Assets, CASA+TD, MF/HI/LI, rates-at-a-glance 23 Apr 2026), recordings and test cases |
| `uc4-easm/` | UC4 external attack surface problem statement |
| `roadmap/` | AU Bank Hackathon product roadmap PDF (EASM phases 0-6; different problem from AUreka UC3, see `docs/prototype/ROADMAP-EASM-GAP-ANALYSIS.md`) |
| `organizer/` | AWS sandbox participant user manual |

Notes:
- The previous `docs/research/raw/` dumps (older copies of the same problem
  statements and large third-party PDFs) were removed in the same restructure;
  this directory is now the single canonical copy of organizer material.
- `uc2-ipo-note/redacted-internal-data/` is organizer-provided redacted
  material for UC2 participants; treat it as sensitive research input, not as
  AUreka product data. Nothing in this directory is loaded by the prototype at
  runtime (check `packages/kb` and `packages/bank` loaders for AUreka inputs).
