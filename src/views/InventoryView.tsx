import { ChevronDown, ChevronRight, FileText, Search } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { t } from '../i18n/translations';
import { apiRequest, formatCurrency, formatNumber } from '../lib/api';
import { exportTabularPdf, type PdfTableColumn } from '../lib/reportPdf';
import type { AuthUser, Category, LanguageCode, Warehouse } from '../types/wms';
import { EmptyState, PaginationBar, StatusLabel, TableSkeleton } from '../components/ui/Common';

export function InventoryView({
  user,
  lang,
  companyName,
  onOpenProduct,
  onToast,
}: {
  user: AuthUser;
  lang: LanguageCode;
  companyName?: string;
  onOpenProduct?: (productId: string) => void;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [viewMode, setViewMode] = useState<'warehouse' | 'global'>('warehouse');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [warehouseId, setWarehouseId] = useState('ALL');
  const [categoryId, setCategoryId] = useState('ALL');
  const [stockStatus, setStockStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ view: viewMode });
      if (warehouseId !== 'ALL') params.set('warehouseId', warehouseId);
      if (categoryId !== 'ALL') params.set('categoryId', categoryId);
      if (stockStatus !== 'ALL') params.set('stockStatus', stockStatus);
      if (search) params.set('search', search);

      const [invRes, whRes, catRes] = await Promise.all([
        apiRequest(`/api/inventory?${params.toString()}`),
        apiRequest('/api/warehouses'),
        apiRequest('/api/categories'),
      ]);
      setRows(invRes.data || []);
      setWarehouses(whRes.data || []);
      setCategories(catRes.data || []);
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [viewMode, warehouseId, categoryId, stockStatus, search]);

  const statusLabel = (s: string) => {
    if (s === 'IN_STOCK') return t(lang, 'inStock');
    if (s === 'LOW_STOCK') return t(lang, 'lowStock');
    return t(lang, 'outOfStock');
  };

  const handleExportPdf = () => {
    if (rows.length === 0) {
      onToast('info', t(lang, 'noData'));
      return;
    }

    const whLabel =
      warehouseId === 'ALL'
        ? t(lang, 'allWarehouses')
        : warehouses.find((w) => w._id === warehouseId)?.name || warehouseId;
    const catLabel =
      categoryId === 'ALL'
        ? t(lang, 'all')
        : categories.find((c) => c._id === categoryId)?.name || categoryId;
    const statusText = stockStatus === 'ALL' ? t(lang, 'all') : statusLabel(stockStatus);
    const filterParts = [
      `${t(lang, 'warehouse')}: ${whLabel}`,
      `${t(lang, 'category')}: ${catLabel}`,
      `${t(lang, 'status')}: ${statusText}`,
      search.trim() ? `${t(lang, 'search')}: "${search.trim()}"` : '',
    ].filter(Boolean);

    const dateStamp = new Date().toISOString().slice(0, 10);

    if (viewMode === 'warehouse') {
      const columns: PdfTableColumn[] = [
        { key: 'productName', header: t(lang, 'productName'), widthWeight: 2.2 },
        { key: 'productSku', header: t(lang, 'sku'), widthWeight: 1.1 },
        { key: 'warehouseName', header: t(lang, 'warehouse'), widthWeight: 1.4 },
        { key: 'available', header: t(lang, 'availableQty'), align: 'right', widthWeight: 1.1 },
        { key: 'reserved', header: t(lang, 'reservedQty'), align: 'right', widthWeight: 0.9 },
        { key: 'minLevel', header: t(lang, 'minStockLevel'), align: 'right', widthWeight: 0.9 },
        ...(user.permissions.viewValuation
          ? ([
              { key: 'avgCost', header: t(lang, 'purchasePrice'), align: 'right', widthWeight: 1.1 },
              { key: 'totalValue', header: t(lang, 'totalValue'), align: 'right', widthWeight: 1.2 },
            ] as PdfTableColumn[])
          : []),
        { key: 'status', header: t(lang, 'status'), widthWeight: 1.0 },
      ];

      let totalAvail = 0;
      let totalReserved = 0;
      let totalVal = 0;
      let lowOrOut = 0;

      const pdfRows = rows.map((r) => {
        const avail = Number(r.availableQuantity || 0);
        const res = Number(r.reservedQuantity || 0);
        const val = Number(r.totalValue || 0);
        totalAvail += avail;
        totalReserved += res;
        totalVal += val;
        if (r.stockStatus !== 'IN_STOCK') lowOrOut += 1;

        return {
          productName: r.productName,
          productSku: r.productSku,
          warehouseName: r.warehouseName,
          available: `${formatNumber(avail)} ${r.unit || ''}`.trim(),
          reserved: formatNumber(res),
          minLevel: formatNumber(r.minimumStockLevel),
          avgCost: formatCurrency(r.purchasePrice),
          totalValue: formatCurrency(val),
          status: statusLabel(r.stockStatus),
        };
      });

      const fileName = `khayre-inventory-warehouse-${dateStamp}.pdf`;
      exportTabularPdf({
        title: `${t(lang, 'navInventory')} - ${t(lang, 'warehouseView')}`,
        subtitle:
          lang === 'so'
            ? 'Liiska kaydka diyaarka ah ee bakhaarada shirkadda'
            : 'Current warehouse-level inventory stock report',
        companyName,
        preparedBy: user.fullName,
        filterSummary: filterParts.join(' | '),
        filename: fileName,
        orientation: 'landscape',
        summaryItems: [
          { label: lang === 'so' ? 'Wadarta Diiwaanka' : 'Total Rows', value: formatNumber(rows.length) },
          { label: t(lang, 'totalStockQty'), value: formatNumber(totalAvail) },
          { label: lang === 'so' ? 'Kayd Yar / Dhamaaday' : 'Low / Out of Stock', value: formatNumber(lowOrOut) },
          ...(user.permissions.viewValuation
            ? [{ label: t(lang, 'totalInventoryValue'), value: formatCurrency(totalVal) }]
            : []),
        ],
        columns,
        rows: pdfRows,
        totalsRow: {
          productName: lang === 'so' ? 'WADARTA GUUD' : 'TOTAL',
          productSku: '',
          warehouseName: `${rows.length} items`,
          available: formatNumber(totalAvail),
          reserved: formatNumber(totalReserved),
          minLevel: '',
          avgCost: '',
          totalValue: user.permissions.viewValuation ? formatCurrency(totalVal) : '',
          status: '',
        },
      });
      onToast('success', lang === 'so' ? `PDF waa la soo dejiyay (${fileName})` : `PDF exported (${fileName})`);
      return;
    }

    // Global View PDF
    const columns: PdfTableColumn[] = [
      { key: 'productName', header: t(lang, 'productName'), widthWeight: 2.1 },
      { key: 'sku', header: t(lang, 'sku'), widthWeight: 1.0 },
      { key: 'category', header: t(lang, 'category'), widthWeight: 1.2 },
      { key: 'warehouses', header: t(lang, 'navWarehouses'), widthWeight: 2.3 },
      { key: 'totalQty', header: t(lang, 'totalStockQty'), align: 'right', widthWeight: 1.1 },
      ...(user.permissions.viewValuation
        ? ([{ key: 'totalValue', header: t(lang, 'totalValue'), align: 'right', widthWeight: 1.2 }] as PdfTableColumn[])
        : []),
      { key: 'status', header: t(lang, 'status'), widthWeight: 1.0 },
    ];

    let totalQty = 0;
    let totalVal = 0;
    let lowOrOut = 0;

    const pdfRows = rows.map((r) => {
      const qty = Number(r.totalAvailable || 0);
      const val = Number(r.totalValue || 0);
      totalQty += qty;
      totalVal += val;
      if (r.stockStatus !== 'IN_STOCK') lowOrOut += 1;

      const breakdown = (r.warehouseBreakdown || [])
        .map((wb: any) => `${wb.warehouseCode || wb.warehouseName}: ${formatNumber(wb.availableQuantity)}`)
        .join(', ');

      return {
        productName: r.product?.name || '',
        sku: r.product?.sku || '',
        category: r.product?.categoryName || '',
        warehouses: breakdown || '-',
        totalQty: `${formatNumber(qty)} ${r.product?.unit || ''}`.trim(),
        totalValue: formatCurrency(val),
        status: statusLabel(r.stockStatus),
      };
    });

    const fileName = `khayre-inventory-global-${dateStamp}.pdf`;
    exportTabularPdf({
      title: `${t(lang, 'navInventory')} - ${t(lang, 'globalView')}`,
      subtitle:
        lang === 'so'
          ? 'Warbixinta kaydka guud ee alaabta dhammaan bakhaarada'
          : 'Consolidated inventory report across all warehouses',
      companyName,
      preparedBy: user.fullName,
      filterSummary: filterParts.join(' | '),
      filename: fileName,
      orientation: 'landscape',
      summaryItems: [
        { label: t(lang, 'totalProducts'), value: formatNumber(rows.length) },
        { label: t(lang, 'totalStockQty'), value: formatNumber(totalQty) },
        { label: lang === 'so' ? 'Kayd Yar / Dhamaaday' : 'Low / Out of Stock', value: formatNumber(lowOrOut) },
        ...(user.permissions.viewValuation
          ? [{ label: t(lang, 'totalInventoryValue'), value: formatCurrency(totalVal) }]
          : []),
      ],
      columns,
      rows: pdfRows,
      totalsRow: {
        productName: lang === 'so' ? 'WADARTA GUUD' : 'TOTAL',
        sku: '',
        category: '',
        warehouses: '',
        totalQty: formatNumber(totalQty),
        totalValue: user.permissions.viewValuation ? formatCurrency(totalVal) : '',
        status: '',
      },
    });
    onToast('success', lang === 'so' ? `PDF waa la soo dejiyay (${fileName})` : `PDF exported (${fileName})`);
  };

  const pageSize = 15;
  const paged = rows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t(lang, 'navInventory')}</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {lang === 'so'
              ? 'La soco tirada diyaarka ah, qiimaha kaydka, iyo heerka bakhaar kasta'
              : 'Live stock quantities, Moving Weighted Average costs, and status across all warehouses'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {user.permissions.exportReports && (
            <button
              type="button"
              disabled={loading || rows.length === 0}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <FileText className="w-4 h-4" />
              {t(lang, 'exportPdf')}
            </button>
          )}

          {/* View Mode Switch */}
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md w-fit">
            <button
              type="button"
              onClick={() => {
                setViewMode('warehouse');
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                viewMode === 'warehouse' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t(lang, 'warehouseView')}
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('global');
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                viewMode === 'global' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t(lang, 'globalView')}
            </button>
          </div>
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

        {viewMode === 'warehouse' && (
          <select
            value={warehouseId}
            onChange={(e) => {
              setWarehouseId(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="ALL">{t(lang, 'allWarehouses')}</option>
            {warehouses.map((w) => (
              <option key={w._id} value={w._id}>
                {w.name}
              </option>
            ))}
          </select>
        )}

        <select
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
        >
          <option value="ALL">{t(lang, 'all')} ({t(lang, 'category')})</option>
          {categories.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={stockStatus}
          onChange={(e) => {
            setStockStatus(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
        >
          <option value="ALL">{t(lang, 'all')} ({t(lang, 'status')})</option>
          <option value="IN_STOCK">{t(lang, 'inStock')}</option>
          <option value="LOW_STOCK">{t(lang, 'lowStock')}</option>
          <option value="OUT_OF_STOCK">{t(lang, 'outOfStock')}</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton cols={7} />
      ) : rows.length === 0 ? (
        <EmptyState title={t(lang, 'noData')} />
      ) : viewMode === 'warehouse' ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'productName')}</th>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'sku')}</th>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'warehouse')}</th>
                  <th className="text-right px-4 py-3 font-semibold">{t(lang, 'availableQty')}</th>
                  <th className="text-right px-4 py-3 font-semibold">{t(lang, 'reservedQty')}</th>
                  <th className="text-right px-4 py-3 font-semibold">{t(lang, 'minStockLevel')}</th>
                  {user.permissions.viewValuation && (
                    <>
                      <th className="text-right px-4 py-3 font-semibold">{t(lang, 'purchasePrice')}</th>
                      <th className="text-right px-4 py-3 font-semibold">{t(lang, 'totalValue')}</th>
                    </>
                  )}
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paged.map((r) => (
                  <tr key={r._id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {onOpenProduct ? (
                        <button
                          type="button"
                          onClick={() => onOpenProduct(r.productId)}
                          className="text-left font-medium text-slate-900 hover:text-[#1E4E79] hover:underline"
                        >
                          {r.productName}
                        </button>
                      ) : (
                        r.productName
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{r.productSku}</td>
                    <td className="px-4 py-3 text-slate-700">{r.warehouseName}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                      {formatNumber(r.availableQuantity)} {r.unit}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                      {formatNumber(r.reservedQuantity)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                      {formatNumber(r.minimumStockLevel)}
                    </td>
                    {user.permissions.viewValuation && (
                      <>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatCurrency(r.purchasePrice)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(r.totalValue)}
                        </td>
                      </>
                    )}
                    <td className="px-4 py-3">
                      <StatusLabel status={r.stockStatus} label={statusLabel(r.stockStatus)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            totalItems={rows.length}
            pageSize={pageSize}
            onPageChange={setPage}
            prevLabel={t(lang, 'previous')}
            nextLabel={t(lang, 'next')}
          />
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="w-8 px-3 py-3" />
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'productName')}</th>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'sku')}</th>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'category')}</th>
                  <th className="text-right px-4 py-3 font-semibold">{t(lang, 'totalStockQty')}</th>
                  {user.permissions.viewValuation && (
                    <th className="text-right px-4 py-3 font-semibold">{t(lang, 'totalValue')}</th>
                  )}
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paged.map((r) => {
                  const pid = r.product._id;
                  const isExp = expandedProductId === pid;
                  return (
                    <React.Fragment key={pid}>
                      <tr
                        onClick={() => setExpandedProductId(isExp ? null : pid)}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="px-3 py-3 text-slate-500">
                          {isExp ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {onOpenProduct ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenProduct(pid);
                              }}
                              className="text-left font-medium text-slate-900 hover:text-[#1E4E79] hover:underline"
                            >
                              {r.product.name}
                            </button>
                          ) : (
                            r.product.name
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">{r.product.sku}</td>
                        <td className="px-4 py-3 text-slate-600">{r.product.categoryName}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                          {formatNumber(r.totalAvailable)} {r.product.unit}
                        </td>
                        {user.permissions.viewValuation && (
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                            {formatCurrency(r.totalValue)}
                          </td>
                        )}
                        <td className="px-4 py-3">
                          <StatusLabel status={r.stockStatus} label={statusLabel(r.stockStatus)} />
                        </td>
                      </tr>
                      {isExp && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={user.permissions.viewValuation ? 7 : 6} className="px-8 py-3">
                            {r.warehouseBreakdown.length === 0 ? (
                              <p className="text-xs text-slate-500">{t(lang, 'noData')}</p>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                {r.warehouseBreakdown.map((wb: any) => (
                                  <div
                                    key={wb.warehouseId}
                                    className="bg-white border border-slate-200 rounded px-3 py-2 text-xs flex justify-between items-center"
                                  >
                                    <div>
                                      <p className="font-semibold text-slate-800">{wb.warehouseName}</p>
                                      <p className="font-mono text-slate-500">{wb.warehouseCode}</p>
                                    </div>
                                    <div className="text-right">
                                      <p className="font-mono font-bold text-slate-900">
                                        {formatNumber(wb.availableQuantity)} {r.product.unit}
                                      </p>
                                      {user.permissions.viewValuation && (
                                        <p className="font-mono text-slate-500">{formatCurrency(wb.totalValue)}</p>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            totalItems={rows.length}
            pageSize={pageSize}
            onPageChange={setPage}
            prevLabel={t(lang, 'previous')}
            nextLabel={t(lang, 'next')}
          />
        </div>
      )}
    </div>
  );
}
