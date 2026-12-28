# QuestionCraft AI

Educational OCR and examination paper creation studio supporting **Bengali (`বাংলা`)**, **English**, and **mixed Bengali + English** documents.

All OCR processing, question parsing, Question Bank storage, A4 pagination, printing, and PDF export run **locally in the browser** — no external API keys or cloud uploads required.

## Core Features

- **OCR Studio & 3-Way Comparison**: Upload images (PNG, JPG, WEBP), paste from clipboard (`Ctrl+V`), or test with the included sample exam sheets. Compares **Original**, **Enhanced** (grayscale + contrast stretch + unsharp mask), and **Threshold** (adaptive Bradley-Roth or Otsu binarization) using bundled local Tesseract.js LSTM (`eng`, `ben`, `ben+eng`).
- **Automatic Bilingual Question Detection**: Parses numbered questions, marks, sub-questions, Match the Following tables, Fill in the Blanks, True/False, Short/Long Answer, and MCQs with separated options (`A–D` / `ক–ঘ`).
- **Editable Question Bank**: Full CRUD persisted in `localStorage`, filtering by type/language/search, multi-select bulk actions, reordering, answer key marking, and JSON import/export backup.
- **Question Paper Builder & A4 Preview**: Manage institution letterhead, metadata, bilingual instruction presets, multiple sections, and layout presets with real DOM-measured A4 pagination (`210mm × 297mm`) that avoids splitting questions or orphan headings across pages.
- **Print & PDF Export**: Native vector `@media print` printing and high-DPI client-side PDF export (`html2canvas` + `jsPDF`) using bundled offline Bengali and English fonts (`Noto Sans Bengali`, `Noto Serif Bengali`, `Source Serif 4`, `Plus Jakarta Sans`).

## Quick Start

```bash
npm install
npm run dev
```

To build for production and preview locally:

```bash
npm run build
npm run preview
```

## Project Structure

- `src/components/` — Dashboard, OCR Studio, Question Bank, Question Editor modal, Paper Builder, Bank Picker modal, and paginated A4 preview
- `src/utils/` — Canvas preprocessing, local Tesseract OCR wrapper, bilingual question parser, PDF exporter, diff/text helpers, and `localStorage` persistence
- `src/styles/` — Design tokens, application layout, and exact A4 print stylesheet
- `src/types/` — Shared TypeScript interfaces
- `public/tessdata/` — Bundled `eng.traineddata.gz` and `ben.traineddata.gz` models for offline OCR
- `public/tesseract/` — Bundled Tesseract.js worker and LSTM/SIMD WASM core loaders
- `public/samples/` — Real English and mixed Bengali + English sample exam sheet PNGs
