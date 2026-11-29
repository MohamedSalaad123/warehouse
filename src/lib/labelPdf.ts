import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import { formatCurrency } from './api';

export type LabelLayout = 'A4_2X5' | 'A4_3X6' | 'THERMAL_100X50';

export interface WarehouseLabelOptions {
  product: {
    name: string;
    sku: string;
    barcode?: string;
    unit: string;
    categoryName?: string;
    brand?: string;
    sellingPrice?: number;
  };
  barcodeValue: string;
  quantity: number;
  layout: LabelLayout;
  warehouseText?: string;
  includePrice?: boolean;
  includeMeta?: boolean;
  companyName?: string;
}

export function sanitizeCode128Value(raw: string, fallbackSku: string): string {
  const trimmed = (raw || '').trim();
  // CODE128 supports printable ASCII (32..126)
  const ascii = trimmed.replace(/[^\x20-\x7E]/g, '');
  if (ascii.length > 0) return ascii;
  const skuAscii = (fallbackSku || 'ITEM-001').trim().replace(/[^\x20-\x7E]/g, '');
  return skuAscii || 'ITEM-001';
}

export function renderBarcodeDataUrl(
  rawCode: string,
  fallbackSku: string,
  options?: { barWidth?: number; barHeight?: number; fontSize?: number }
): { dataUrl: string; width: number; height: number; encodedValue: string } {
  const encodedValue = sanitizeCode128Value(rawCode, fallbackSku);
  const canvas = document.createElement('canvas');

  JsBarcode(canvas, encodedValue, {
    format: 'CODE128',
    width: options?.barWidth ?? 2,
    height: options?.barHeight ?? 58,
    displayValue: true,
    font: 'monospace',
    fontOptions: 'bold',
    fontSize: options?.fontSize ?? 14,
    textMargin: 3,
    margin: 6,
    background: '#ffffff',
    lineColor: '#0f172a',
  });

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
    encodedValue,
  };
}

function drawLabelOnPdf(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  barcodeImg: { dataUrl: string; width: number; height: number },
  opts: WarehouseLabelOptions,
  compact: boolean
) {
  const pad = compact ? 2.5 : 3.5;
  const innerW = w - pad * 2;
  const company = (opts.companyName || 'KHAYRE WMS').toUpperCase();

  // Outer cut border
  doc.setDrawColor(203, 213, 225); // slate-300
  doc.setLineWidth(0.25);
  doc.rect(x, y, w, h);

  // Top dark steel-blue accent bar
  doc.setFillColor(30, 78, 121); // #1E4E79
  doc.rect(x, y, w, compact ? 1.1 : 1.4, 'F');

  // Header row: Company left, Warehouse or SKU right
  const headerY = y + pad + (compact ? 2.2 : 2.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 6.2 : 7);
  doc.setTextColor(30, 78, 121);
  doc.text(company, x + pad, headerY);

  if (opts.warehouseText) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 5.8 : 6.6);
    doc.setTextColor(71, 85, 105);
    const whTrunc = doc.splitTextToSize(opts.warehouseText, innerW * 0.55)[0] || opts.warehouseText;
    doc.text(whTrunc, x + w - pad, headerY, { align: 'right' });
  } else {
    doc.setFont('courier', 'bold');
    doc.setFontSize(compact ? 6 : 6.8);
    doc.setTextColor(71, 85, 105);
    doc.text(opts.product.sku, x + w - pad, headerY, { align: 'right' });
  }

  // Divider line under header
  const divY = headerY + (compact ? 1.4 : 1.8);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.line(x + pad, divY, x + w - pad, divY);

  // Product Name (up to 2 lines)
  const nameStartY = divY + (compact ? 3.4 : 4.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 8 : 9.5);
  doc.setTextColor(15, 23, 42);
  const nameLines = doc.splitTextToSize(opts.product.name, innerW).slice(0, 2);
  const lineSpacing = compact ? 3.3 : 3.9;
  nameLines.forEach((line: string, idx: number) => {
    doc.text(line, x + pad, nameStartY + idx * lineSpacing);
  });

  // Metadata + Price row
  const metaY = nameStartY + (nameLines.length > 1 ? lineSpacing * 1.9 : lineSpacing * 1.1) + (compact ? 0.8 : 1.2);
  const metaParts: string[] = [`SKU: ${opts.product.sku}`];
  if (opts.includeMeta !== false) {
    metaParts.push(opts.product.unit);
    if (!compact && opts.product.categoryName) {
      metaParts.push(opts.product.categoryName);
    }
  }

  const showPrice = Boolean(opts.includePrice && typeof opts.product.sellingPrice === 'number');
  const priceText = showPrice ? formatCurrency(opts.product.sellingPrice!) : '';

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(compact ? 6.2 : 7.2);
  doc.setTextColor(71, 85, 105);
  const maxMetaW = showPrice ? innerW * 0.72 : innerW;
  const metaLine = doc.splitTextToSize(metaParts.join(' · '), maxMetaW)[0] || metaParts[0];
  doc.text(metaLine, x + pad, metaY);

  if (showPrice) {
    doc.setFont('courier', 'bold');
    doc.setFontSize(compact ? 7 : 8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(priceText, x + w - pad, metaY, { align: 'right' });
  }

  // Barcode image fitted into lower region
  const barcodeTopY = metaY + (compact ? 1.8 : 2.4);
  const availH = Math.max(10, y + h - pad * 0.7 - barcodeTopY);
  const imgAspect = barcodeImg.width / Math.max(1, barcodeImg.height);

  let drawW = innerW;
  let drawH = drawW / imgAspect;
  if (drawH > availH) {
    drawH = availH;
    drawW = drawH * imgAspect;
  }

  const imgX = x + (w - drawW) / 2;
  const imgY = barcodeTopY + (availH - drawH) / 2;
  doc.addImage(barcodeImg.dataUrl, 'PNG', imgX, imgY, drawW, drawH);
}

