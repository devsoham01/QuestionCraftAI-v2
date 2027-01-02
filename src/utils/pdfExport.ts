import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

export interface PDFExportOptions {
  fileName: string;
  onProgress?: (current: number, total: number) => void;
}

/**
 * Exports every rendered `.a4-page-export` sheet to a true A4 (210mm × 297mm) PDF.
 *
 * Key accuracy guarantees:
 * 1. Awaits `document.fonts.ready` + a paint tick before capture so bundled
 *    Bengali & English fonts (`Source Serif 4`, `Noto Serif Bengali`, `Noto Sans Bengali`)
 *    are fully loaded and shaped by HarfBuzz.
 * 2. Isolates each cloned A4 sheet directly on `clonedDoc.body` at an unscaled
 *    `210mm × 297mm` canvas (eliminating the parent `.a4-pages-stack { transform: scale(...) }`
 *    bug that caused squished/overlapping glyphs in `html2canvas`).
 * 3. Forces `letter-spacing: normal`, `word-spacing: normal`, and `font-kerning: none`
 *    while preserving Indic ligatures (`font-variant-ligatures: normal`) so both
 *    English metrics and Bengali conjuncts match the Live A4 Preview 1:1.
 * 4. Renders at high DPI (`scale: 2.5`) as lossless PNG into `jsPDF`.
 */
export async function exportA4PagesToPDF(
  container: HTMLElement,
  options: PDFExportOptions
): Promise<void> {
  const pages = Array.from(container.querySelectorAll<HTMLElement>('.a4-page-export'));
  if (pages.length === 0) {
    throw new Error('No A4 pages found to export.');
  }

  // Wait for bundled local webfonts + one animation frame for final glyph layout
  if ('fonts' in document) {
    await document.fonts.ready;
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pdfWidth = 210;
  const pdfHeight = 297;

  // Read exact unscaled dimensions (offsetWidth/offsetHeight ignore CSS transform: scale!)
  for (let i = 0; i < pages.length; i++) {
    const pageEl = pages[i];
    const targetW = pageEl.offsetWidth || 794;
    const targetH = pageEl.offsetHeight || 1123;
    options.onProgress?.(i + 1, pages.length);

    const canvas = await html2canvas(pageEl, {
      scale: 2.5,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#FFFFFF',
      logging: false,
      scrollX: 0,
      scrollY: 0,
      width: targetW,
      height: targetH,
      windowWidth: targetW,
      windowHeight: targetH,
      onclone: (clonedDoc) => {
        // Inject explicit export-safe font metric rules into the cloned document only
        const style = clonedDoc.createElement('style');
        style.textContent = `
          .pdf-export-root,
          .pdf-export-root * {
            letter-spacing: normal !important;
            word-spacing: normal !important;
            font-kerning: none !important;
            font-variant-ligatures: normal !important;
            box-sizing: border-box !important;
          }
          .pdf-export-root .paper-meta-label {
            padding-right: 1mm !important;
          }
          .pdf-export-root .paper-mcq-label {
            padding-right: 0.8mm !important;
          }
        `;
        clonedDoc.head.appendChild(style);

        const originalCloned = clonedDoc.querySelector<HTMLElement>(`[data-export-page="${i}"]`);
        if (!originalCloned) return;

        // Clear transform on any scaled ancestor (.a4-pages-stack) first
        let parent = originalCloned.parentElement;
        while (parent && parent !== clonedDoc.body) {
          parent.style.transform = 'none';
          parent.style.margin = '0';
          parent.style.padding = '0';
          parent = parent.parentElement;
        }

        // Move the LIVE originalCloned element (NEVER detach/replace it — html2canvas
        // keeps an internal reference to originalCloned and calls getComputedStyle on it)
        // directly onto clonedDoc.body at origin (0, 0) unscaled.
        originalCloned.classList.add('pdf-export-root');
        originalCloned.style.position = 'fixed';
        originalCloned.style.left = '0';
        originalCloned.style.top = '0';
        originalCloned.style.width = `${targetW}px`;
        originalCloned.style.height = `${targetH}px`;
        originalCloned.style.transform = 'none';
        originalCloned.style.boxShadow = 'none';
        originalCloned.style.borderRadius = '0';
        originalCloned.style.margin = '0';
        originalCloned.style.zIndex = '99999';
        originalCloned.style.overflow = 'hidden';

        // Reset document origin and hide all other siblings so nothing bleeds through
        clonedDoc.documentElement.style.margin = '0';
        clonedDoc.documentElement.style.padding = '0';
        clonedDoc.documentElement.style.width = `${targetW}px`;
        clonedDoc.documentElement.style.height = `${targetH}px`;
        clonedDoc.body.style.margin = '0';
        clonedDoc.body.style.padding = '0';
        clonedDoc.body.style.width = `${targetW}px`;
        clonedDoc.body.style.height = `${targetH}px`;
        clonedDoc.body.style.background = '#FFFFFF';
        clonedDoc.body.style.overflow = 'hidden';

        for (const child of Array.from(clonedDoc.body.children)) {
          if (child instanceof HTMLElement && child !== originalCloned) {
            child.style.display = 'none';
          }
        }
        clonedDoc.body.appendChild(originalCloned);
      },
    });

    const imgData = canvas.toDataURL('image/png');
    if (i > 0) {
      pdf.addPage('a4', 'portrait');
    }
    pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
  }

  const safeName =
    options.fileName
      .trim()
      .replace(/[^a-zA-Z0-9\u0980-\u09FF\-_ ]+/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 100) || 'question-paper';

  pdf.save(`${safeName}.pdf`);
}
