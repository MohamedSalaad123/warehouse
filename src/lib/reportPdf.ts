import { jsPDF } from 'jspdf';

export interface PdfTableColumn {
  key: string;
  header: string;
  align?: 'left' | 'right';
  widthWeight?: number;
}

export interface PdfSummaryItem {
  label: string;
  value: string;
}

export interface TabularPdfOptions {
  title: string;
  subtitle?: string;
  companyName?: string;
  preparedBy?: string;
  filterSummary?: string;
  filename: string;
  orientation?: 'portrait' | 'landscape' | 'auto';
  columns: PdfTableColumn[];
  rows: Array<Record<string, unknown>>;
  totalsRow?: Record<string, unknown>;
  summaryItems?: PdfSummaryItem[];
}

function pdfSafeText(value: unknown): string {
  if (value === null || value === undefined) return '-';
  const raw = String(value).trim();
  if (!raw) return '-';
  return raw
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00B7/g, '|')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ');
}

function formatGeneratedTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function exportTabularPdf(options: TabularPdfOptions): void {
  const orientation =
    options.orientation && options.orientation !== 'auto'
      ? options.orientation
      : options.columns.length >= 7
      ? 'landscape'
      : 'portrait';

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const topMargin = 12;
  const bottomMargin = 15;
  const usableWidth = pageWidth - marginX * 2;

  const totalWeight = options.columns.reduce((sum, col) => sum + (col.widthWeight ?? 1), 0) || 1;
  const colWidths = options.columns.map((col) => ((col.widthWeight ?? 1) / totalWeight) * usableWidth);

  const company = pdfSafeText(options.companyName || 'Khayre Warehouse Management System').toUpperCase();
  const generatedAt = formatGeneratedTimestamp();

  const drawPageChrome = (isFirstPage: boolean): number => {
    // Top steel-blue accent bar
    doc.setFillColor(30, 78, 121);
    doc.rect(0, 0, pageWidth, 2.2, 'F');

    let y = topMargin;

    // Company + Generated timestamp row
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 78, 121);
    doc.text(company, marginX, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    const metaRight = options.preparedBy
      ? `${pdfSafeText(options.preparedBy)} | ${generatedAt}`
      : generatedAt;
    doc.text(metaRight, pageWidth - marginX, y, { align: 'right' });

    y += 5.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isFirstPage ? 14 : 11);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(options.title), marginX, y);

    if (isFirstPage && options.subtitle) {
      y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      const subLines = doc.splitTextToSize(pdfSafeText(options.subtitle), usableWidth).slice(0, 2);
      doc.text(subLines, marginX, y);
      y += subLines.length * 3.8;
    } else {
      y += 2;
    }

    if (isFirstPage && options.filterSummary) {
      y += 2;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      const filterLines = doc.splitTextToSize(pdfSafeText(options.filterSummary), usableWidth).slice(0, 2);
      doc.text(filterLines, marginX, y);
      y += filterLines.length * 3.5;
    }

    y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 4;

    if (isFirstPage && options.summaryItems && options.summaryItems.length > 0) {
      const count = options.summaryItems.length;
      const gap = 3;
      const boxW = (usableWidth - gap * (count - 1)) / count;
      const boxH = 13.5;

      options.summaryItems.forEach((item, idx) => {
        const bx = marginX + idx * (boxW + gap);
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.25);
        doc.roundedRect(bx, y, boxW, boxH, 1.2, 1.2, 'FD');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(100, 116, 139);
        const lbl = doc.splitTextToSize(pdfSafeText(item.label), boxW - 5)[0] || '';
        doc.text(lbl, bx + 2.5, y + 4.5);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(15, 23, 42);
        const val = doc.splitTextToSize(pdfSafeText(item.value), boxW - 5)[0] || '';
        doc.text(val, bx + 2.5, y + 10.2);
      });

      y += boxH + 4.5;
    }

    return y;
  };

  const fontSize = options.columns.length >= 9 ? 7.2 : options.columns.length >= 7 ? 7.8 : 8.3;
  const lineHeight = fontSize * 0.44 + 0.6;
  const cellPadX = 2;
  const cellPadY = 2;

  const drawTableHeader = (y: number): number => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fontSize);

    const wrappedHeaders = options.columns.map((col, i) =>
      doc.splitTextToSize(pdfSafeText(col.header), Math.max(8, colWidths[i] - cellPadX * 2))
    );
    const maxLines = Math.max(1, ...wrappedHeaders.map((lines) => lines.length));
    const headerH = maxLines * lineHeight + cellPadY * 2;

    doc.setFillColor(241, 245, 249); // slate-100
    doc.setDrawColor(30, 78, 121);
    doc.rect(marginX, y, usableWidth, headerH, 'F');
    doc.setLineWidth(0.45);
    doc.line(marginX, y + headerH, pageWidth - marginX, y + headerH);

    doc.setTextColor(15, 23, 42);
    let cx = marginX;
    options.columns.forEach((col, i) => {
      const lines = wrappedHeaders[i];
      const textX = col.align === 'right' ? cx + colWidths[i] - cellPadX : cx + cellPadX;
      lines.forEach((line: string, lineIdx: number) => {
        const ty = y + cellPadY + lineHeight * (lineIdx + 0.78);
        doc.text(line, textX, ty, col.align === 'right' ? { align: 'right' } : undefined);
      });
      cx += colWidths[i];
    });

    return y + headerH;
  };

  let cursorY = drawPageChrome(true);
  cursorY = drawTableHeader(cursorY);

  const renderRow = (row: Record<string, unknown>, rowIndex: number, isTotals = false) => {
    doc.setFont('helvetica', isTotals ? 'bold' : 'normal');
    doc.setFontSize(fontSize);

    const wrappedCells = options.columns.map((col, i) => {
      const text = pdfSafeText(row[col.key]);
      return doc.splitTextToSize(text, Math.max(8, colWidths[i] - cellPadX * 2)).slice(0, 4);
    });

    const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
    const rowH = maxLines * lineHeight + cellPadY * 2;

    if (cursorY + rowH > pageHeight - bottomMargin) {
      doc.addPage();
      cursorY = drawPageChrome(false);
      cursorY = drawTableHeader(cursorY);
      doc.setFont('helvetica', isTotals ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
    }

    if (isTotals) {
      doc.setFillColor(241, 245, 249);
      doc.rect(marginX, cursorY, usableWidth, rowH, 'F');
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.35);
      doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
    } else if (rowIndex % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(marginX, cursorY, usableWidth, rowH, 'F');
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(marginX, cursorY + rowH, pageWidth - marginX, cursorY + rowH);

    doc.setTextColor(isTotals ? 15 : 30, isTotals ? 23 : 41, isTotals ? 42 : 59);
    let cx = marginX;
    options.columns.forEach((col, i) => {
      const lines = wrappedCells[i];
      const textX = col.align === 'right' ? cx + colWidths[i] - cellPadX : cx + cellPadX;
      lines.forEach((line: string, lineIdx: number) => {
        const ty = cursorY + cellPadY + lineHeight * (lineIdx + 0.78);
        doc.text(line, textX, ty, col.align === 'right' ? { align: 'right' } : undefined);
      });
      cx += colWidths[i];
    });

    cursorY += rowH;
  };

  options.rows.forEach((row, idx) => renderRow(row, idx, false));

  if (options.totalsRow) {
    renderRow(options.totalsRow, options.rows.length, true);
  }

  // Add page numbers on all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footerY = pageHeight - 7.5;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(marginX, footerY - 3.5, pageWidth - marginX, footerY - 3.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${company} - Official Record`, marginX, footerY);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, footerY, { align: 'right' });
  }

  doc.save(options.filename);
}