export function generateWarehouseLabelsPdf(opts: WarehouseLabelOptions): { fileName: string; pageCount: number } {
  const count = Math.max(1, Math.min(60, Math.floor(opts.quantity || 1)));
  const barcodeImg = renderBarcodeDataUrl(opts.barcodeValue, opts.product.sku, {
    barWidth: 2,
    barHeight: opts.layout === 'A4_3X6' ? 50 : 60,
    fontSize: opts.layout === 'A4_3X6' ? 13 : 15,
  });

  const safeSku = (opts.product.sku || 'product').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safeSku}-warehouse-labels.pdf`;

  if (opts.layout === 'THERMAL_100X50') {
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: [100, 50],
    });

    for (let i = 0; i < count; i++) {
      if (i > 0) doc.addPage([100, 50], 'landscape');
      drawLabelOnPdf(doc, 1.5, 1.5, 97, 47, barcodeImg, opts, false);
    }

    doc.save(fileName);
    return { fileName, pageCount: count };
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const cols = opts.layout === 'A4_3X6' ? 3 : 2;
  const rows = opts.layout === 'A4_3X6' ? 6 : 5;
  const perPage = cols * rows;

  const marginX = 10;
  const marginY = 11;
  const gapX = 6;
  const gapY = 5;

  const pageW = 210;
  const pageH = 297;
  const cellW = (pageW - marginX * 2 - gapX * (cols - 1)) / cols;
  const cellH = (pageH - marginY * 2 - gapY * (rows - 1)) / rows;
  const compact = opts.layout === 'A4_3X6';

  for (let i = 0; i < count; i++) {
    const indexOnPage = i % perPage;
    if (i > 0 && indexOnPage === 0) {
      doc.addPage('a4', 'portrait');
    }
    const col = indexOnPage % cols;
    const row = Math.floor(indexOnPage / cols);
    const x = marginX + col * (cellW + gapX);
    const y = marginY + row * (cellH + gapY);

    drawLabelOnPdf(doc, x, y, cellW, cellH, barcodeImg, opts, compact);
  }

  doc.save(fileName);
  return { fileName, pageCount: Math.ceil(count / perPage) };
}
