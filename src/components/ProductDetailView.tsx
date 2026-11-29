import {
  ArrowLeft,
  Download,
  Edit2,
  FileText,
  Package,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n/translations';
import { formatCurrency, formatDate, formatNumber } from '../lib/api';
import { exportTabularPdf, type PdfTableColumn } from '../lib/reportPdf';
import type { AuthUser, LanguageCode, Product } from '../types/wms';
import { EmptyState, PaginationBar, StatusLabel } from './ui/Common';

export interface ProductDetailPayload {
  product: Product & {
    globalQuantity: number;
    globalValue: number | null;
  };
  warehouseStock: Array<{
    _id: string;
    warehouseId: string;
    warehouseName: string;
    warehouseCode: string;
    availableQuantity: number;
    reservedQuantity: number;
    averageCost: number | null;
    totalValue: number | null;
    stockStatus?: string;
  }>;
  history: Array<{
    _id: string;
    transactionNumber: string;
    warehouseId: string;
    warehouseName: string;
    warehouseCode?: string;
    movementType: string;
    direction: 'IN' | 'OUT';
    status: string;
    quantity: number;
    previousQuantity: number;
    quantityIn: number;
    quantityOut: number;
    newQuantity: number;
    unit: string;
    unitPrice: number | null;
    totalAmount: number | null;
    supplierName?: string;
    destinationCustomer?: string;
    invoiceNumber?: string;
    referenceNumber?: string;
    reason?: string;
    notes?: string;
    performedByName?: string;
    confirmedByName?: string;
    transactionDate: string;
    createdAt: string;
  }>;
  summary?: {
    totalIn: number;
    totalOut: number;
    stockInOnly: number;
    stockOutOnly: number;
    transferIn: number;
    transferOut: number;
    adjustmentIn: number;
    adjustmentOut: number;
    remainingQuantity: number;
    transactionCount: number;
    draftCount: number;
  };
}

type TxTypeFilter = 'ALL' | 'IN' | 'OUT' | 'OTHER';

function formatTimePart(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=@\t\r]/.test(str) || (/^[+-]/.test(str) && Number.isNaN(Number(str)))) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function movementLabel(movementType: string, lang: LanguageCode): { text: string; tone: 'emerald' | 'red' | 'amber' | 'blue' } {
  switch (movementType) {
    case 'STOCK_IN':
    case 'OPENING_BALANCE':
      return { text: lang === 'so' ? 'Alaab Soo Gashay' : 'Stock In', tone: 'emerald' };
    case 'STOCK_OUT':
      return { text: lang === 'so' ? 'Alaab Baxday' : 'Stock Out', tone: 'red' };
    case 'TRANSFER_IN':
      return { text: lang === 'so' ? 'Wareejin Soo Gashay' : 'Transfer In', tone: 'emerald' };
    case 'TRANSFER_OUT':
      return { text: lang === 'so' ? 'Wareejin Baxday' : 'Transfer Out', tone: 'amber' };
    case 'ADJUSTMENT_IN':
      return { text: lang === 'so' ? 'Sixitaan (+)' : 'Adjustment (+)', tone: 'blue' };
    case 'ADJUSTMENT_OUT':
      return { text: lang === 'so' ? 'Sixitaan (-)' : 'Adjustment (-)', tone: 'amber' };
    case 'DAMAGED_STOCK':
      return { text: lang === 'so' ? 'Alaab Halaabantay' : 'Damaged Stock', tone: 'red' };
    default:
      return { text: movementType.replace(/_/g, ' '), tone: 'blue' };
  }
}

