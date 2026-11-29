import JsBarcode from 'jsbarcode';
import { FileDown, Printer } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n/translations';
import { formatCurrency } from '../lib/api';
import {
  generateWarehouseLabelsPdf,
  type LabelLayout,
  renderBarcodeDataUrl,
  sanitizeCode128Value,
} from '../lib/labelPdf';
import type { LanguageCode, Product } from '../types/wms';
import { Modal } from './ui/Common';

interface WarehouseStockRow {
  _id: string;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  availableQuantity: number;
}

export function ProductLabelModal({
  open,
  onClose,
  product,
  warehouseStock,
  lang,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  product: Product;
  warehouseStock: WarehouseStockRow[];
  lang: LanguageCode;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}) {
  const hasDistinctBarcode =
    Boolean(product.barcode?.trim()) && product.barcode.trim() !== product.sku.trim();

  const [barcodeSource, setBarcodeSource] = useState<'barcode' | 'sku'>(
    product.barcode?.trim() ? 'barcode' : 'sku'
  );
  const [layout, setLayout] = useState<LabelLayout>('A4_2X5');
  const [quantity, setQuantity] = useState<number>(10);
  const [selectedWarehouse, setSelectedWarehouse] = useState<string>('GENERAL');
  const [includePrice, setIncludePrice] = useState<boolean>(true);
  const [includeMeta, setIncludeMeta] = useState<boolean>(true);
  const [generating, setGenerating] = useState<boolean>(false);

  const previewSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (open) {
      setBarcodeSource(product.barcode?.trim() ? 'barcode' : 'sku');
    }
  }, [open, product._id, product.barcode]);

  const rawBarcodeValue =
    barcodeSource === 'barcode' && product.barcode?.trim() ? product.barcode.trim() : product.sku;
  const activeBarcodeValue = sanitizeCode128Value(rawBarcodeValue, product.sku);

  const warehouseLabelText = useMemo(() => {
    if (selectedWarehouse === 'GENERAL') return '';
    return selectedWarehouse;
  }, [selectedWarehouse]);

  const barcodeImage = useMemo(() => {
    if (!open || typeof document === 'undefined') return null;
    try {
      return renderBarcodeDataUrl(activeBarcodeValue, product.sku, {
        barWidth: 2,
        barHeight: layout === 'A4_3X6' ? 48 : 58,
        fontSize: layout === 'A4_3X6' ? 13 : 14,
      });
    } catch {
      return null;
    }
  }, [open, activeBarcodeValue, product.sku, layout]);

  useEffect(() => {
    if (!open || !previewSvgRef.current) return;
    try {
      JsBarcode(previewSvgRef.current, activeBarcodeValue, {
        format: 'CODE128',
        width: 1.8,
        height: 48,
        displayValue: true,
        font: 'monospace',
        fontOptions: 'bold',
        fontSize: 12,
        textMargin: 3,
        margin: 4,
        background: '#ffffff',
        lineColor: '#0f172a',
      });
    } catch {
      // ignore invalid preview render
    }
  }, [open, activeBarcodeValue, layout, includePrice, includeMeta, selectedWarehouse]);

  const clampedQty = Math.max(1, Math.min(60, Math.floor(quantity || 1)));

  const handleDownloadPdf = () => {
    setGenerating(true);
    try {
      const result = generateWarehouseLabelsPdf({
        product,
        barcodeValue: activeBarcodeValue,
        quantity: clampedQty,
        layout,
        warehouseText: warehouseLabelText || undefined,
        includePrice,
        includeMeta,
        companyName: 'KHAYRE WMS',
      });
      onToast(
        'success',
        lang === 'so'
          ? `PDF calaamadaha waa la soo dejiyay (${result.fileName})`
          : `Barcode labels PDF downloaded (${result.fileName})`
      );
    } catch (err: any) {
      onToast('error', err?.message || 'Failed to generate barcode PDF');
    } finally {
      setGenerating(false);
    }
  };

  const handleNativePrint = () => {
    window.print();
  };

  const handleLayoutChange = (nextLayout: LabelLayout) => {
    setLayout(nextLayout);
    if (nextLayout === 'A4_2X5' && (quantity === 18 || quantity === 1)) setQuantity(10);
    if (nextLayout === 'A4_3X6' && (quantity === 10 || quantity === 1)) setQuantity(18);
    if (nextLayout === 'THERMAL_100X50' && (quantity === 10 || quantity === 18)) setQuantity(1);
  };

  const presetCounts = layout === 'A4_3X6' ? [1, 6, 18, 36] : layout === 'THERMAL_100X50' ? [1, 4, 10, 20] : [1, 4, 10, 20];

  return (
    <>
      <Modal
        open={open}
        title={`${t(lang, 'printBarcodeLabels')} — ${product.sku}`}
        onClose={onClose}
        maxWidth="max-w-3xl"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Configuration Controls */}
          <div className="md:col-span-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {t(lang, 'barcodeSource')} (CODE128)
              </label>
              {hasDistinctBarcode ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBarcodeSource('barcode')}
                    className={`px-3 py-2 text-left text-xs border rounded-md transition-colors ${
                      barcodeSource === 'barcode'
                        ? 'border-[#1E4E79] bg-[#1E4E79]/5 text-[#1E4E79] font-semibold'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-[11px] text-slate-500">{t(lang, 'barcode')}</span>
                    <span className="font-mono truncate block">{product.barcode}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarcodeSource('sku')}
                    className={`px-3 py-2 text-left text-xs border rounded-md transition-colors ${
                      barcodeSource === 'sku'
                        ? 'border-[#1E4E79] bg-[#1E4E79]/5 text-[#1E4E79] font-semibold'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-[11px] text-slate-500">{t(lang, 'sku')}</span>
                    <span className="font-mono truncate block">{product.sku}</span>
                  </button>
                </div>
              ) : (
                <div className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md font-mono text-slate-800 flex items-center justify-between">
                  <span>{activeBarcodeValue}</span>
                  <span className="text-[11px] text-slate-500 font-sans">
                    {product.barcode?.trim() ? t(lang, 'barcode') : t(lang, 'sku')}
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {t(lang, 'labelLayout')}
              </label>
              <select
                value={layout}
                onChange={(e) => handleLayoutChange(e.target.value as LabelLayout)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="A4_2X5">
                  {lang === 'so' ? 'Warqad A4 (2 × 5 — 10 calaamad/bog)' : 'A4 Sheet (2 × 5 — 10 labels/page)'}
                </option>
                <option value="A4_3X6">
                  {lang === 'so' ? 'Warqad A4 Yar (3 × 6 — 18 calaamad/bog)' : 'A4 Compact (3 × 6 — 18 labels/page)'}
                </option>
                <option value="THERMAL_100X50">
                  {lang === 'so' ? 'Daabacaha Thermal (100 × 50 mm)' : 'Thermal Label Roll (100 × 50 mm)'}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {t(lang, 'labelQuantity')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Math.min(60, Number(e.target.value) || 1)))}
                  className="w-24 px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
                <div className="flex items-center gap-1.5 flex-wrap">
                  {presetCounts.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuantity(preset)}
                      className={`px-2.5 py-2 text-xs font-mono tabular-nums border rounded-md transition-colors ${
                        clampedQty === preset
                          ? 'bg-[#1E4E79] text-white border-[#1E4E79]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {t(lang, 'warehouseTag')}
              </label>
              <select
                value={selectedWarehouse}
                onChange={(e) => setSelectedWarehouse(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="GENERAL">{t(lang, 'generalWarehouse')}</option>
                {warehouseStock.map((w) => (
                  <option key={w._id || w.warehouseId} value={`${w.warehouseName} (${w.warehouseCode})`}>
                    {w.warehouseName} ({w.warehouseCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includePrice}
                  onChange={(e) => setIncludePrice(e.target.checked)}
                  className="rounded border-slate-300 text-[#1E4E79]"
                />
                <span>
                  {t(lang, 'includeSellingPrice')} ({formatCurrency(product.sellingPrice)})
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeMeta}
                  onChange={(e) => setIncludeMeta(e.target.checked)}
                  className="rounded border-slate-300 text-[#1E4E79]"
                />
                <span>{t(lang, 'includeCategoryUnit')}</span>
              </label>
            </div>
          </div>

          {/* Live Warehouse Label Preview */}
          <div className="md:col-span-6 flex flex-col justify-between bg-slate-50 border border-slate-200 rounded-lg p-4">
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-700">{t(lang, 'labelPreview')}</span>
                <span className="text-[11px] font-mono text-slate-500">
                  {layout === 'THERMAL_100X50' ? '100 × 50 mm' : layout === 'A4_3X6' ? '59 × 42 mm' : '92 × 51 mm'}
                </span>
              </div>

              <div className="bg-white border border-slate-300 rounded shadow-xs overflow-hidden max-w-sm mx-auto">
                <div className="h-1.5 bg-[#1E4E79]" />
                <div className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 text-[10px]">
                    <span className="font-bold tracking-wide text-[#1E4E79]">KHAYRE WMS</span>
                    <span className="font-mono font-semibold text-slate-600 truncate">
                      {warehouseLabelText || product.sku}
                    </span>
                  </div>

                  <div>
                    <p className="font-display font-bold text-sm text-slate-900 leading-snug line-clamp-2">
                      {product.name}
                    </p>
                    <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-600">
                      <span className="truncate">
                        SKU: <span className="font-mono">{product.sku}</span>
                        {includeMeta && ` · ${product.unit}`}
                        {includeMeta && product.categoryName ? ` · ${product.categoryName}` : ''}
                      </span>
                      {includePrice && (
                        <span className="font-mono font-bold text-slate-900 shrink-0">
                          {formatCurrency(product.sellingPrice)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-1 flex justify-center bg-white">
                    <svg ref={previewSvgRef} className="max-w-full h-auto" />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleNativePrint}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                {t(lang, 'print')}
              </button>
              <button
                type="button"
                disabled={generating}
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E4E79] hover:bg-[#163A5C] rounded-md whitespace-nowrap disabled:opacity-50"
              >
                <FileDown className="w-4 h-4" />
                {t(lang, 'downloadPdfLabels')} ({clampedQty})
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Dedicated Print-Only Label Sheet rendered outside Modal (.no-print) */}
      {open && barcodeImage && (
        <div className="hidden print-only bg-white text-slate-900">
          <div
            className={
              layout === 'THERMAL_100X50'
                ? 'space-y-2'
                : layout === 'A4_3X6'
                ? 'grid grid-cols-3 gap-3'
                : 'grid grid-cols-2 gap-4'
            }
          >
            {Array.from({ length: clampedQty }).map((_, idx) => (
              <div
                key={idx}
                className={`border border-slate-300 bg-white overflow-hidden break-inside-avoid ${
                  layout === 'THERMAL_100X50' ? 'w-[98mm] h-[48mm] page-break-after-always' : ''
                }`}
              >
                <div className="h-1 bg-[#1E4E79]" />
                <div className={layout === 'A4_3X6' ? 'p-2.5 space-y-1.5' : 'p-3 space-y-1.5'}>
                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200 text-[9px]">
                    <span className="font-bold text-[#1E4E79]">KHAYRE WMS</span>
                    <span className="font-mono font-semibold text-slate-600 truncate">
                      {warehouseLabelText || product.sku}
                    </span>
                  </div>

                  <div>
                    <p
                      className={`font-bold text-slate-900 leading-tight line-clamp-2 ${
                        layout === 'A4_3X6' ? 'text-[11px]' : 'text-xs'
                      }`}
                    >
                      {product.name}
                    </p>
                    <div className="flex items-center justify-between gap-1.5 mt-0.5 text-[10px] text-slate-600">
                      <span className="truncate">
                        SKU: <span className="font-mono">{product.sku}</span>
                        {includeMeta && ` · ${product.unit}`}
                        {includeMeta && layout !== 'A4_3X6' && product.categoryName
                          ? ` · ${product.categoryName}`
                          : ''}
                      </span>
                      {includePrice && (
                        <span className="font-mono font-bold text-slate-900 shrink-0">
                          {formatCurrency(product.sellingPrice)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-0.5 flex justify-center">
                    <img
                      src={barcodeImage.dataUrl}
                      alt={activeBarcodeValue}
                      className={layout === 'A4_3X6' ? 'max-h-12 w-auto object-contain' : 'max-h-14 w-auto object-contain'}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
