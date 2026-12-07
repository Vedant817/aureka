# Rebuild the idea PDF

From the repository root, with Python, `uv`, Node and the repository dependencies installed:

```powershell
uv run --no-project --with markdown python docs/pdf-work/build_pdf.py
node docs/pdf-work/print_pdf.mjs
```

The first step generates `AUreka-idea-doc.html` from the canonical Markdown in `docs/final/`. The second prints it to the companion PDF using local Chromium/Edge and the bundled Mermaid file. No server, bank integration or paid speech/model provider is used. Set `PLAYWRIGHT_EXECUTABLE_PATH` if the local browser is not auto-detected.

Inspect the printed PDF after rebuilding. `all.txt` is its extracted text and must be refreshed when the PDF changes. The original import manifest is historical provenance; do not regenerate it to conceal edits to the imported documents.
