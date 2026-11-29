import { Download, Eye, Printer, RefreshCw, Search, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { EmptyState, Modal, PaginationBar, TableSkeleton } from '../components/ui/Common';
import { t } from '../i18n/translations';
import { apiRequest, formatCurrency, formatDate, formatNumber } from '../lib/api';
import type { AuditLogItem, AuthUser, LanguageCode } from '../types/wms';

type ActivityCategory = 'ALL' | 'STOCK' | 'TRANSFERS' | 'ADJUSTMENTS' | 'CATALOG' | 'AUTH' | 'ADMIN';

interface ActivityFacets {
  users: Array<{ id: string; fullName: string; role: string }>;
  warehouses: Array<{ _id: string; name: string; code: string }>;
  actions: string[];
  entityTypes: string[];
}

interface ActivitySummary {
  totalCount: number;
  stockTxCount: number;
  transferAndAdjCount: number;
  authAndAdminCount: number;
}

const ACTION_LABELS: Record<string, { so: string; en: string; tone: 'emerald' | 'amber' | 'red' | 'blue' | 'slate' }> = {
  LOGIN: { so: 'Galid Nidaamka', en: 'Signed In', tone: 'slate' },
  BOOTSTRAP_SUPER_ADMIN: { so: 'Abuurista Maamulaha Guud', en: 'Super Admin Setup', tone: 'blue' },
  CHANGE_PASSWORD: { so: 'Beddelka Furaha Sirta', en: 'Password Changed', tone: 'amber' },
  CREATE_WAREHOUSE: { so: 'Abuuris Bakhaar', en: 'Warehouse Created', tone: 'emerald' },
  UPDATE_WAREHOUSE: { so: 'Cusboonaysiin Bakhaar', en: 'Warehouse Updated', tone: 'blue' },
  ACTIVATE_WAREHOUSE: { so: 'Shidid Bakhaar', en: 'Warehouse Activated', tone: 'emerald' },
  DEACTIVATE_WAREHOUSE: { so: 'Daminta Bakhaarka', en: 'Warehouse Deactivated', tone: 'amber' },
  CREATE_PRODUCT: { so: 'Abuuris Alaab', en: 'Product Created', tone: 'emerald' },
  UPDATE_PRODUCT: { so: 'Cusboonaysiin Alaab', en: 'Product Updated', tone: 'blue' },
  CREATE_CATEGORY: { so: 'Abuuris Qeyb', en: 'Category Created', tone: 'emerald' },
  CREATE_STOCK_IN_DRAFT: { so: 'Qabyo Alaab Soo Gashay', en: 'Stock In Draft Created', tone: 'amber' },
  CONFIRM_STOCK_IN: { so: 'Xaqiijinta Alaab Soo Gashay', en: 'Stock In Confirmed', tone: 'emerald' },
  EDIT_STOCK_IN_DRAFT: { so: 'Tafatirka Qabyada Soo Gashay', en: 'Stock In Draft Edited', tone: 'blue' },
  EDIT_CONFIRMED_STOCK_IN: { so: 'Sixitaanka Alaab Soo Gashay', en: 'Confirmed Stock In Edited', tone: 'amber' },
  CREATE_STOCK_OUT_DRAFT: { so: 'Qabyo Alaab Baxday', en: 'Stock Out Draft Created', tone: 'amber' },
  CONFIRM_STOCK_OUT: { so: 'Xaqiijinta Alaab Baxday', en: 'Stock Out Confirmed', tone: 'emerald' },
  EDIT_STOCK_OUT_DRAFT: { so: 'Tafatirka Qabyada Baxday', en: 'Stock Out Draft Edited', tone: 'blue' },
  EDIT_CONFIRMED_STOCK_OUT: { so: 'Sixitaanka Alaab Baxday', en: 'Confirmed Stock Out Edited', tone: 'amber' },
  REQUEST_TRANSFER: { so: 'Codsi Wareejin', en: 'Transfer Requested', tone: 'blue' },
  APPROVE_TRANSFER: { so: 'Oggolaansho Wareejin', en: 'Transfer Approved', tone: 'emerald' },
  REJECT_TRANSFER: { so: 'Diidmo Wareejin', en: 'Transfer Rejected', tone: 'red' },
  DISPATCH_TRANSFER: { so: 'Dirista Wareejinta', en: 'Transfer Dispatched', tone: 'amber' },
  RECEIVE_TRANSFER: { so: 'Helista Wareejinta', en: 'Transfer Received', tone: 'emerald' },
  STOCK_ADJUSTMENT: { so: 'Sixitaanka Kaydka', en: 'Stock Adjusted', tone: 'amber' },
  REQUEST_ADJUSTMENT: { so: 'Codsi Sixitaan', en: 'Adjustment Requested', tone: 'blue' },
  APPROVE_ADJUSTMENT: { so: 'Oggolaansho Sixitaan', en: 'Adjustment Approved', tone: 'emerald' },
  CREATE_STOCK_COUNT: { so: 'Tirinta Kaydka', en: 'Stock Count Created', tone: 'blue' },
  APPROVE_STOCK_COUNT: { so: 'Oggolaansho Tirin Kayd', en: 'Stock Count Approved', tone: 'emerald' },
  CREATE_SUPPLIER: { so: 'Abuuris Alaab-qeybiye', en: 'Supplier Created', tone: 'emerald' },
  UPDATE_SUPPLIER: { so: 'Cusboonaysiin Alaab-qeybiye', en: 'Supplier Updated', tone: 'blue' },
  CREATE_EMPLOYEE: { so: 'Abuuris Shaqaale', en: 'Employee Created', tone: 'emerald' },
  UPDATE_EMPLOYEE: { so: 'Cusboonaysiin Shaqaale', en: 'Employee Updated', tone: 'blue' },
  UPDATE_SETTINGS: { so: 'Cusboonaysiin Dejinta', en: 'Settings Updated', tone: 'blue' },
};

function formatTimePart(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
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

function getActionMeta(action: string, lang: LanguageCode) {
  const found = ACTION_LABELS[action];
  if (found) {
    return { label: lang === 'so' ? found.so : found.en, tone: found.tone };
  }
  const readable = action
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  return { label: readable, tone: 'slate' as const };
}

function toneTextClass(tone: 'emerald' | 'amber' | 'red' | 'blue' | 'slate'): string {
  switch (tone) {
    case 'emerald':
      return 'text-emerald-700';
    case 'amber':
      return 'text-amber-700';
    case 'red':
      return 'text-red-700';
    case 'blue':
      return 'text-[#1E4E79]';
    default:
      return 'text-slate-700';
  }
}

export function ActivityLogView({
  user,
  lang,
  dateFormat,
  onToast,
}: {
  user: AuthUser;
  lang: LanguageCode;
  dateFormat: 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY';
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [category, setCategory] = useState<ActivityCategory>('ALL');
  const [search, setSearch] = useState('');
  const [userIdFilter, setUserIdFilter] = useState('ALL');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [summary, setSummary] = useState<ActivitySummary>({
    totalCount: 0,
    stockTxCount: 0,
    transferAndAdjCount: 0,
    authAndAdminCount: 0,
  });
  const [facets, setFacets] = useState<ActivityFacets>({
    users: [],
    warehouses: [],
    actions: [],
    entityTypes: [],
  });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (category !== 'ALL') params.set('category', category);
      if (userIdFilter !== 'ALL') params.set('userId', userIdFilter);
      if (warehouseFilter !== 'ALL') params.set('warehouseId', warehouseFilter);
      if (actionFilter !== 'ALL') params.set('action', actionFilter);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      if (search.trim()) params.set('search', search.trim());

      const res = await apiRequest(`/api/audit-logs?${params.toString()}`);
      setLogs(res.data || []);
      if (res.summary) setSummary(res.summary);
      if (res.facets) setFacets(res.facets);
      setPage(1);
    } catch (err: any) {
      onToast('error', err.message || 'Failed to load activity log');
    } finally {
      setLoading(false);
    }
  }, [category, userIdFilter, warehouseFilter, actionFilter, startDate, endDate, search, onToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadLogs();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  const hasActiveFilters =
    category !== 'ALL' ||
    search.trim() !== '' ||
    userIdFilter !== 'ALL' ||
    warehouseFilter !== 'ALL' ||
    actionFilter !== 'ALL' ||
    startDate !== '' ||
    endDate !== '';

  const clearFilters = () => {
    setCategory('ALL');
    setSearch('');
    setUserIdFilter('ALL');
    setWarehouseFilter('ALL');
    setActionFilter('ALL');
    setStartDate('');
    setEndDate('');
  };

  const pageSize = 20;
  const paged = logs.slice((page - 1) * pageSize, page * pageSize);

  const handleExportCsv = () => {
    if (logs.length === 0) {
      onToast('info', t(lang, 'noData'));
      return;
    }

    const headers = [
      'Timestamp',
      'Performed By',
      'Role',
      'Operation',
      'Action Code',
      'Entity Type',
      'Reference #',
      'Product',
      'SKU',
      'Quantity',
      'Warehouse',
      'Details',
      'IP Address',
    ];

    const csvRows = logs.map((log) => {
      const tx = log.stockTransaction;
      const qtyStr = tx
        ? `${tx.direction === 'OUT' ? '-' : '+'}${tx.quantity} ${tx.unit}`
        : '';
      return [
        `${formatDate(log.createdAt, dateFormat)} ${formatTimePart(log.createdAt)}`,
        log.userName,
        log.userRole,
        getActionMeta(log.action, lang).label,
        log.action,
        log.entityType,
        log.referenceNumber || log.entityId || '',
        tx?.productName || '',
        tx?.productSku || '',
        qtyStr,
        log.warehouseName || t(lang, 'systemWide'),
        log.details,
        log.ipAddress || '',
      ];
    });

    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...csvRows.map((line) => line.map(escapeCsvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const objectUrl = URL.createObjectURL(blob);
    const fileName = `khayre-activity-log-${new Date().toISOString().slice(0, 10)}.csv`;

    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);

    onToast(
      'success',
      lang === 'so' ? `Dhaqdhaqaaqa CSV waa la soo dejiyay (${fileName})` : `Activity log CSV exported (${fileName})`
    );
  };

  const categoryTabs: Array<{ id: ActivityCategory; label: string }> = [
    { id: 'ALL', label: t(lang, 'all') },
    { id: 'STOCK', label: lang === 'so' ? 'Soo Galay & Baxay' : 'Stock In / Out' },
    { id: 'TRANSFERS', label: t(lang, 'navTransfers') },
    { id: 'ADJUSTMENTS', label: lang === 'so' ? 'Sixitaan & Tirin' : 'Adjustments & Counts' },
    { id: 'CATALOG', label: lang === 'so' ? 'Alaab & Bakhaaro' : 'Catalog & Warehouses' },
    { id: 'AUTH', label: lang === 'so' ? 'Gelitaanka' : 'Access & Auth' },
    { id: 'ADMIN', label: lang === 'so' ? 'Shaqaale & Dejin' : 'Staff & Settings' },
  ];

  const isGlobalAccess = ['SUPER_ADMIN', 'GENERAL_MANAGER', 'ACCOUNTANT'].includes(user.role);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t(lang, 'navActivityLog')}</h1>
          <p className="text-sm text-slate-500 mt-0.5">{t(lang, 'activityLogSubtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {t(lang, 'refresh')}
          </button>
          {user.permissions.exportReports && (
            <button
              type="button"
              disabled={loading || logs.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              {t(lang, 'exportCsv')}
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-[#1E4E79] text-white rounded-md hover:bg-[#163A5C] whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            {t(lang, 'print')} / PDF
          </button>
        </div>
      </div>

      {/* Audit Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500 font-medium">
            {lang === 'so' ? 'Wadarta Hawlaha Diiwaangashan' : 'Total Logged Operations'}
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(summary.totalCount)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500 font-medium">
            {lang === 'so' ? 'Xawaaladaha Soo Galay & Baxay' : 'Stock In / Out Operations'}
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {formatNumber(summary.stockTxCount)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500 font-medium">
            {lang === 'so' ? 'Wareejinta & Sixitaanka' : 'Transfers & Adjustments'}
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#1E4E79]">
            {formatNumber(summary.transferAndAdjCount)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500 font-medium">
            {lang === 'so' ? 'Gelitaanka & Maamulka' : 'Access & Admin Events'}
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-800">
            {formatNumber(summary.authAndAdminCount)}
          </p>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-md w-fit no-print">
        {categoryTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCategory(tab.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
              category === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 no-print">
        <div className="relative sm:col-span-2 lg:col-span-6">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              lang === 'so'
                ? 'Raadi isticmaale, rasiid (SIN/SOUT), alaab, ama faahfaahin...'
                : 'Search user, transaction #, product, SKU, or details...'
            }
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1E4E79]"
          />
        </div>

        <select
          value={userIdFilter}
          onChange={(e) => setUserIdFilter(e.target.value)}
          className="lg:col-span-3 px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
        >
          <option value="ALL">
            {t(lang, 'all')} ({t(lang, 'performedBy')})
          </option>
          {facets.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName}
            </option>
          ))}
        </select>

        {isGlobalAccess ? (
          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="lg:col-span-3 px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="ALL">{t(lang, 'allWarehouses')}</option>
            {facets.warehouses.map((w) => (
              <option key={w._id} value={w._id}>
                {w.name}
              </option>
            ))}
          </select>
        ) : (
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="lg:col-span-3 px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="ALL">
              {t(lang, 'all')} ({t(lang, 'operationLabel')})
            </option>
            {facets.actions.map((act) => (
              <option key={act} value={act}>
                {getActionMeta(act, lang).label}
              </option>
            ))}
          </select>
        )}

        {isGlobalAccess && (
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="lg:col-span-4 px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="ALL">
              {t(lang, 'all')} ({t(lang, 'operationLabel')})
            </option>
            {facets.actions.map((act) => (
              <option key={act} value={act}>
                {getActionMeta(act, lang).label}
              </option>
            ))}
          </select>
        )}

        <div className={isGlobalAccess ? 'lg:col-span-4' : 'lg:col-span-6'}>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label={t(lang, 'dateFrom')}
            title={t(lang, 'dateFrom')}
            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          />
        </div>

        <div className={`flex items-center gap-2 ${isGlobalAccess ? 'lg:col-span-4' : 'lg:col-span-6'}`}>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label={t(lang, 'dateTo')}
            title={t(lang, 'dateTo')}
            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          />
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              title={t(lang, 'clearFilters')}
              aria-label={t(lang, 'clearFilters')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{t(lang, 'clearFilters')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <TableSkeleton rows={8} cols={7} />
      ) : logs.length === 0 ? (
        <EmptyState
          title={t(lang, 'noData')}
          description={
            hasActiveFilters
              ? lang === 'so'
                ? 'Ma jiraan hawlo waafaqsan shaandhada hadda jirta.'
                : 'No historical operations match your active filters.'
              : lang === 'so'
              ? 'Dhaqdhaqaaqa nidaamka ayaa halkan ka soo muuqan doona marka hawlo la qabto.'
              : 'System operations and stock transaction audits will appear here as actions occur.'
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
                  <th className="text-left px-4 py-3 font-semibold whitespace-nowrap">
                    {t(lang, 'timestampLabel')}
                  </th>
                  <th className="text-left px-4 py-3 font-semibold whitespace-nowrap">
                    {t(lang, 'performedBy')}
                  </th>
                  <th className="text-left px-4 py-3 font-semibold whitespace-nowrap">
                    {t(lang, 'operationLabel')}
                  </th>
                  <th className="text-left px-4 py-3 font-semibold whitespace-nowrap">
                    {t(lang, 'transactionRef')}
                  </th>
                  <th className="text-left px-4 py-3 font-semibold whitespace-nowrap">
                    {t(lang, 'warehouse')}
                  </th>
                  <th className="text-left px-4 py-3 font-semibold">{t(lang, 'detailsLabel')}</th>
                  <th className="text-right px-4 py-3 font-semibold whitespace-nowrap no-print">
                    {t(lang, 'view')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paged.map((log) => {
                  const meta = getActionMeta(log.action, lang);
                  const tx = log.stockTransaction;
                  const timePart = formatTimePart(log.createdAt);
                  return (
                    <tr key={log._id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-600 whitespace-nowrap align-top">
                        <div className="font-medium text-slate-800">
                          {formatDate(log.createdAt, dateFormat)}
                        </div>
                        <div className="text-[11px] text-slate-500">{timePart}</div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <div className="font-semibold text-slate-900">{log.userName || 'System'}</div>
                        <div className="text-[11px] text-slate-500">
                          {log.userRole ? log.userRole.replace(/_/g, ' ') : '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <div className={`font-semibold ${toneTextClass(meta.tone)}`}>{meta.label}</div>
                        <div className="text-[11px] font-mono text-slate-400">{log.action}</div>
                      </td>

                      <td className="px-4 py-3 align-top min-w-[190px]">
                        {tx ? (
                          <div>
                            <div className="flex items-center gap-1.5 font-mono tabular-nums">
                              <span className="font-semibold text-slate-900">{tx.transactionNumber}</span>
                              <span aria-hidden="true" className="text-slate-400">
                                ·
                              </span>
                              <span
                                className={`font-semibold ${
                                  tx.direction === 'OUT' ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {tx.direction === 'OUT' ? '-' : '+'}
                                {formatNumber(tx.quantity)} {tx.unit}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[230px]">
                              {tx.productName}
                              {tx.productSku ? ` (${tx.productSku})` : ''}
                            </div>
                          </div>
                        ) : log.referenceNumber ? (
                          <div>
                            <div className="font-mono font-semibold text-slate-900">
                              {log.referenceNumber}
                            </div>
                            <div className="text-[11px] text-slate-500">{log.entityType}</div>
                          </div>
                        ) : (
                          <div className="text-slate-600">{log.entityType || '—'}</div>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap align-top text-slate-700">
                        {log.warehouseName || (
                          <span className="text-slate-400">{t(lang, 'systemWide')}</span>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top max-w-md">
                        <p className="text-slate-700 leading-relaxed line-clamp-2">{log.details}</p>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap align-top no-print">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E4E79] hover:bg-slate-100 rounded transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {t(lang, 'view')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            totalItems={logs.length}
            pageSize={pageSize}
            onPageChange={setPage}
            prevLabel={t(lang, 'previous')}
            nextLabel={t(lang, 'next')}
          />
        </div>
      )}

      {/* Audit Detail Inspector Modal */}
      <Modal
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={lang === 'so' ? 'Faahfaahinta Diiwaanka Hantidhawrka' : 'Audit Record Inspection'}
        maxWidth="max-w-2xl"
      >
        {selectedLog && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500">{t(lang, 'timestampLabel')}</p>
                <p className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900">
                  {formatDate(selectedLog.createdAt, dateFormat)} {formatTimePart(selectedLog.createdAt)}
                </p>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">{selectedLog.createdAt}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{t(lang, 'performedBy')}</p>
                <p className="mt-0.5 font-semibold text-slate-900">{selectedLog.userName || 'System'}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedLog.userRole ? selectedLog.userRole.replace(/_/g, ' ') : '—'}
                  {selectedLog.ipAddress ? ` · ${selectedLog.ipAddress}` : ''}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{t(lang, 'operationLabel')}</p>
                <p className={`mt-0.5 font-semibold ${toneTextClass(getActionMeta(selectedLog.action, lang).tone)}`}>
                  {getActionMeta(selectedLog.action, lang).label}
                </p>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">{selectedLog.action}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{t(lang, 'warehouse')}</p>
                <p className="mt-0.5 font-medium text-slate-900">
                  {selectedLog.warehouseName || t(lang, 'systemWide')}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedLog.entityType}
                  {selectedLog.referenceNumber ? ` · ${selectedLog.referenceNumber}` : ''}
                </p>
              </div>
            </div>

            {selectedLog.stockTransaction && (
              <div className="pb-4 border-b border-slate-200">
                <h4 className="text-xs font-semibold text-slate-700 mb-3">
                  {lang === 'so' ? 'Xogta Xawaaladda Kaydka' : 'Linked Stock Transaction'}
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 block">{t(lang, 'txNumber')}</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {selectedLog.stockTransaction.transactionNumber}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t(lang, 'product')}</span>
                    <span className="font-medium text-slate-900">
                      {selectedLog.stockTransaction.productName}
                      {selectedLog.stockTransaction.productSku
                        ? ` (${selectedLog.stockTransaction.productSku})`
                        : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t(lang, 'quantity')}</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        selectedLog.stockTransaction.direction === 'OUT'
                          ? 'text-red-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {selectedLog.stockTransaction.direction === 'OUT' ? '-' : '+'}
                      {formatNumber(selectedLog.stockTransaction.quantity)}{' '}
                      {selectedLog.stockTransaction.unit}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t(lang, 'status')}</span>
                    <span className="font-medium text-slate-900">
                      {selectedLog.stockTransaction.status}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">
                      {lang === 'so' ? 'Abuuray / Xaqiijiyay' : 'Created / Confirmed By'}
                    </span>
                    <span className="font-medium text-slate-900">
                      {selectedLog.stockTransaction.performedByName || '—'}
                      {selectedLog.stockTransaction.confirmedByName &&
                      selectedLog.stockTransaction.confirmedByName !==
                        selectedLog.stockTransaction.performedByName
                        ? ` / ${selectedLog.stockTransaction.confirmedByName}`
                        : ''}
                    </span>
                  </div>
                  {user.permissions.viewValuation &&
                    selectedLog.stockTransaction.totalAmount !== null && (
                      <div>
                        <span className="text-slate-500 block">{t(lang, 'totalValue')}</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatCurrency(selectedLog.stockTransaction.totalAmount)}
                        </span>
                      </div>
                    )}
                </div>
              </div>
            )}

            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1.5">
                {t(lang, 'detailsLabel')}
              </p>
              <p className="text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-3.5">
                {selectedLog.details}
              </p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