export function ProductDetailView({
  detail,
  user,
  lang,
  dateFormat,
  companyName,
  refreshing,
  onBack,
  onRefresh,
  onEditProduct,
  onOpenLabels,
  onToast,
}: {
  detail: ProductDetailPayload;
  user: AuthUser;
  lang: LanguageCode;
  dateFormat: 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY';
  companyName?: string;
  refreshing?: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onEditProduct?: (p: Product) => void;
  onOpenLabels: () => void;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}) {
  const { product, warehouseStock, history } = detail;

  const [imgFailed, setImgFailed] = useState(false);
  const [typeFilter, setTypeFilter] = useState<TxTypeFilter>('ALL');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setImgFailed(false);
    setPage(1);
  }, [product._id]);

  // Compute Stock In, Stock Out, and Remaining Total scoped by selected warehouse (or all warehouses)
  const scopedTotals = useMemo(() => {
    const relevantInv =
      warehouseFilter === 'ALL'
        ? warehouseStock
        : warehouseStock.filter((w) => String(w.warehouseId) === warehouseFilter);

    const remainingQuantity = relevantInv.reduce((sum, w) => sum + Number(w.availableQuantity || 0), 0);
    const remainingValue = relevantInv.reduce((sum, w) => sum + Number(w.totalValue || 0), 0);

    const relevantHistory =
      warehouseFilter === 'ALL'
        ? history
        : history.filter((tx) => String(tx.warehouseId) === warehouseFilter);

    let stockInOnly = 0;
    let stockOutOnly = 0;
    let transferIn = 0;
    let transferOut = 0;
    let adjustmentIn = 0;
    let adjustmentOut = 0;
    let inTxCount = 0;
    let outTxCount = 0;
    let draftCount = 0;

    for (const tx of relevantHistory) {
      if (tx.status === 'DRAFT') {
        draftCount += 1;
        continue;
      }
      if (tx.status !== 'CONFIRMED') continue;

      const qIn = Number(tx.quantityIn || 0);
      const qOut = Number(tx.quantityOut || 0);

      if (tx.movementType === 'STOCK_IN' || tx.movementType === 'OPENING_BALANCE') {
        stockInOnly += qIn || Number(tx.quantity || 0);
        inTxCount += 1;
      } else if (tx.movementType === 'STOCK_OUT') {
        stockOutOnly += qOut || Number(tx.quantity || 0);
        outTxCount += 1;
      } else if (tx.movementType === 'TRANSFER_IN') {
        transferIn += qIn;
        inTxCount += 1;
      } else if (tx.movementType === 'TRANSFER_OUT') {
        transferOut += qOut;
        outTxCount += 1;
      } else if (tx.movementType === 'ADJUSTMENT_IN') {
        adjustmentIn += qIn;
        inTxCount += 1;
      } else if (tx.movementType === 'ADJUSTMENT_OUT') {
        adjustmentOut += qOut;
        outTxCount += 1;
      } else if (tx.movementType === 'DAMAGED_STOCK') {
        if (String(tx.referenceNumber || '').startsWith('ADJ')) {
          adjustmentOut += qOut;
          outTxCount += 1;
        }
      }
    }

    const totalIn = stockInOnly + transferIn + adjustmentIn;
    const totalOut = stockOutOnly + transferOut + adjustmentOut;

    return {
      totalIn,
      totalOut,
      stockInOnly,
      stockOutOnly,
      otherIn: transferIn + adjustmentIn,
      otherOut: transferOut + adjustmentOut,
      inTxCount,
      outTxCount,
      draftCount,
      remainingQuantity,
      remainingValue,
      totalTxCount: relevantHistory.length,
    };
  }, [warehouseStock, history, warehouseFilter]);

  const filteredTransactions = useMemo(() => {
    const startMs = startDate ? new Date(startDate).getTime() : 0;
    const endMs = endDate ? new Date(`${endDate}T23:59:59.999Z`).getTime() : Infinity;
    const q = search.trim().toLowerCase();

    return history
      .filter((tx) => {
        if (warehouseFilter !== 'ALL' && String(tx.warehouseId) !== warehouseFilter) return false;
        if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;

        if (typeFilter === 'IN') {
          if (!['STOCK_IN', 'OPENING_BALANCE', 'TRANSFER_IN', 'ADJUSTMENT_IN'].includes(tx.movementType)) {
            return false;
          }
        } else if (typeFilter === 'OUT') {
          if (!['STOCK_OUT', 'TRANSFER_OUT', 'ADJUSTMENT_OUT', 'DAMAGED_STOCK'].includes(tx.movementType)) {
            return false;
          }
        } else if (typeFilter === 'OTHER') {
          if (['STOCK_IN', 'STOCK_OUT', 'OPENING_BALANCE'].includes(tx.movementType)) {
            return false;
          }
        }

        const txMs = new Date(tx.transactionDate || tx.createdAt).getTime();
        if (!Number.isNaN(txMs) && (txMs < startMs || txMs > endMs)) return false;

        if (q) {
          const hay = [
            tx.transactionNumber,
            tx.warehouseName,
            tx.supplierName,
            tx.destinationCustomer,
            tx.invoiceNumber,
            tx.referenceNumber,
            tx.performedByName,
            tx.notes,
            tx.reason,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const aTime = new Date(a.transactionDate || a.createdAt).getTime();
        const bTime = new Date(b.transactionDate || b.createdAt).getTime();
        if (aTime !== bTime) return aTime - bTime;
        const aCreated = new Date(a.createdAt).getTime();
        const bCreated = new Date(b.createdAt).getTime();
        return aCreated - bCreated;
      });
  }, [history, warehouseFilter, statusFilter, typeFilter, startDate, endDate, search]);

  const filteredTotals = useMemo(() => {
    let inSum = 0;
    let outSum = 0;
    for (const tx of filteredTransactions) {
      if (tx.status !== 'CONFIRMED') continue;
      inSum += Number(tx.quantityIn || 0);
      if (
        tx.movementType !== 'DAMAGED_STOCK' ||
        String(tx.referenceNumber || '').startsWith('ADJ')
      ) {
        outSum += Number(tx.quantityOut || 0);
      }
    }
    return { inSum, outSum };
  }, [filteredTransactions]);

  const hasActiveFilters =
    typeFilter !== 'ALL' ||
    warehouseFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    search.trim() !== '' ||
    startDate !== '' ||
    endDate !== '';

  const clearFilters = () => {
    setTypeFilter('ALL');
    setWarehouseFilter('ALL');
    setStatusFilter('ALL');
    setSearch('');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  const pageSize = 15;
  const paged = filteredTransactions.slice((page - 1) * pageSize, page * pageSize);

  const handleExportCsv = () => {
    if (filteredTransactions.length === 0) {
      onToast('info', t(lang, 'noData'));
      return;
    }

    const headers = [
      'Transaction #',
      'Date',
      'Movement Type',
      'Status',
      'Warehouse',
      'Previous Qty',
      'Stock In (+)',
      'Stock Out (-)',
      'Remaining After',
      'Unit',
      ...(user.permissions.viewValuation ? ['Unit Price', 'Total Amount'] : []),
      'Counterparty / Ref',
      'Performed By',
      'Notes',
    ];

    const rows = filteredTransactions.map((tx) => {
      const refParty = [tx.supplierName || tx.destinationCustomer, tx.invoiceNumber || tx.referenceNumber]
        .filter(Boolean)
        .join(' · ');
      return [
        tx.transactionNumber,
        `${formatDate(tx.transactionDate || tx.createdAt, dateFormat)} ${formatTimePart(tx.transactionDate || tx.createdAt)}`,
        tx.movementType,
        tx.status,
        tx.warehouseName,
        tx.status === 'CONFIRMED' ? tx.previousQuantity : '',
        tx.status === 'CONFIRMED' ? tx.quantityIn : '',
        tx.status === 'CONFIRMED' ? tx.quantityOut : '',
        tx.status === 'CONFIRMED' ? tx.newQuantity : '',
        tx.unit || product.unit,
        ...(user.permissions.viewValuation ? [tx.unitPrice ?? '', tx.totalAmount ?? ''] : []),
        refParty,
        tx.performedByName || '',
        tx.notes || tx.reason || '',
      ];
    });

    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => r.map(escapeCsvCell).join(',')),
      [],
      [
        'SUMMARY',
        product.sku,
        product.name,
        '',
        warehouseFilter === 'ALL' ? 'All Warehouses' : 'Selected Warehouse',
        '',
        scopedTotals.totalIn,
        scopedTotals.totalOut,
        scopedTotals.remainingQuantity,
        product.unit,
      ]
        .map(escapeCsvCell)
        .join(','),
    ];

    const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const objectUrl = URL.createObjectURL(blob);
    const fileName = `khayre-${product.sku.toLowerCase()}-transactions-${new Date().toISOString().slice(0, 10)}.csv`;

    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);

    onToast(
      'success',
      lang === 'so' ? `Xawaaladaha CSV waa la soo dejiyay (${fileName})` : `Product transactions CSV exported (${fileName})`
    );
  };

  const handleExportPdf = () => {
    if (filteredTransactions.length === 0) {
      onToast('info', t(lang, 'noData'));
      return;
    }

    const whLabel =
      warehouseFilter === 'ALL'
        ? t(lang, 'allWarehouses')
        : warehouseStock.find((w) => String(w.warehouseId) === warehouseFilter)?.warehouseName || warehouseFilter;
    const filterParts = [
      `${t(lang, 'warehouse')}: ${whLabel}`,
      startDate ? `${t(lang, 'dateFrom')}: ${startDate}` : '',
      endDate ? `${t(lang, 'dateTo')}: ${endDate}` : '',
      search.trim() ? `${t(lang, 'search')}: "${search.trim()}"` : '',
    ].filter(Boolean);

    const columns: PdfTableColumn[] = [
      { key: 'date', header: t(lang, 'date'), widthWeight: 1.0 },
      { key: 'txNumber', header: t(lang, 'txNumber'), widthWeight: 1.3 },
      { key: 'operation', header: t(lang, 'operationLabel'), widthWeight: 1.3 },
      { key: 'warehouseName', header: t(lang, 'warehouse'), widthWeight: 1.2 },
      { key: 'prevQty', header: t(lang, 'previousQty'), align: 'right', widthWeight: 0.7 },
      { key: 'qtyIn', header: `${t(lang, 'stockInOnlyLabel')} (+)`, align: 'right', widthWeight: 0.8 },
      { key: 'qtyOut', header: `${t(lang, 'stockOutOnlyLabel')} (-)`, align: 'right', widthWeight: 0.8 },
      { key: 'newQty', header: t(lang, 'newQty'), align: 'right', widthWeight: 0.8 },
      { key: 'partyRef', header: t(lang, 'counterpartyRef'), widthWeight: 1.4 },
      { key: 'performedBy', header: t(lang, 'performedBy'), widthWeight: 1.1 },
    ];

    const pdfRows = filteredTransactions.map((tx) => {
      const isConfirmed = tx.status === 'CONFIRMED';
      const party = [tx.supplierName || tx.destinationCustomer, tx.invoiceNumber || tx.referenceNumber]
        .filter(Boolean)
        .join(' | ');
      return {
        date: `${formatDate(tx.transactionDate || tx.createdAt, dateFormat)} ${formatTimePart(tx.transactionDate || tx.createdAt)}`.trim(),
        txNumber: tx.transactionNumber,
        operation: `${movementLabel(tx.movementType, lang).text} (${tx.status})`,
        warehouseName: tx.warehouseName,
        prevQty: isConfirmed ? formatNumber(tx.previousQuantity) : '-',
        qtyIn: isConfirmed && tx.quantityIn > 0 ? `+${formatNumber(tx.quantityIn)}` : '-',
        qtyOut: isConfirmed && tx.quantityOut > 0 ? `-${formatNumber(tx.quantityOut)}` : '-',
        newQty: isConfirmed ? formatNumber(tx.newQuantity) : '-',
        partyRef: party || tx.notes || tx.reason || '-',
        performedBy: tx.performedByName || '-',
      };
    });

    const fileName = `khayre-${product.sku.toLowerCase()}-transactions-${new Date().toISOString().slice(0, 10)}.pdf`;
    exportTabularPdf({
      title: `${product.name} (${product.sku})`,
      subtitle: `${t(lang, 'productTransactionsTitle')} | ${t(lang, 'category')}: ${product.categoryName || '-'} | ${t(lang, 'unit')}: ${product.unit}`,
      companyName,
      preparedBy: user.fullName,
      filterSummary: filterParts.join(' | '),
      filename: fileName,
      orientation: 'landscape',
      summaryItems: [
        { label: t(lang, 'totalStockInSum'), value: `+${formatNumber(scopedTotals.totalIn)} ${product.unit}` },
        { label: t(lang, 'totalStockOutSum'), value: `-${formatNumber(scopedTotals.totalOut)} ${product.unit}` },
        { label: t(lang, 'remainingStockTotal'), value: `${formatNumber(scopedTotals.remainingQuantity)} ${product.unit}` },
        ...(user.permissions.viewValuation
          ? [{ label: t(lang, 'totalValue'), value: formatCurrency(scopedTotals.remainingValue) }]
          : []),
      ],
      columns,
      rows: pdfRows,
      totalsRow: {
        date: lang === 'so' ? 'WADARTA' : 'TOTAL',
        txNumber: `${filteredTransactions.length} tx`,
        operation: '',
        warehouseName: '',
        prevQty: '',
        qtyIn: `+${formatNumber(filteredTotals.inSum)}`,
        qtyOut: `-${formatNumber(filteredTotals.outSum)}`,
        newQty: `${formatNumber(scopedTotals.remainingQuantity)} ${product.unit}`,
        partyRef: t(lang, 'remainingStockTotal'),
        performedBy: '',
      },
    });
    onToast('success', lang === 'so' ? `PDF waa la soo dejiyay (${fileName})` : `PDF exported (${fileName})`);
  };

  const remainingStatus =
    scopedTotals.remainingQuantity <= 0
      ? 'OUT_OF_STOCK'
      : scopedTotals.remainingQuantity <= Number(product.minimumStockLevel || 0)
      ? 'LOW_STOCK'
      : 'IN_STOCK';

  const remainingStatusLabel =
    remainingStatus === 'OUT_OF_STOCK'
      ? t(lang, 'outOfStock')
      : remainingStatus === 'LOW_STOCK'
      ? t(lang, 'lowStock')
      : t(lang, 'inStock');

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            {t(lang, 'backToProducts')}
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{t(lang, 'navProducts')}</span>
              <span aria-hidden="true">/</span>
              <span className="font-mono">{product.sku}</span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 truncate">
              {product.name}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {t(lang, 'refresh')}
          </button>
          {user.permissions.exportReports && (
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={filteredTransactions.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" />
              {t(lang, 'exportPdf')}
            </button>
          )}
          {user.permissions.exportReports && (
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredTransactions.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {t(lang, 'exportCsv')}
            </button>
          )}
          {user.permissions.manageProducts && onEditProduct && (
            <button
              type="button"
              onClick={() => onEditProduct(product)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Edit2 className="w-3.5 h-3.5" />
              {t(lang, 'edit')}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenLabels}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1E4E79] hover:bg-[#163A5C] rounded-md whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            {t(lang, 'printBarcodeLabels')}
          </button>
        </div>
      </div>

      {/* Product Overview Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col sm:flex-row sm:items-start gap-5">
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
            {product.imageUrl && !imgFailed ? (
              <img
                src={product.imageUrl}
                alt={product.name}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <Package className="w-8 h-8 text-slate-400" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
              <div>
                <p className="text-slate-500">{t(lang, 'sku')}</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900">{product.sku}</p>
              </div>
              <div>
                <p className="text-slate-500">{t(lang, 'barcode')}</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900">
                  {product.barcode || product.sku}
                </p>
              </div>
              <div>
                <p className="text-slate-500">{t(lang, 'category')}</p>
                <p className="mt-0.5 font-semibold text-slate-900">{product.categoryName || '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">{t(lang, 'unit')}</p>
                <p className="mt-0.5 font-semibold text-slate-900">{product.unit}</p>
              </div>
              <div>
                <p className="text-slate-500">{t(lang, 'minStockLevel')}</p>
                <p className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900">
                  {formatNumber(product.minimumStockLevel)} {product.unit}
                </p>
              </div>
              <div>
                <p className="text-slate-500">{t(lang, 'sellingPrice')}</p>
                <p className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900">
                  {formatCurrency(product.sellingPrice)}
                </p>
              </div>
            </div>

            {product.description && (
              <p className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-600 leading-relaxed">
                {product.description}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Stock In, Stock Out & Remaining Total Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">{t(lang, 'totalStockInSum')}</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            +{formatNumber(scopedTotals.totalIn)}{' '}
            <span className="text-xs font-normal text-slate-500">{product.unit}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {scopedTotals.otherIn > 0
              ? `${t(lang, 'stockInOnlyLabel')}: +${formatNumber(scopedTotals.stockInOnly)} · ${t(lang, 'transfersAdjLabel')}: +${formatNumber(scopedTotals.otherIn)}`
              : `${formatNumber(scopedTotals.inTxCount)} ${lang === 'so' ? 'xawaalad la xaqiijiyay' : 'confirmed entries'}`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">{t(lang, 'totalStockOutSum')}</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-700">
            -{formatNumber(scopedTotals.totalOut)}{' '}
            <span className="text-xs font-normal text-slate-500">{product.unit}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {scopedTotals.otherOut > 0
              ? `${t(lang, 'stockOutOnlyLabel')}: -${formatNumber(scopedTotals.stockOutOnly)} · ${t(lang, 'transfersAdjLabel')}: -${formatNumber(scopedTotals.otherOut)}`
              : `${formatNumber(scopedTotals.outTxCount)} ${lang === 'so' ? 'xawaalad la xaqiijiyay' : 'confirmed issues'}`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500">{t(lang, 'remainingStockTotal')}</p>
            <StatusLabel status={remainingStatus} label={remainingStatusLabel} />
          </div>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#1E4E79]">
            {formatNumber(scopedTotals.remainingQuantity)}{' '}
            <span className="text-xs font-normal text-slate-500">{product.unit}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {warehouseFilter === 'ALL'
              ? `${warehouseStock.length} ${lang === 'so' ? 'bakhaar' : 'warehouses'}`
              : warehouseStock.find((w) => String(w.warehouseId) === warehouseFilter)?.warehouseName || ''}
          </p>
        </div>

        {user.permissions.viewValuation ? (
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs font-medium text-slate-500">{t(lang, 'totalValue')}</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(scopedTotals.remainingValue)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
              {lang === 'so' ? 'Qiimaha Iibsiga:' : 'Base Cost:'} {formatCurrency(product.purchasePrice)} / {product.unit}
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs font-medium text-slate-500">{t(lang, 'productTransactionsTitle')}</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatNumber(scopedTotals.totalTxCount)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
              {scopedTotals.draftCount > 0
                ? `${scopedTotals.draftCount} ${t(lang, 'draft')}`
                : lang === 'so'
                ? 'Dhammaan dhaqdhaqaaqyada'
                : 'Recorded movements'}
            </p>
          </div>
        )}
      </div>

      {/* Stock Across Warehouses */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <h2 className="text-xs font-semibold text-slate-700">
            {lang === 'so' ? 'Kaydka Bakhaar Kasta' : 'Stock Across Warehouses'}
          </h2>
          {warehouseFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => {
                setWarehouseFilter('ALL');
                setPage(1);
              }}
              className="text-xs font-medium text-[#1E4E79] hover:underline whitespace-nowrap"
            >
              {t(lang, 'allWarehouses')}
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">{t(lang, 'warehouse')}</th>
                <th className="text-right px-4 py-2.5 font-semibold">{t(lang, 'availableQty')}</th>
                <th className="text-right px-4 py-2.5 font-semibold">{t(lang, 'reservedQty')}</th>
                {user.permissions.viewValuation && (
                  <>
                    <th className="text-right px-4 py-2.5 font-semibold">{t(lang, 'purchasePrice')}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{t(lang, 'totalValue')}</th>
                  </>
                )}
                <th className="text-left px-4 py-2.5 font-semibold">{t(lang, 'status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {warehouseStock.map((w) => {
                const isSelected = warehouseFilter === String(w.warehouseId);
                const wStatus =
                  w.stockStatus ||
                  (w.availableQuantity <= 0
                    ? 'OUT_OF_STOCK'
                    : w.availableQuantity <= product.minimumStockLevel
                    ? 'LOW_STOCK'
                    : 'IN_STOCK');
                return (
                  <tr
                    key={w._id}
                    onClick={() => {
                      setWarehouseFilter(isSelected ? 'ALL' : String(w.warehouseId));
                      setPage(1);
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-sky-50/40' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {w.warehouseName}{' '}
                      <span className="font-mono text-slate-500">({w.warehouseCode})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                      {formatNumber(w.availableQuantity)} {product.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                      {formatNumber(w.reservedQuantity || 0)}
                    </td>
                    {user.permissions.viewValuation && (
                      <>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatCurrency(w.averageCost)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(w.totalValue)}
                        </td>
                      </>
                    )}
                    <td className="px-4 py-2.5">
                      <StatusLabel
                        status={wStatus}
                        label={
                          wStatus === 'OUT_OF_STOCK'
                            ? t(lang, 'outOfStock')
                            : wStatus === 'LOW_STOCK'
                            ? t(lang, 'lowStock')
                            : t(lang, 'inStock')
                        }
                      />
                    </td>
                  </tr>
                );
              })}
              {warehouseStock.length === 0 && (
                <tr>
                  <td
                    colSpan={user.permissions.viewValuation ? 6 : 4}
                    className="px-4 py-4 text-center text-slate-500"
                  >
                    {t(lang, 'noData')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Product Transactions Ledger */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="font-display text-base font-bold text-slate-900">
            {t(lang, 'productTransactionsTitle')}
          </h2>

          {/* Interactive Type Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-md w-fit no-print">
            {(
              [
                { id: 'ALL', label: t(lang, 'all') },
                { id: 'IN', label: t(lang, 'stockInOnlyLabel') },
                { id: 'OUT', label: t(lang, 'stockOutOnlyLabel') },
                { id: 'OTHER', label: t(lang, 'transfersAdjLabel') },
              ] as Array<{ id: TxTypeFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setTypeFilter(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  typeFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Transaction Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 no-print">
          <div className="relative sm:col-span-2 lg:col-span-4">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={
                lang === 'so'
                  ? 'Raadi rasiid, qeybiye, macmiil, ama shaqaale...'
                  : 'Search tx #, supplier, customer, or user...'
              }
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            />
          </div>

          <select
            value={warehouseFilter}
            onChange={(e) => {
              setWarehouseFilter(e.target.value);
              setPage(1);
            }}
            className="lg:col-span-2 px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="ALL">{t(lang, 'allWarehouses')}</option>
            {warehouseStock.map((w) => (
              <option key={w.warehouseId} value={w.warehouseId}>
                {w.warehouseName}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="lg:col-span-2 px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="ALL">{t(lang, 'all')} ({t(lang, 'status')})</option>
            <option value="CONFIRMED">{t(lang, 'confirmed')}</option>
            <option value="DRAFT">{t(lang, 'draft')}</option>
            <option value="CANCELLED">Cancelled</option>
          </select>

          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            aria-label={t(lang, 'dateFrom')}
            className="lg:col-span-2 px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          />

          <div className="lg:col-span-2 flex items-center gap-2">
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              aria-label={t(lang, 'dateTo')}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            />
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                title={t(lang, 'clearFilters')}
                aria-label={t(lang, 'clearFilters')}
                className="p-2 text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Transactions Table */}
        {filteredTransactions.length === 0 ? (
          <EmptyState
            title={t(lang, 'noData')}
            description={
              hasActiveFilters
                ? lang === 'so'
                  ? 'Wax dhaqdhaqaaq ah ma jiraan shaandhada hadda jirta.'
                  : 'No transactions match your current filters.'
                : lang === 'so'
                ? 'Alaabtan weli laguma samayn wax dhaqdhaqaaq kayd ah.'
                : 'No Stock In or Stock Out transactions have been recorded for this product yet.'
            }
            actionLabel={hasActiveFilters ? t(lang, 'clearFilters') : undefined}
            onAction={hasActiveFilters ? clearFilters : undefined}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'date')}</th>
                    <th className="text-left px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'txNumber')}</th>
                    <th className="text-left px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'operationLabel')}</th>
                    <th className="text-left px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'warehouse')}</th>
                    <th className="text-right px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'previousQty')}</th>
                    <th className="text-right px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'stockInOnlyLabel')} (+)</th>
                    <th className="text-right px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'stockOutOnlyLabel')} (-)</th>
                    <th className="text-right px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'newQty')}</th>
                    <th className="text-left px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'counterpartyRef')}</th>
                    <th className="text-left px-3 py-3 font-semibold whitespace-nowrap">{t(lang, 'performedBy')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paged.map((tx) => {
                    const mv = movementLabel(tx.movementType, lang);
                    const mvColor =
                      mv.tone === 'emerald'
                        ? 'text-emerald-700'
                        : mv.tone === 'red'
                        ? 'text-red-700'
                        : mv.tone === 'amber'
                        ? 'text-amber-700'
                        : 'text-[#1E4E79]';
                    const isDraft = tx.status === 'DRAFT';
                    const isConfirmed = tx.status === 'CONFIRMED';
                    const party = [
                      tx.supplierName || tx.destinationCustomer,
                      tx.invoiceNumber || tx.referenceNumber,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <tr key={tx._id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          <div>{formatDate(tx.transactionDate || tx.createdAt, dateFormat)}</div>
                          <div className="text-[11px] text-slate-400">
                            {formatTimePart(tx.transactionDate || tx.createdAt)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {tx.transactionNumber}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className={`font-semibold ${mvColor}`}>{mv.text}</div>
                          <StatusLabel
                            status={tx.status}
                            label={
                              tx.status === 'CONFIRMED'
                                ? t(lang, 'confirmed')
                                : tx.status === 'DRAFT'
                                ? t(lang, 'draft')
                                : tx.status
                            }
                          />
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{tx.warehouseName}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                          {isConfirmed ? formatNumber(tx.previousQuantity) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {isConfirmed && tx.quantityIn > 0
                            ? `+${formatNumber(tx.quantityIn)}`
                            : isDraft && tx.direction === 'IN'
                            ? `(+${formatNumber(tx.quantity)})`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-red-700">
                          {isConfirmed && tx.quantityOut > 0
                            ? `-${formatNumber(tx.quantityOut)}`
                            : isDraft && tx.direction === 'OUT'
                            ? `(-${formatNumber(tx.quantity)})`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                          {isConfirmed ? formatNumber(tx.newQuantity) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 max-w-[200px] truncate" title={party || tx.notes || tx.reason || ''}>
                          {party || tx.notes || tx.reason || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">
                          {tx.performedByName || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-xs">
                  <tr>
                    <td colSpan={5} className="px-3 py-3 text-slate-700">
                      {lang === 'so'
                        ? `Wadarta la shaandheeyay (${filteredTransactions.length} xawaalad)`
                        : `Filtered Totals (${filteredTransactions.length} transactions)`}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-700">
                      +{formatNumber(filteredTotals.inSum)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-red-700">
                      -{formatNumber(filteredTotals.outSum)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-[#1E4E79]">
                      {formatNumber(scopedTotals.remainingQuantity)} {product.unit}
                    </td>
                    <td colSpan={2} className="px-3 py-3 text-slate-500 font-normal">
                      {t(lang, 'remainingStockTotal')}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <PaginationBar
              page={page}
              totalItems={filteredTransactions.length}
              pageSize={pageSize}
              onPageChange={setPage}
              prevLabel={t(lang, 'previous')}
              nextLabel={t(lang, 'next')}
            />
          </div>
        )}
      </div>
    </div>
  );
}
