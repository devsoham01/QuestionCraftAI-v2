import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

export interface PDFExportOptions {
  fileName: string;
  onProgress?: (current: number, total: number) => void;
}

/**
 * Exports every rendered `.a4-page` sheet to a true A4 (210mm × 297mm) PDF.
 * Captures via the browser's own layout & HarfBuzz Indic shaping engine so
 * Bengali conjuncts (juktakkhor like ক্ষ, ত্র, জ্ঞ, স্ত) and English serifs
 * match the A4 preview 1:1 with zero broken glyphs.
 */
export async function exportA4PagesToPDF(
  container: HTMLElement,
  options: PDFExportOptions
): Promise<void> {
  const pages = Array.from(container.querySelectorAll<HTMLElement>('.a4-page-export'));
  if (pages.length === 0) {
    throw new Error('No A4 pages found to export.');
  }

  // Wait for bundled local web fonts (Noto Serif Bengali, Noto Sans Bengali, Source Serif 4)
  if ('fonts' in document) {
    await document.fonts.ready;
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pdfWidth = 210;
  const pdfHeight = 297;

  for (let i = 0; i < pages.length; i++) {
    const pageEl = pages[i];
    options.onProgress?.(i + 1, pages.length);

    const canvas = await html2canvas(pageEl, {
      scale: 2.5,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#FFFFFF',
      logging: false,
      width: pageEl.offsetWidth,
      height: pageEl.offsetHeight,
      onclone: (doc) => {
        const cloned = doc.querySelector<HTMLElement>(`[data-export-page="${i}"]`);
        if (cloned) {
          cloned.style.transform = 'none';
          cloned.style.boxShadow = 'none';
          cloned.style.borderRadius = '0';
          cloned.style.margin = '0';
        }
      },
    });

    const imgData = canvas.toDataURL('image/jpeg', 0.95);
    if (i > 0) {
      pdf.addPage('a4', 'portrait');
    }
    pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
  }

  const safeName = options.fileName
    .trim()
    .replace(/[^a-zA-Z0-9\u0980-\u09FF\-_ ]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 64) || 'question-paper';

  pdf.save(`${safeName}.pdf`);
}
