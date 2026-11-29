import { Check, Edit2, Eye, FileSpreadsheet, FileText, Plus, Printer, Search, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n/translations';
import {
  apiRequest,
  downloadAuthenticatedFile,
  formatCurrency,
  formatDate,
  formatNumber,
} from '../lib/api';
import { exportTabularPdf, type PdfTableColumn } from '../lib/reportPdf';
import type {
  AuthUser,
  LanguageCode,
  Product,
  StockTransaction,
  Supplier,
  Warehouse,
} from '../types/wms';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  PaginationBar,
  StatusLabel,
  TableSkeleton,
} from '../components/ui/Common';
import { SearchableSelect, type SearchableOption } from '../components/ui/SearchableSelect';

interface BatchLineItem {
  key: string;
  productId: string;
  quantity: number;
  purchasePrice: number;
}

function makeLineKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function StockInOutView({
  mode,
  user,
  lang,
  dateFormat,
  companyName,
  onToast,
}: {
  mode: 'IN' | 'OUT';
  user: AuthUser;
  lang: LanguageCode;
  dateFormat: 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY';
  companyName: string;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}) {
  const endpoint = mode === 'IN' ? '/api/stock-in' : '/api/stock-out';
  const canCreate = mode === 'IN' ? user.permissions.stockIn : user.permissions.stockOut;

  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [inventoryMap, setInventoryMap] = useState<Map<string, number>>(new Map());
  const [avgCostMap, setAvgCostMap] = useState<Map<string, number>>(new Map());

  const [loading, setLoading] = useState(true);
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const formRef = useRef<HTMLFormElement>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<StockTransaction | null>(null);
  const [hidePriceOnEdit, setHidePriceOnEdit] = useState(false);
  const [form, setForm] = useState({
    warehouseId: '',
    productId: '',
    quantity: 1,
    purchasePrice: 0,
    supplierId: '',
    invoiceNumber: '',
    destinationCustomer: '',
    referenceNumber: '',
    reason: '',
    notes: '',
    attachmentName: '',
  });
  const [batchLines, setBatchLines] = useState<BatchLineItem[]>([]);
  const [saving, setSaving] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState<StockTransaction | null>(null);
  const [voucherTx, setVoucherTx] = useState<StockTransaction | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (warehouseFilter !== 'ALL') params.set('warehouseId', warehouseFilter);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (search) params.set('search', search);

      const [txRes, whRes, prodRes, supRes, invRes] = await Promise.all([
        apiRequest(`${endpoint}?${params.toString()}`),
        apiRequest('/api/warehouses'),
        apiRequest('/api/products'),
        mode === 'IN' ? apiRequest('/api/suppliers') : Promise.resolve({ data: [] }),
        apiRequest('/api/inventory?view=warehouse'),
      ]);

      setTransactions(txRes.data || []);
      setWarehouses((whRes.data || []).filter((w: Warehouse) => w.status === 'ACTIVE'));
      setProducts((prodRes.data || []).filter((p: Product) => p.status === 'ACTIVE'));
      setSuppliers(supRes.data || []);

      const map = new Map<string, number>();
      const costMap = new Map<string, number>();
      for (const row of invRes.data || []) {
        const key = `${row.warehouseId}:${row.productId}`;
        map.set(key, Number(row.availableQuantity || 0));
        if (row.averageCost !== null && row.averageCost !== undefined) {
          costMap.set(key, Number(row.averageCost));
        }
      }
      setInventoryMap(map);
      setAvgCostMap(costMap);
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [mode, warehouseFilter, statusFilter, search]);

  const productMap = useMemo(() => new Map(products.map((p) => [p._id, p])), [products]);

  const warehouseFilterOptions = useMemo<SearchableOption[]>(
    () => [
      { value: 'ALL', label: t(lang, 'allWarehouses'), searchText: 'all warehouses dhammaan bakhaarada' },
      ...warehouses.map((w) => ({
        value: w._id,
        label: w.name,
        sublabel: w.code,
        searchText: `${w.name} ${w.code} ${w.location || ''}`,
      })),
    ],
    [warehouses, lang]
  );

  const warehouseFormOptions = useMemo<SearchableOption[]>(
    () =>
      warehouses.map((w) => ({
        value: w._id,
        label: `${w.name} (${w.code})`,
        sublabel: w.location || undefined,
        searchText: `${w.name} ${w.code} ${w.location || ''}`,
      })),
    [warehouses]
  );

  const supplierOptions = useMemo<SearchableOption[]>(
    () =>
      suppliers.map((s) => ({
        value: s._id,
        label: `${s.companyName} (${s.name})`,
        sublabel: s.phone || s.contactPerson || undefined,
        searchText: `${s.companyName} ${s.name} ${s.contactPerson || ''} ${s.phone || ''}`,
      })),
    [suppliers]
  );

  const productOptions = useMemo<SearchableOption[]>(
    () =>
      products.map((p) => {
        const avail = form.warehouseId ? inventoryMap.get(`${form.warehouseId}:${p._id}`) ?? 0 : undefined;
        return {
          value: p._id,
          label: `${p.name} (${p.sku})`,
          sublabel: `${p.categoryName ? `${p.categoryName} · ` : ''}${p.unit}${p.barcode ? ` · ${p.barcode}` : ''}`,
          rightText:
            mode === 'OUT' && avail !== undefined
              ? `${formatNumber(avail)} ${p.unit}`
              : user.permissions.viewValuation
              ? formatCurrency(p.purchasePrice)
              : p.unit,
          searchText: `${p.name} ${p.sku} ${p.barcode || ''} ${p.brand || ''} ${p.categoryName || ''}`,
        };
      }),
    [products, form.warehouseId, inventoryMap, mode, user.permissions.viewValuation]
  );

  const openCreate = () => {
    setEditingTx(null);
    setHidePriceOnEdit(false);
    const defaultWh = user.assignedWarehouseId || warehouses[0]?._id || '';
    setForm({
      warehouseId: defaultWh,
      productId: '',
      quantity: 1,
      purchasePrice: 0,
      supplierId: '',
      invoiceNumber: '',
      destinationCustomer: '',
      referenceNumber: '',
      reason: '',
      notes: '',
      attachmentName: '',
    });
    setBatchLines([
      {
        key: makeLineKey(),
        productId: '',
        quantity: 1,
        purchasePrice: 0,
      },
    ]);
    setFormOpen(true);
  };

  const openEditTx = (tx: StockTransaction) => {
    setEditingTx(tx);
    setHidePriceOnEdit(tx.unitPrice === null || tx.unitPrice === undefined);
    setForm({
      warehouseId: tx.warehouseId,
      productId: tx.productId,
      quantity: tx.quantity,
      purchasePrice: tx.unitPrice ?? 0,
      supplierId: tx.supplierId || '',
      invoiceNumber: tx.invoiceNumber || '',
      destinationCustomer: tx.destinationCustomer || '',
      referenceNumber: tx.referenceNumber || '',
      reason: tx.reason || '',
      notes: tx.notes || '',
      attachmentName: tx.attachmentName || '',
    });
    setBatchLines([]);
    setFormOpen(true);
  };

  const addBatchLine = () => {
    setBatchLines((prev) => [
      ...prev,
      {
        key: makeLineKey(),
        productId: '',
        quantity: 1,
        purchasePrice: 0,
      },
    ]);
  };

  const removeBatchLine = (key: string) => {
    setBatchLines((prev) => (prev.length <= 1 ? prev : prev.filter((item) => item.key !== key)));
  };

  const updateBatchLine = (key: string, patch: Partial<BatchLineItem>) => {
    setBatchLines((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };

  const selectedProduct = products.find((p) => p._id === form.productId);
  const rawAvailableStock = inventoryMap.get(`${form.warehouseId}:${form.productId}`) ?? 0;
  const effectiveAvailableStock =
    mode === 'OUT' &&
    editingTx?.status === 'CONFIRMED' &&
    form.warehouseId === editingTx.warehouseId &&
    form.productId === editingTx.productId
      ? rawAvailableStock + Number(editingTx.quantity || 0)
      : rawAvailableStock;

  // Batch totals & duplicate-product stock allocation tracking
  const batchStats = useMemo(() => {
    let totalQty = 0;
    let totalAmount = 0;
    const requestedByProduct = new Map<string, number>();

    for (const line of batchLines) {
      const qty = Number(line.quantity || 0);
      if (line.productId && qty > 0) {
        totalQty += qty;
        requestedByProduct.set(line.productId, (requestedByProduct.get(line.productId) || 0) + qty);
        if (mode === 'IN') {
          totalAmount += qty * Number(line.purchasePrice || 0);
        } else {
          const prod = productMap.get(line.productId);
          const avg = avgCostMap.get(`${form.warehouseId}:${line.productId}`) ?? prod?.purchasePrice ?? 0;
          totalAmount += qty * avg;
        }
      }
    }

    return { totalQty, totalAmount, requestedByProduct };
  }, [batchLines, mode, productMap, avgCostMap, form.warehouseId]);

  const submitForm = async (confirmImmediately: boolean) => {
    if (formRef.current && !formRef.current.reportValidity()) {
      return;
    }

    if (!editingTx) {
      if (batchLines.length === 0 || batchLines.some((l) => !l.productId || Number(l.quantity) <= 0)) {
        onToast(
          'error',
          lang === 'so'
            ? 'Fadlan dooro alaab iyo tiro sax ah saf kasta'
            : 'Please select a product and enter a positive quantity for every line'
        );
        return;
      }

      if (mode === 'OUT') {
        for (const [productId, totalReq] of batchStats.requestedByProduct.entries()) {
          const avail = inventoryMap.get(`${form.warehouseId}:${productId}`) ?? 0;
          if (totalReq > avail) {
            const prod = productMap.get(productId);
            onToast(
              'error',
              lang === 'so'
                ? `Kayd kuma filna ${prod?.name || ''}: Diyaar waa ${formatNumber(avail)}, codsigu waa ${formatNumber(totalReq)}.`
                : `Insufficient stock for ${prod?.name || 'product'}: Available ${formatNumber(avail)}, Requested ${formatNumber(totalReq)}.`
            );
            return;
          }
        }
      }
    }

    setSaving(true);
    try {
      if (editingTx) {
        const payload: Record<string, any> = { ...form };
        if (mode === 'IN' && hidePriceOnEdit) {
          delete payload.purchasePrice;
        }

        await apiRequest(`${endpoint}/${editingTx._id}`, {
          method: 'PUT',
          body: payload,
        });
        if (editingTx.status === 'DRAFT' && confirmImmediately) {
          await apiRequest(`${endpoint}/${editingTx._id}/confirm`, {
            method: 'POST',
            idempotent: true,
          });
        }
      } else {
        const itemsPayload = batchLines.map((line) => {
          const prod = productMap.get(line.productId);
          return mode === 'IN'
            ? {
                productId: line.productId,
                quantity: Number(line.quantity),
                purchasePrice: Number(line.purchasePrice),
                unit: prod?.unit,
              }
            : {
                productId: line.productId,
                quantity: Number(line.quantity),
              };
        });

        await apiRequest(endpoint, {
          method: 'POST',
          idempotent: confirmImmediately,
          body:
            mode === 'IN'
              ? {
                  warehouseId: form.warehouseId,
                  supplierId: form.supplierId || null,
                  invoiceNumber: form.invoiceNumber,
                  notes: form.notes,
                  attachmentName: form.attachmentName,
                  confirmImmediately,
                  items: itemsPayload,
                }
              : {
                  warehouseId: form.warehouseId,
                  destinationCustomer: form.destinationCustomer,
                  referenceNumber: form.referenceNumber,
                  reason: form.reason,
                  notes: form.notes,
                  confirmImmediately,
                  items: itemsPayload,
                },
        });
      }

      const isConfirmedEdit = editingTx?.status === 'CONFIRMED';
      const itemCount = editingTx ? 1 : batchLines.length;
      onToast(
        'success',
        isConfirmedEdit
          ? lang === 'so'
            ? 'Xawaaladda waa la saxay kaydkana waa la cusboonaysiiyay'
            : 'Transaction updated and inventory reconciled'
          : confirmImmediately
          ? lang === 'so'
            ? itemCount > 1
              ? `${itemCount} alaabood waa la xaqiijiyay kaydkana waa la cusboonaysiiyay`
              : 'Xawaaladda waa la xaqiijiyay kaydkana waa la cusboonaysiiyay'
            : itemCount > 1
            ? `${itemCount} transactions confirmed and inventory updated`
            : 'Transaction confirmed and inventory updated'
          : lang === 'so'
          ? itemCount > 1
            ? `${itemCount} qabyo ah waa la keydiyay`
            : 'Qabyada waa la keydiyay'
          : itemCount > 1
          ? `${itemCount} drafts saved`
          : 'Draft saved'
      );
      setFormOpen(false);
      load();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmTx = async () => {
    if (!confirmTarget) return;
    try {
      await apiRequest(`${endpoint}/${confirmTarget._id}/confirm`, {
        method: 'POST',
        idempotent: true,
      });
      onToast(
        'success',
        lang === 'so' ? 'Waa la xaqiijiyay' : 'Transaction confirmed and inventory updated'
      );
      setConfirmTarget(null);
      load();
    } catch (err: any) {
      onToast('error', err.message);
      setConfirmTarget(null);
    }
  };

  const handleExportPdf = () => {
    if (transactions.length === 0) {
      onToast('info', t(lang, 'noData'));
      return;
    }

    const whLabel =
      warehouseFilter === 'ALL'
        ? t(lang, 'allWarehouses')
        : warehouses.find((w) => w._id === warehouseFilter)?.name || warehouseFilter;
    const statusLabelText = statusFilter === 'ALL' ? t(lang, 'all') : statusFilter;
    const filterParts = [
      `${t(lang, 'warehouse')}: ${whLabel}`,
      `${t(lang, 'status')}: ${statusLabelText}`,
      search.trim() ? `${t(lang, 'search')}: "${search.trim()}"` : '',
    ].filter(Boolean);

    const columns: PdfTableColumn[] = [
      { key: 'txNumber', header: t(lang, 'txNumber'), widthWeight: 1.3 },
      { key: 'date', header: t(lang, 'date'), widthWeight: 0.9 },
      { key: 'warehouseName', header: t(lang, 'warehouse'), widthWeight: 1.3 },
      { key: 'productName', header: t(lang, 'product'), widthWeight: 1.7 },
      { key: 'quantity', header: t(lang, 'quantity'), align: 'right', widthWeight: 0.9 },
      ...(user.permissions.viewValuation
        ? ([
            { key: 'unitPrice', header: t(lang, 'purchasePrice'), align: 'right', widthWeight: 0.9 },
            { key: 'totalAmount', header: t(lang, 'totalValue'), align: 'right', widthWeight: 1.0 },
          ] as PdfTableColumn[])
        : []),
      {
        key: 'partyRef',
        header: mode === 'IN' ? t(lang, 'supplier') : t(lang, 'destinationCustomer'),
        widthWeight: 1.5,
      },
      { key: 'performedBy', header: t(lang, 'performedBy'), widthWeight: 1.2 },
      { key: 'status', header: t(lang, 'status'), widthWeight: 0.8 },
    ];

    let totalQty = 0;
    let totalAmountSum = 0;
    let confirmedCount = 0;

    const pdfRows = transactions.map((tx) => {
      const qty = Number(tx.quantity || 0);
      if (tx.status === 'CONFIRMED') {
        confirmedCount += 1;
        totalQty += qty;
        totalAmountSum += Number(tx.totalAmount || 0);
      }
      const party = [
        mode === 'IN' ? tx.supplierName : tx.destinationCustomer,
        tx.invoiceNumber || tx.referenceNumber,
      ]
        .filter(Boolean)
        .join(' | ');

      return {
        txNumber: tx.transactionNumber,
        date: formatDate(tx.transactionDate || tx.createdAt, dateFormat),
        warehouseName: tx.warehouseName || '-',
        productName: tx.productName ? `${tx.productName}${tx.productSku ? ` (${tx.productSku})` : ''}` : '-',
        quantity: `${formatNumber(qty)} ${tx.unit || ''}`.trim(),
        unitPrice: tx.unitPrice !== null && tx.unitPrice !== undefined ? formatCurrency(tx.unitPrice) : '-',
        totalAmount: tx.totalAmount !== null && tx.totalAmount !== undefined ? formatCurrency(tx.totalAmount) : '-',
        partyRef: party || '-',
        performedBy: tx.performedByName || '-',
        status: tx.status === 'CONFIRMED' ? t(lang, 'confirmed') : tx.status === 'DRAFT' ? t(lang, 'draft') : tx.status,
      };
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    const fileName = `khayre-${mode === 'IN' ? 'stock-in' : 'stock-out'}-transactions-${dateStamp}.pdf`;

    exportTabularPdf({
      title: mode === 'IN' ? t(lang, 'navStockIn') : t(lang, 'navStockOut'),
      subtitle:
        mode === 'IN'
          ? lang === 'so'
            ? 'Warbixinta xawaaladaha alaabta soo gashay'
            : 'Stock In transaction report'
          : lang === 'so'
          ? 'Warbixinta xawaaladaha alaabta baxday'
          : 'Stock Out transaction report',
      companyName,
      preparedBy: user.fullName,
      filterSummary: filterParts.join(' | '),
      filename: fileName,
      orientation: 'landscape',
      summaryItems: [
        { label: lang === 'so' ? 'Wadarta Xawaaladaha' : 'Transactions', value: formatNumber(transactions.length) },
        { label: t(lang, 'confirmed'), value: formatNumber(confirmedCount) },
        { label: lang === 'so' ? 'Wadarta Tirada (La Xaqiijiyay)' : 'Confirmed Qty', value: formatNumber(totalQty) },
        ...(user.permissions.viewValuation
          ? [{ label: t(lang, 'totalValue'), value: formatCurrency(totalAmountSum) }]
          : []),
      ],
      columns,
      rows: pdfRows,
      totalsRow: {
        txNumber: lang === 'so' ? 'WADARTA (LA XAQIIJIYAY)' : 'CONFIRMED TOTAL',
        date: '',
        warehouseName: '',
        productName: '',
        quantity: formatNumber(totalQty),
        unitPrice: '',
        totalAmount: user.permissions.viewValuation ? formatCurrency(totalAmountSum) : '',
        partyRef: '',
        performedBy: '',
        status: '',
      },
    });
    onToast('success', lang === 'so' ? `PDF waa la soo dejiyay (${fileName})` : `PDF exported (${fileName})`);
  };

  const pageSize = 12;
  const paged = transactions.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {mode === 'IN' ? t(lang, 'navStockIn') : t(lang, 'navStockOut')}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {mode === 'IN'
              ? lang === 'so'
                ? 'Diiwaangeli oo xaqiiji alaabta soo galaysa bakhaarada'
                : 'Receive inventory into warehouses and update Moving Weighted Average Cost'
              : lang === 'so'
              ? 'Bixi alaabta iyadoo la hubinayo in kayd ku filan jiro'
              : 'Issue stock from warehouses with negative-inventory prevention'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {user.permissions.exportReports && (
            <button
              type="button"
              disabled={loading || transactions.length === 0}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md disabled:opacity-50 whitespace-nowrap"
            >
              <FileText className="w-4 h-4" />
              {t(lang, 'exportPdf')}
            </button>
          )}
          {user.permissions.exportReports && (
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedFile(
                  `/api/reports/${mode === 'IN' ? 'stock-in' : 'stock-out'}/export`,
                  `khayre-${mode === 'IN' ? 'stock-in' : 'stock-out'}.xlsx`
                )
              }
              className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {t(lang, 'exportExcel')}
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1E4E79] hover:bg-[#163A5C] rounded-md whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {mode === 'IN' ? t(lang, 'newStockIn') : t(lang, 'newStockOut')}
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={t(lang, 'search')}
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          />
        </div>
        <div className="w-60">
          <SearchableSelect
            value={warehouseFilter}
            onChange={(val) => {
              setWarehouseFilter(val || 'ALL');
              setPage(1);
            }}
            options={warehouseFilterOptions}
            placeholder={t(lang, 'allWarehouses')}
            searchPlaceholder={t(lang, 'typeToSearch')}
            emptyText={t(lang, 'noMatchingOption')}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
        >
          <option value="ALL">{t(lang, 'all')}</option>
          <option value="DRAFT">{t(lang, 'draft')}</option>
          <option value="CONFIRMED">{t(lang, 'confirmed')}</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton cols={7} />
      ) : transactions.length === 0 ? (
        <EmptyState
          title={t(lang, 'noData')}
          actionLabel={canCreate ? (mode === 'IN' ? t(lang, 'newStockIn') : t(lang, 'newStockOut')) : undefined}
          onAction={canCreate ? openCreate : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'txNumber')}</th>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'warehouse')}</th>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'product')}</th>
                  <th className="text-right px-4 py-3 font-semibold">{t(lang, 'quantity')}</th>
                  {user.permissions.viewValuation && (
                    <th className="text-right px-4 py-3 font-semibold">{t(lang, 'totalValue')}</th>
                  )}
                  <th className="text-left px-4 py-3 font-semibold">
                    {mode === 'IN' ? t(lang, 'supplier') : t(lang, 'destinationCustomer')}
                  </th>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'date')}</th>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'status')}</th>
                  <th className="text-right px-4 py-3 font-semibold">{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paged.map((tx) => (
                  <tr key={tx._id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-800">{tx.transactionNumber}</td>
                    <td className="px-4 py-3 text-slate-700">{tx.warehouseName}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {tx.productName} <span className="font-mono text-xs text-slate-400">({tx.productSku})</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                      {formatNumber(tx.quantity)} {tx.unit}
                    </td>
                    {user.permissions.viewValuation && (
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatCurrency(tx.totalAmount)}
                      </td>
                    )}
                    <td className="px-4 py-3 text-slate-600">
                      {mode === 'IN' ? tx.supplierName || tx.invoiceNumber || '—' : tx.destinationCustomer || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">
                      {formatDate(tx.transactionDate, dateFormat)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusLabel
                        status={tx.status}
                        label={tx.status === 'CONFIRMED' ? t(lang, 'confirmed') : t(lang, 'draft')}
                      />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setVoucherTx(tx)}
                          className="p-1.5 text-slate-600 hover:text-[#1E4E79] rounded hover:bg-slate-100"
                          title={t(lang, 'printReceipt')}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canCreate && tx.status !== 'CANCELLED' && (
                          <button
                            type="button"
                            onClick={() => openEditTx(tx)}
                            className="p-1.5 text-slate-600 hover:text-[#1E4E79] rounded hover:bg-slate-100"
                            title={t(lang, 'edit')}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        )}
                        {tx.status === 'DRAFT' && canCreate && (
                          <button
                            type="button"
                            onClick={() => setConfirmTarget(tx)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {t(lang, 'confirmTx')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            totalItems={transactions.length}
            pageSize={pageSize}
            onPageChange={setPage}
            prevLabel={t(lang, 'previous')}
            nextLabel={t(lang, 'next')}
          />
        </div>
      )}

      {/* Create (Batch) / Edit (Single) Modal */}
      <Modal
        open={formOpen}
        maxWidth={editingTx ? 'max-w-2xl' : 'max-w-4xl'}
        title={
          editingTx
            ? `${t(lang, 'edit')} — ${editingTx.transactionNumber}`
            : mode === 'IN'
            ? t(lang, 'newStockIn')
            : t(lang, 'newStockOut')
        }
        onClose={() => setFormOpen(false)}
      >
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            submitForm(editingTx?.status === 'CONFIRMED' ? false : true);
          }}
          className="space-y-4"
        >
          {editingTx?.status === 'CONFIRMED' && (
            <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 leading-relaxed">
              {lang === 'so'
                ? 'Fiiro gaar ah: Wax ka beddelka xawaalad hore loo xaqiijiyay wuxuu si toos ah u saxayaa kaydka bakhaarka wuxuuna ku darayaa diiwaanka hantidhawrka.'
                : 'Note: Editing a confirmed transaction automatically recalculates warehouse stock balances and records an audit trail entry.'}
            </div>
          )}

          {editingTx ? (
            /* Single-Transaction Edit Mode */
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'warehouse')} *</label>
                  <SearchableSelect
                    required
                    value={form.warehouseId}
                    onChange={(val) => setForm({ ...form, warehouseId: val })}
                    options={warehouseFormOptions}
                    placeholder={t(lang, 'typeToSearch')}
                    emptyText={t(lang, 'noMatchingOption')}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'product')} *</label>
                  <SearchableSelect
                    required
                    value={form.productId}
                    onChange={(val) => {
                      const p = productMap.get(val);
                      setForm({
                        ...form,
                        productId: val,
                        purchasePrice: p?.purchasePrice ?? form.purchasePrice,
                      });
                    }}
                    options={productOptions}
                    placeholder={t(lang, 'typeToSearch')}
                    emptyText={t(lang, 'noMatchingOption')}
                  />
                </div>
              </div>

              {mode === 'OUT' && form.warehouseId && form.productId && (
                <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md flex justify-between text-xs">
                  <span className="text-slate-600">{t(lang, 'availableQty')}:</span>
                  <span className="font-mono font-bold text-slate-900">
                    {formatNumber(effectiveAvailableStock)} {selectedProduct?.unit || ''}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'quantity')} ({selectedProduct?.unit || t(lang, 'unit')}) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={mode === 'OUT' ? effectiveAvailableStock : undefined}
                    required
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>

                {mode === 'IN' ? (
                  !hidePriceOnEdit ? (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'purchasePrice')} *</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={form.purchasePrice}
                        onChange={(e) => setForm({ ...form, purchasePrice: Number(e.target.value) })}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                      />
                    </div>
                  ) : (
                    <div />
                  )
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'destinationCustomer')} *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.destinationCustomer}
                      onChange={(e) => setForm({ ...form, destinationCustomer: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                )}
              </div>

              {mode === 'IN' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'supplier')}</label>
                    <SearchableSelect
                      allowClear
                      value={form.supplierId}
                      onChange={(val) => setForm({ ...form, supplierId: val })}
                      options={supplierOptions}
                      placeholder={t(lang, 'typeToSearch')}
                      emptyText={t(lang, 'noMatchingOption')}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'invoiceNumber')}</label>
                    <input
                      type="text"
                      value={form.invoiceNumber}
                      onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'referenceNumber')}</label>
                    <input
                      type="text"
                      value={form.referenceNumber}
                      onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'reason')} *</label>
                    <input
                      type="text"
                      required
                      value={form.reason}
                      onChange={(e) => setForm({ ...form, reason: e.target.value })}
                      placeholder="Sales Dispatch / Project Issue"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'notes')}</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </>
          ) : (
            /* Multi-Item Batch Creation Mode */
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'warehouse')} *</label>
                  <SearchableSelect
                    required
                    value={form.warehouseId}
                    onChange={(val) => setForm({ ...form, warehouseId: val })}
                    options={warehouseFormOptions}
                    placeholder={t(lang, 'typeToSearch')}
                    emptyText={t(lang, 'noMatchingOption')}
                  />
                </div>

                {mode === 'IN' ? (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'supplier')}</label>
                      <SearchableSelect
                        allowClear
                        value={form.supplierId}
                        onChange={(val) => setForm({ ...form, supplierId: val })}
                        options={supplierOptions}
                        placeholder={t(lang, 'typeToSearch')}
                        emptyText={t(lang, 'noMatchingOption')}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'invoiceNumber')}</label>
                      <input
                        type="text"
                        value={form.invoiceNumber}
                        onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t(lang, 'destinationCustomer')} *
                      </label>
                      <input
                        type="text"
                        required
                        value={form.destinationCustomer}
                        onChange={(e) => setForm({ ...form, destinationCustomer: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'reason')} *</label>
                      <input
                        type="text"
                        required
                        value={form.reason}
                        onChange={(e) => setForm({ ...form, reason: e.target.value })}
                        placeholder="Sales Dispatch / Project Issue"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {mode === 'OUT' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'referenceNumber')}</label>
                    <input
                      type="text"
                      value={form.referenceNumber}
                      onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                )}
                <div className={mode === 'IN' ? 'sm:col-span-2' : ''}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'notes')}</label>
                  <input
                    type="text"
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              {/* Line Items Table */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
                      {t(lang, 'lineItems')}
                    </h4>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      · {batchLines.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={addBatchLine}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E4E79] border border-[#1E4E79] rounded-md hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t(lang, 'addProductLine')}
                  </button>
                </div>

                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <div className="hidden md:grid md:grid-cols-12 gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <div className="col-span-1">#</div>
                    <div className={mode === 'IN' ? 'col-span-5' : 'col-span-5'}>{t(lang, 'product')} *</div>
                    {mode === 'OUT' && <div className="col-span-2 text-right">{t(lang, 'availableQty')}</div>}
                    <div className="col-span-2 text-right">{t(lang, 'quantity')} *</div>
                    {mode === 'IN' ? (
                      <>
                        <div className="col-span-2 text-right">{t(lang, 'purchasePrice')}</div>
                        <div className="col-span-1 text-right">{t(lang, 'lineTotal')}</div>
                      </>
                    ) : user.permissions.viewValuation ? (
                      <div className="col-span-1 text-right">{t(lang, 'estValue')}</div>
                    ) : (
                      <div className="col-span-1" />
                    )}
                    <div className="col-span-1 text-right" />
                  </div>

                  <div className="divide-y divide-slate-100">
                    {batchLines.map((line, index) => {
                      const prod = line.productId ? productMap.get(line.productId) : undefined;
                      const rawAvail =
                        form.warehouseId && line.productId
                          ? inventoryMap.get(`${form.warehouseId}:${line.productId}`) ?? 0
                          : 0;

                      const allocatedOtherRows = batchLines.reduce((acc, other) => {
                        if (other.key !== line.key && other.productId === line.productId) {
                          return acc + Number(other.quantity || 0);
                        }
                        return acc;
                      }, 0);
                      const remainingForLine = Math.max(0, rawAvail - allocatedOtherRows);
                      const exceedsStock =
                        mode === 'OUT' &&
                        Boolean(form.warehouseId && line.productId) &&
                        Number(line.quantity || 0) > remainingForLine;

                      const lineValue =
                        mode === 'IN'
                          ? Number(line.quantity || 0) * Number(line.purchasePrice || 0)
                          : Number(line.quantity || 0) *
                            (avgCostMap.get(`${form.warehouseId}:${line.productId}`) ?? prod?.purchasePrice ?? 0);

                      return (
                        <div
                          key={line.key}
                          className="grid grid-cols-1 md:grid-cols-12 gap-2 px-3 py-2.5 items-center bg-white"
                        >
                          <div className="hidden md:block md:col-span-1 text-xs font-mono text-slate-400">
                            {index + 1}
                          </div>

                          <div className="md:col-span-5">
                            <label className="md:hidden block text-[11px] font-semibold text-slate-600 mb-1">
                              #{index + 1} · {t(lang, 'product')} *
                            </label>
                            <SearchableSelect
                              required
                              value={line.productId}
                              onChange={(val) => {
                                const picked = productMap.get(val);
                                updateBatchLine(line.key, {
                                  productId: val,
                                  purchasePrice: picked?.purchasePrice ?? 0,
                                });
                              }}
                              options={productOptions}
                              placeholder={t(lang, 'typeToSearch')}
                              emptyText={t(lang, 'noMatchingOption')}
                            />
                          </div>

                          {mode === 'OUT' && (
                            <div className="md:col-span-2 flex md:justify-end items-center justify-between text-xs font-mono tabular-nums">
                              <span className="md:hidden text-slate-500">{t(lang, 'availableQty')}:</span>
                              {line.productId && form.warehouseId ? (
                                <span
                                  className={
                                    exceedsStock || remainingForLine <= 0
                                      ? 'font-bold text-red-700'
                                      : 'font-semibold text-slate-700'
                                  }
                                >
                                  {formatNumber(remainingForLine)} {prod?.unit || ''}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </div>
                          )}

                          <div className="md:col-span-2">
                            <label className="md:hidden block text-[11px] font-semibold text-slate-600 mb-1">
                              {t(lang, 'quantity')} {prod?.unit ? `(${prod.unit})` : ''} *
                            </label>
                            <div className="relative">
                              <input
                                type="number"
                                min="1"
                                max={mode === 'OUT' && line.productId ? remainingForLine : undefined}
                                required
                                value={line.quantity}
                                onChange={(e) => updateBatchLine(line.key, { quantity: Number(e.target.value) })}
                                className={`w-full px-2.5 py-2 text-sm font-mono text-right border rounded-md ${
                                  exceedsStock ? 'border-red-500 text-red-700' : 'border-slate-300'
                                }`}
                              />
                              {exceedsStock && (
                                <p className="text-[11px] text-red-700 mt-0.5 text-right">
                                  {t(lang, 'insufficientStockShort')}
                                </p>
                              )}
                            </div>
                          </div>

                          {mode === 'IN' ? (
                            <>
                              <div className="md:col-span-2">
                                <label className="md:hidden block text-[11px] font-semibold text-slate-600 mb-1">
                                  {t(lang, 'purchasePrice')}
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  required
                                  value={line.purchasePrice}
                                  onChange={(e) =>
                                    updateBatchLine(line.key, { purchasePrice: Number(e.target.value) })
                                  }
                                  className="w-full px-2.5 py-2 text-sm font-mono text-right border border-slate-300 rounded-md"
                                />
                              </div>
                              <div className="md:col-span-1 flex md:justify-end items-center justify-between text-xs font-mono tabular-nums font-semibold text-slate-800">
                                <span className="md:hidden text-slate-500">{t(lang, 'lineTotal')}:</span>
                                <span>{formatCurrency(lineValue)}</span>
                              </div>
                            </>
                          ) : user.permissions.viewValuation ? (
                            <div className="md:col-span-1 flex md:justify-end items-center justify-between text-xs font-mono tabular-nums text-slate-700">
                              <span className="md:hidden text-slate-500">{t(lang, 'estValue')}:</span>
                              <span>{line.productId ? formatCurrency(lineValue) : '—'}</span>
                            </div>
                          ) : (
                            <div className="hidden md:block md:col-span-1" />
                          )}

                          <div className="md:col-span-1 flex justify-end">
                            <button
                              type="button"
                              disabled={batchLines.length <= 1}
                              onClick={() => removeBatchLine(line.key)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
                              title={t(lang, 'delete')}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Summary footer bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-600">
                  <button
                    type="button"
                    onClick={addBatchLine}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1E4E79] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t(lang, 'addProductLine')}
                  </button>

                  <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                    <span>
                      {t(lang, 'totalItemsCount')}: <strong className="text-slate-900">{batchLines.length}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t(lang, 'totalQuantitySum')}:{' '}
                      <strong className="text-slate-900">{formatNumber(batchStats.totalQty)}</strong>
                    </span>
                    {(mode === 'IN' || user.permissions.viewValuation) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {t(lang, 'totalValue')}:{' '}
                          <strong className="text-slate-900">{formatCurrency(batchStats.totalAmount)}</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          <div className="flex flex-wrap justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-sm border border-slate-300 rounded-md text-slate-700"
            >
              {t(lang, 'cancel')}
            </button>
            {editingTx?.status === 'CONFIRMED' ? (
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-medium bg-[#1E4E79] text-white rounded-md hover:bg-[#163A5C]"
              >
                {saving ? t(lang, 'loading') : t(lang, 'save')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => submitForm(false)}
                  className="px-4 py-2 text-sm font-medium border border-[#1E4E79] text-[#1E4E79] rounded-md hover:bg-slate-50"
                >
                  {t(lang, 'saveDraft')}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => submitForm(true)}
                  className="px-4 py-2 text-sm font-medium bg-[#1E4E79] text-white rounded-md hover:bg-[#163A5C]"
                >
                  {saving ? t(lang, 'loading') : t(lang, 'confirmNow')}
                </button>
              </>
            )}
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={t(lang, 'confirmTx')}
        message={
          lang === 'so'
            ? `Ma xaqiijinaysaa ${confirmTarget?.transactionNumber}? Xaqiijinta kadib tirada kaydka bakhaarka si toos ah ayay isu beddelaysaa.`
            : `Confirm ${confirmTarget?.transactionNumber}? This permanently commits the stock ledger entry and updates warehouse inventory.`
        }
        confirmLabel={t(lang, 'confirmTx')}
        cancelLabel={t(lang, 'cancel')}
        onConfirm={handleConfirmTx}
        onCancel={() => setConfirmTarget(null)}
      />

      {/* Receipt / Voucher Print Modal */}
      <Modal
        open={Boolean(voucherTx)}
        title={voucherTx ? `${voucherTx.transactionNumber}` : ''}
        onClose={() => setVoucherTx(null)}
        maxWidth="max-w-lg"
      >
        {voucherTx && (
          <div className="space-y-4 text-sm">
            <div className="border-b border-slate-200 pb-3 flex justify-between items-start">
              <div>
                <h4 className="font-display font-bold text-slate-900">{companyName}</h4>
                <p className="text-xs text-slate-500">
                  {mode === 'IN' ? 'Stock In Receipt' : 'Stock Out Voucher'}
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-slate-900">{voucherTx.transactionNumber}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-slate-500">{t(lang, 'warehouse')}</p>
                <p className="font-semibold text-slate-900">{voucherTx.warehouseName}</p>
              </div>
              <div>
                <p className="text-slate-500">{t(lang, 'date')}</p>
                <p className="font-mono text-slate-900">{formatDate(voucherTx.transactionDate, dateFormat)}</p>
              </div>
              <div>
                <p className="text-slate-500">{t(lang, 'product')}</p>
                <p className="font-semibold text-slate-900">{voucherTx.productName} ({voucherTx.productSku})</p>
              </div>
              <div>
                <p className="text-slate-500">{t(lang, 'quantity')}</p>
                <p className="font-mono font-bold text-slate-900">
                  {formatNumber(voucherTx.quantity)} {voucherTx.unit}
                </p>
              </div>
              {user.permissions.viewValuation && (
                <div>
                  <p className="text-slate-500">{t(lang, 'totalValue')}</p>
                  <p className="font-mono font-semibold text-slate-900">{formatCurrency(voucherTx.totalAmount)}</p>
                </div>
              )}
              <div>
                <p className="text-slate-500">{t(lang, 'status')}</p>
                <StatusLabel status={voucherTx.status} />
              </div>
            </div>

            {voucherTx.notes && (
              <div className="text-xs bg-slate-50 p-3 rounded border border-slate-200">
                <p className="text-slate-500 mb-0.5">{t(lang, 'notes')}</p>
                <p className="text-slate-800">{voucherTx.notes}</p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#1E4E79] text-white rounded-md hover:bg-[#163A5C]"
              >
                <Printer className="w-4 h-4" />
                {t(lang, 'printReceipt')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
