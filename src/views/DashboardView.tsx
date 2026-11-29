import { AlertTriangle, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { NavSection } from '../components/Layout';
import { t } from '../i18n/translations';
import { apiRequest, formatCurrency, formatDate, formatNumber } from '../lib/api';
import type { AuthUser, LanguageCode, Warehouse } from '../types/wms';
import { EmptyState, StatusLabel } from '../components/ui/Common';

const CHART_COLORS = ['#1E4E79', '#2E7D9B', '#0F1E36', '#4B8BBE', '#64748B', '#0284C7'];

export function DashboardView({
  user,
  lang,
  dateFormat,
  onNavigate,
  onToast,
}: {
  user: AuthUser;
  lang: LanguageCode;
  dateFormat: 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY';
  onNavigate?: (nav: NavSection) => void;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [alertsExpanded, setAlertsExpanded] = useState(false);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (warehouseId && warehouseId !== 'ALL') params.set('warehouseId', warehouseId);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      const [dashRes, whRes] = await Promise.all([
        apiRequest(`/api/dashboard?${params.toString()}`),
        apiRequest('/api/warehouses'),
      ]);
      setData(dashRes);
      setWarehouses(whRes.data || []);
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [warehouseId, startDate, endDate]);

  const kpis = data?.kpis || {};
  const charts = data?.charts || {};
  const lowStockAlerts: Array<{
    productId: string;
    productName: string;
    sku: string;
    unit: string;
    warehouseId: string;
    warehouseName: string;
    warehouseCode: string;
    availableQuantity: number;
    minimumStockLevel: number;
    shortfall: number;
    stockStatus: 'OUT_OF_STOCK' | 'LOW_STOCK';
  }> = data?.lowStockAlerts || [];

  const kpiCards = [
    { label: t(lang, 'totalWarehouses'), value: formatNumber(kpis.totalWarehouses ?? 0) },
    { label: t(lang, 'activeWarehouses'), value: formatNumber(kpis.activeWarehouses ?? 0) },
    { label: t(lang, 'totalProducts'), value: formatNumber(kpis.totalProducts ?? 0) },
    { label: t(lang, 'totalStockQty'), value: formatNumber(kpis.totalStockQuantity ?? 0) },
    ...(user.permissions.viewValuation
      ? [{ label: t(lang, 'totalInventoryValue'), value: formatCurrency(kpis.totalInventoryValue ?? 0) }]
      : []),
    { label: t(lang, 'stockInToday'), value: formatNumber(kpis.totalStockInToday ?? 0) },
    { label: t(lang, 'stockOutToday'), value: formatNumber(kpis.totalStockOutToday ?? 0) },
    {
      label: t(lang, 'lowStockProducts'),
      value: formatNumber(kpis.lowStockProducts ?? 0),
      tone: (kpis.lowStockProducts ?? 0) > 0 ? 'text-amber-700' : 'text-slate-900',
      alertState: (kpis.lowStockProducts ?? 0) > 0 ? ('warn' as const) : undefined,
    },
    {
      label: t(lang, 'outOfStockProducts'),
      value: formatNumber(kpis.outOfStockProducts ?? 0),
      tone: (kpis.outOfStockProducts ?? 0) > 0 ? 'text-red-700' : 'text-slate-900',
      alertState: (kpis.outOfStockProducts ?? 0) > 0 ? ('critical' as const) : undefined,
    },
    { label: t(lang, 'pendingTransfers'), value: formatNumber(kpis.pendingTransfers ?? 0) },
    { label: t(lang, 'totalEmployees'), value: formatNumber(kpis.totalEmployees ?? 0) },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">{t(lang, 'navDashboard')}</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              {lang === 'so'
                ? 'Xogta tooska ah ee dhammaan bakhaarada iyo kaydka shirkadda'
                : 'Real-time operational metrics across company warehouses and inventory'}
            </p>
          </div>
          {!loading && lowStockAlerts.length > 0 && (
            <button
              type="button"
              onClick={() => setAlertsExpanded((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-900 rounded hover:bg-amber-100/60 transition-colors whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span className="font-mono tabular-nums">{lowStockAlerts.length}</span>
              <span>{lang === 'so' ? 'Heerka Kaydka Hoose' : 'Threshold Alerts'}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1E4E79]"
          >
            <option value="ALL">{t(lang, 'allWarehouses')}</option>
            {warehouses.map((w) => (
              <option key={w._id} value={w._id}>
                {w.name} ({w.code})
              </option>
            ))}
          </select>

          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label={t(lang, 'dateFrom')}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label={t(lang, 'dateTo')}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          />
        </div>
      </div>

      {/* Low-Stock Threshold Visual Notification Banner */}
      {!loading && lowStockAlerts.length > 0 && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-200 rounded-lg overflow-hidden"
        >
          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-amber-900">
                  {lang === 'so'
                    ? `Digniinta Heerka Kaydka: ${lowStockAlerts.length} alaab ayaa gaaray ama ka hoos maray xadka ugu yar (Minimum Stock Level)`
                    : `Low-Stock Threshold Alert: ${lowStockAlerts.length} product record(s) have reached or fallen below their minimum stock level`}
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-1.5">
                  {lowStockAlerts.slice(0, 4).map((item) => (
                    <span
                      key={`${item.warehouseId}:${item.productId}`}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-medium ${
                        item.stockStatus === 'OUT_OF_STOCK'
                          ? 'bg-red-50 border-red-200 text-red-800'
                          : 'bg-white border-amber-200 text-amber-900'
                      }`}
                    >
                      <span className="truncate max-w-[140px]">{item.productName}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono tabular-nums">
                        {formatNumber(item.availableQuantity)}/{formatNumber(item.minimumStockLevel)}
                      </span>
                    </span>
                  ))}
                  {lowStockAlerts.length > 4 && (
                    <span className="text-[11px] font-medium text-amber-800">
                      +{lowStockAlerts.length - 4} {lang === 'so' ? 'kale' : 'more'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setAlertsExpanded((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-amber-300 text-amber-900 rounded hover:bg-amber-100/60 whitespace-nowrap"
              >
                {alertsExpanded ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    {lang === 'so' ? 'Qari' : 'Hide'}
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    {lang === 'so' ? 'Eeg Liiska' : 'Inspect Items'}
                  </>
                )}
              </button>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#1E4E79] text-white rounded hover:bg-[#163A5C] whitespace-nowrap"
                >
                  <span>{t(lang, 'navInventory')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {alertsExpanded && (
            <div className="border-t border-amber-200 bg-white overflow-x-auto max-h-64">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2 font-semibold">{t(lang, 'product')}</th>
                    <th className="text-left px-4 py-2 font-semibold">{t(lang, 'warehouse')}</th>
                    <th className="text-right px-4 py-2 font-semibold">{t(lang, 'availableQty')}</th>
                    <th className="text-right px-4 py-2 font-semibold">{t(lang, 'minStockLevel')}</th>
                    <th className="text-right px-4 py-2 font-semibold">{lang === 'so' ? 'Dhiman' : 'Shortfall'}</th>
                    <th className="text-left px-4 py-2 font-semibold">{t(lang, 'status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lowStockAlerts.map((item) => (
                    <tr key={`${item.warehouseId}:${item.productId}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2 font-medium text-slate-900">
                        {item.productName}{' '}
                        <span className="font-mono text-[11px] text-slate-400">({item.sku})</span>
                      </td>
                      <td className="px-4 py-2 text-slate-700">
                        {item.warehouseName}{' '}
                        <span className="font-mono text-[11px] text-slate-400">({item.warehouseCode})</span>
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold">
                        {formatNumber(item.availableQuantity)} {item.unit}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-600">
                        {formatNumber(item.minimumStockLevel)} {item.unit}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-red-700 font-semibold">
                        -{formatNumber(item.shortfall)}
                      </td>
                      <td className="px-4 py-2">
                        <StatusLabel
                          status={item.stockStatus}
                          label={item.stockStatus === 'OUT_OF_STOCK' ? t(lang, 'outOfStock') : t(lang, 'lowStock')}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className={`bg-white border rounded-lg p-4 ${
              card.alertState === 'critical'
                ? 'border-red-300'
                : card.alertState === 'warn'
                ? 'border-amber-300'
                : 'border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-500 truncate">{card.label}</p>
              {card.alertState && (
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                    card.alertState === 'critical'
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-3 h-3" />
                  {lang === 'so' ? 'Digniin' : 'Alert'}
                </span>
              )}
            </div>
            <p className={`mt-2 text-xl font-bold font-mono tabular-nums ${card.tone || 'text-slate-900'}`}>
              {loading ? '—' : card.value}
            </p>
          </div>
        ))}
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Stock In vs Stock Out */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">{t(lang, 'chartStockInVsOut')}</h3>
          <div className="h-64">
            {charts.stockInVsOut?.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.stockInVsOut}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="stockIn" name={t(lang, 'navStockIn')} fill="#1E4E79" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="stockOut" name={t(lang, 'navStockOut')} fill="#64748B" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                {t(lang, 'noData')}
              </div>
            )}
          </div>
        </div>

        {/* 2. Inventory Distribution by Warehouse */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">{t(lang, 'chartWhDistribution')}</h3>
          <div className="h-64">
            {charts.warehouseDistribution?.some((w: any) => w.quantity > 0) ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={charts.warehouseDistribution.filter((w: any) => w.quantity > 0)}
                    dataKey="quantity"
                    nameKey="warehouseName"
                    cx="50%"
                    cy="50%"
                    outerRadius={88}
                    label={({ name, percent }) => `${name} (${((percent ?? 0) * 100).toFixed(0)}%)`}
                  >
                    {charts.warehouseDistribution.map((_: any, idx: number) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                {t(lang, 'noData')}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 3. Top 10 Products by Stock Quantity */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">{t(lang, 'chartTopProducts')}</h3>
          <div className="h-64">
            {charts.topProducts?.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.topProducts} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis dataKey="name" type="category" width={110} tick={{ fontSize: 11, fill: '#334155' }} />
                  <Tooltip />
                  <Bar dataKey="quantity" name={t(lang, 'quantity')} fill="#1E4E79" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                {t(lang, 'noData')}
              </div>
            )}
          </div>
        </div>

        {/* 4. Monthly Stock Movement */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">{t(lang, 'chartMonthlyMovement')}</h3>
          <div className="h-64">
            {charts.monthlyMovement?.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={charts.monthlyMovement}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area
                    type="monotone"
                    dataKey="inbound"
                    name={t(lang, 'navStockIn')}
                    stroke="#1E4E79"
                    fill="#1E4E79"
                    fillOpacity={0.18}
                  />
                  <Area
                    type="monotone"
                    dataKey="outbound"
                    name={t(lang, 'navStockOut')}
                    stroke="#475569"
                    fill="#475569"
                    fillOpacity={0.12}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                {t(lang, 'noData')}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. Warehouse Inventory Valuation + Recent Movements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {user.permissions.viewValuation && (
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">{t(lang, 'chartWhValuation')}</h3>
            <div className="h-64">
              {charts.warehouseValuation?.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.warehouseValuation}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip formatter={(val: any) => formatCurrency(Number(val))} />
                    <Bar dataKey="value" name={t(lang, 'totalValue')} fill="#0F1E36" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  {t(lang, 'noData')}
                </div>
              )}
            </div>
          </div>
        )}

        <div className={`bg-white border border-slate-200 rounded-lg overflow-hidden ${user.permissions.viewValuation ? '' : 'lg:col-span-2'}`}>
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">{t(lang, 'recentMovements')}</h3>
          </div>
          {data?.recentTransactions?.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{t(lang, 'txNumber')}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{t(lang, 'product')}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{t(lang, 'warehouse')}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{t(lang, 'quantity')}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{t(lang, 'date')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentTransactions.map((tx: any) => (
                    <tr key={tx._id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-slate-800">{tx.transactionNumber}</td>
                      <td className="px-4 py-2.5 text-slate-900 font-medium">{tx.productName}</td>
                      <td className="px-4 py-2.5 text-slate-600">{tx.warehouseName}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                        {tx.movementType.includes('IN') ? '+' : '-'}
                        {formatNumber(tx.quantity)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-500">
                        {formatDate(tx.transactionDate, dateFormat)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-6">
              <EmptyState title={t(lang, 'noData')} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
