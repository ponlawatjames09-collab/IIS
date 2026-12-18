import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  TrendingUp,
  AlertCircle,
  Loader2,
  CheckCircle2,
  CalendarDays,
  Clock,
  XCircle,
  HelpCircle,
  BarChart3,
  DollarSign
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';
import {
  QuotationRecord,
  QUOTATION_STATUS_OPTIONS,
  fetchQuotations,
  updateQuotationWinRate,
  normalizeQuotationStatus,
  extractQuotationMonthYear
} from '../sheetsService';
import { SystemSettings } from '../types';

interface QuotationDashboardProps {
  settings: SystemSettings;
  accessToken: string | null;
}

type StatusFilterKey = 'ALL' | 'ดำเนินการแล้ว' | 'กำลังดำเนินการ' | 'ไม่อนุมัติ' | 'ยังไม่ระบุ';

const STATUS_STYLE_MAP: Record<
  'ดำเนินการแล้ว' | 'กำลังดำเนินการ' | 'ไม่อนุมัติ' | 'ยังไม่ระบุ',
  {
    badge: string;
    select: string;
    cardBg: string;
    text: string;
    barColor: string;
  }
> = {
  ดำเนินการแล้ว: {
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    select: 'bg-emerald-50 border-emerald-300 text-emerald-800 font-semibold',
    cardBg: 'bg-emerald-50/70 border-emerald-200',
    text: 'text-emerald-700',
    barColor: '#10b981'
  },
  กำลังดำเนินการ: {
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    select: 'bg-amber-50 border-amber-300 text-amber-800 font-semibold',
    cardBg: 'bg-amber-50/70 border-amber-200',
    text: 'text-amber-700',
    barColor: '#f59e0b'
  },
  ไม่อนุมัติ: {
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    select: 'bg-rose-50 border-rose-300 text-rose-800 font-semibold',
    cardBg: 'bg-rose-50/70 border-rose-200',
    text: 'text-rose-700',
    barColor: '#f43f5e'
  },
  ยังไม่ระบุ: {
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
    select: 'bg-white border-slate-300 text-slate-700',
    cardBg: 'bg-slate-50 border-slate-200',
    text: 'text-slate-600',
    barColor: '#94a3b8'
  }
};

export default function QuotationDashboard({ settings, accessToken }: QuotationDashboardProps) {
  const [quotations, setQuotations] = useState<QuotationRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [updatingRowIndex, setUpdatingRowIndex] = useState<number | null>(null);
  const [dirtyRows, setDirtyRows] = useState<Record<number, boolean>>({});

  const [selectedMonthFilter, setSelectedMonthFilter] = useState<string>('ALL');
  const [selectedJobTypeFilter, setSelectedJobTypeFilter] = useState<'ALL' | 'CM' | 'PM'>('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<StatusFilterKey>('ALL');

  useEffect(() => {
    loadQuotations(false);
  }, [settings.spreadsheetId, accessToken]);

  const loadQuotations = async (forceRefresh = false) => {
    if (!settings.spreadsheetId || !accessToken) return;
    setIsLoading(true);
    setError(null);
    try {
      const parseDateToMs = (dateStr: string) => {
        if (!dateStr) return 0;
        const dt = new Date(dateStr);
        if (!isNaN(dt.getTime())) return dt.getTime();
        const parts = dateStr.split(/[/-]/);
        if (parts.length >= 3) {
          const d = parseInt(parts[0], 10);
          const m = parseInt(parts[1], 10) - 1;
          let y = parseInt(parts[2], 10);
          if (y > 2400) y -= 543;
          else if (y < 100) y += 2000;
          const dObj = new Date(y, m, d);
          if (!isNaN(dObj.getTime())) return dObj.getTime();
        }
        return 0;
      };

      const data = await fetchQuotations(settings.spreadsheetId, accessToken, forceRefresh);
      data.sort((a, b) => parseDateToMs(b.date) - parseDateToMs(a.date) || b.rowIndex - a.rowIndex);
      setQuotations(data);
      setDirtyRows({});
    } catch (err: any) {
      console.error(err);
      const msg = String(err?.message || '');
      if (msg.includes('429') || msg.toLowerCase().includes('quota exceeded')) {
        setError('Google Sheets มีการเรียกอ่านข้อมูลถี่เกินโควต้าต่อนาที กรุณารอสักครู่ (ประมาณ 15–30 วินาที) แล้วกด Refresh Data อีกครั้ง');
      } else {
        setError('Could not load quotation data. Please ensure the "Quotations" sheet exists.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdateRow = async (rowIndex: number, newRate: number, jobType: string, status: string) => {
    if (!settings.spreadsheetId || !accessToken) return;
    setUpdatingRowIndex(rowIndex);
    setError(null);
    setSuccessMsg(null);

    const statusToSave = status && status !== 'ยังไม่ระบุ' ? status : 'กำลังดำเนินการ';

    try {
      await updateQuotationWinRate(settings.spreadsheetId, rowIndex, newRate, jobType, accessToken, statusToSave);
      setSuccessMsg('บันทึกข้อมูลใบเสนอราคาและสถานะ (ช่อง K) เรียบร้อยแล้ว!');

      setQuotations(prev =>
        prev.map(q =>
          q.rowIndex === rowIndex ? { ...q, winRate: newRate, jobType, status: statusToSave } : q
        )
      );
      setDirtyRows(prev => {
        const next = { ...prev };
        delete next[rowIndex];
        return next;
      });

      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err.message || 'Failed to update quotation');
    } finally {
      setUpdatingRowIndex(null);
    }
  };

  const handleWinRateChangeLocally = (rowIndex: number, value: string) => {
    setQuotations(prev =>
      prev.map(q => (q.rowIndex === rowIndex ? { ...q, winRate: parseInt(value, 10) || 0 } : q))
    );
    setDirtyRows(prev => ({ ...prev, [rowIndex]: true }));
  };

  const handleJobTypeChangeLocally = (rowIndex: number, value: string) => {
    setQuotations(prev => prev.map(q => (q.rowIndex === rowIndex ? { ...q, jobType: value } : q)));
    setDirtyRows(prev => ({ ...prev, [rowIndex]: true }));
  };

  const handleStatusChangeLocally = (rowIndex: number, value: string) => {
    setQuotations(prev => prev.map(q => (q.rowIndex === rowIndex ? { ...q, status: value } : q)));
    setDirtyRows(prev => ({ ...prev, [rowIndex]: true }));
  };

  type MonthlyStatEntry = {
    pm: number;
    cm: number;
    totalCount: number;
    totalValue: number;
    cmValue: number;
    pmValue: number;
    doneCount: number;
    doneValue: number;
    inProgressCount: number;
    inProgressValue: number;
    rejectedCount: number;
    rejectedValue: number;
    unspecifiedCount: number;
    unspecifiedValue: number;
    sortKey: number;
  };

  // Summary scoped by JobType filter (and Month filter for status/overall KPIs)
  const quotationsByJobType = useMemo(() => {
    return quotations.filter(q => {
      if (selectedJobTypeFilter !== 'ALL' && (q.jobType || '').toUpperCase() !== selectedJobTypeFilter) return false;
      return true;
    });
  }, [quotations, selectedJobTypeFilter]);

  const monthlyStats = useMemo(() => {
    return quotationsByJobType.reduce<Record<string, MonthlyStatEntry>>((acc, q) => {
      const { key: month, sortKey } = extractQuotationMonthYear(q.date, `${q.quotationNumber || ''} ${q.fileName || ''}`);

      if (!acc[month]) {
        acc[month] = {
          pm: 0,
          cm: 0,
          totalCount: 0,
          totalValue: 0,
          cmValue: 0,
          pmValue: 0,
          doneCount: 0,
          doneValue: 0,
          inProgressCount: 0,
          inProgressValue: 0,
          rejectedCount: 0,
          rejectedValue: 0,
          unspecifiedCount: 0,
          unspecifiedValue: 0,
          sortKey
        };
      }

      const amt = q.totalAmount || 0;
      acc[month].totalCount += 1;
      acc[month].totalValue += amt;

      if ((q.jobType || '').toUpperCase() === 'PM') {
        acc[month].pm += 1;
        acc[month].pmValue += amt;
      } else {
        acc[month].cm += 1;
        acc[month].cmValue += amt;
      }

      const st = normalizeQuotationStatus(q.status);
      if (st === 'ดำเนินการแล้ว') {
        acc[month].doneCount += 1;
        acc[month].doneValue += amt;
      } else if (st === 'กำลังดำเนินการ') {
        acc[month].inProgressCount += 1;
        acc[month].inProgressValue += amt;
      } else if (st === 'ไม่อนุมัติ') {
        acc[month].rejectedCount += 1;
        acc[month].rejectedValue += amt;
      } else {
        acc[month].unspecifiedCount += 1;
        acc[month].unspecifiedValue += amt;
      }

      return acc;
    }, {});
  }, [quotationsByJobType]);

  const sortedMonthlyEntries: [string, MonthlyStatEntry][] = useMemo(
    () => (Object.entries(monthlyStats) as [string, MonthlyStatEntry][]).sort((a, b) => b[1].sortKey - a[1].sortKey),
    [monthlyStats]
  );

  const chartMonthlyData = useMemo(() => {
    return [...sortedMonthlyEntries]
      .sort((a, b) => a[1].sortKey - b[1].sortKey)
      .map(([month, s]) => ({
        month,
        ดำเนินการแล้ว: Math.round(s.doneValue),
        กำลังดำเนินการ: Math.round(s.inProgressValue),
        ไม่อนุมัติ: Math.round(s.rejectedValue),
        ยังไม่ระบุ: Math.round(s.unspecifiedValue),
        totalValue: Math.round(s.totalValue),
        totalCount: s.totalCount
      }));
  }, [sortedMonthlyEntries]);

  // Overall Summary KPIs (for current month + jobType selection)
  const overallSummary = useMemo(() => {
    const scopeList = quotationsByJobType.filter(q => {
      if (selectedMonthFilter === 'ALL') return true;
      const { key } = extractQuotationMonthYear(q.date, `${q.quotationNumber || ''} ${q.fileName || ''}`);
      return key === selectedMonthFilter;
    });

    const summary = {
      totalCount: scopeList.length,
      totalValue: 0,
      doneCount: 0,
      doneValue: 0,
      inProgressCount: 0,
      inProgressValue: 0,
      rejectedCount: 0,
      rejectedValue: 0,
      unspecifiedCount: 0,
      unspecifiedValue: 0,
      expectedValue: 0
    };

    scopeList.forEach(q => {
      const amt = q.totalAmount || 0;
      summary.totalValue += amt;
      summary.expectedValue += amt * ((q.winRate || 0) / 100);
      const st = normalizeQuotationStatus(q.status);
      if (st === 'ดำเนินการแล้ว') {
        summary.doneCount += 1;
        summary.doneValue += amt;
      } else if (st === 'กำลังดำเนินการ') {
        summary.inProgressCount += 1;
        summary.inProgressValue += amt;
      } else if (st === 'ไม่อนุมัติ') {
        summary.rejectedCount += 1;
        summary.rejectedValue += amt;
      } else {
        summary.unspecifiedCount += 1;
        summary.unspecifiedValue += amt;
      }
    });

    return summary;
  }, [quotationsByJobType, selectedMonthFilter]);

  const filteredQuotations = useMemo(() => {
    return quotationsByJobType.filter(q => {
      const { key: mKey } = extractQuotationMonthYear(q.date, `${q.quotationNumber || ''} ${q.fileName || ''}`);
      if (selectedMonthFilter !== 'ALL' && mKey !== selectedMonthFilter) return false;
      if (selectedStatusFilter !== 'ALL' && normalizeQuotationStatus(q.status) !== selectedStatusFilter) return false;
      return true;
    });
  }, [quotationsByJobType, selectedMonthFilter, selectedStatusFilter]);

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB', maximumFractionDigits: 0 }).format(val || 0);
  };

  return (
    <div className="space-y-6 font-sans">
      {/* Header & Filters */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-indigo-600" />
            Quotations Dashboard
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            สรุปยอดใบเสนอราคารายเดือน ยอดรวมทั้งหมด และติดตามสถานะใบเสนอราคา (ดำเนินการแล้ว / กำลังดำเนินการ / ไม่อนุมัติ)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded px-3 py-1.5">
            <CalendarDays className="w-4 h-4 text-indigo-600" />
            <span className="text-xs font-semibold text-slate-600">กรองเดือน:</span>
            <select
              value={selectedMonthFilter}
              onChange={(e) => setSelectedMonthFilter(e.target.value)}
              className="text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
            >
              <option value="ALL">ทุกเดือน (All Months)</option>
              {sortedMonthlyEntries.map(([mKey, stats]) => (
                <option key={mKey} value={mKey}>
                  เดือน {mKey} ({stats.totalCount} ใบ · CM: {stats.cm}, PM: {stats.pm})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded border border-slate-200">
            {(['ALL', 'CM', 'PM'] as const).map(type => (
              <button
                key={type}
                onClick={() => setSelectedJobTypeFilter(type)}
                className={`px-2.5 py-1 rounded text-xs font-bold transition-colors cursor-pointer ${
                  selectedJobTypeFilter === type
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {type === 'ALL' ? 'ทุกประเภท' : `เฉพาะ ${type}`}
              </button>
            ))}
          </div>

          <button
            onClick={() => loadQuotations(true)}
            className="px-4 py-1.5 bg-white border border-slate-300 rounded text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Refresh Data
          </button>
        </div>
      </div>

      {/* Status Filter Strip */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
        <span className="text-xs font-bold text-slate-600 mr-1">กรองตามสถานะ (ช่อง K):</span>
        {(
          [
            { key: 'ALL', label: 'ทั้งหมด' },
            { key: 'ดำเนินการแล้ว', label: 'ดำเนินการแล้ว' },
            { key: 'กำลังดำเนินการ', label: 'กำลังดำเนินการ' },
            { key: 'ไม่อนุมัติ', label: 'ไม่อนุมัติ' },
            ...(overallSummary.unspecifiedCount > 0 ? [{ key: 'ยังไม่ระบุ', label: 'ยังไม่ระบุ' }] : [])
          ] as { key: StatusFilterKey; label: string }[]
        ).map(opt => (
          <button
            key={opt.key}
            onClick={() => setSelectedStatusFilter(opt.key)}
            className={`px-3 py-1 rounded-md text-xs font-bold border transition-colors cursor-pointer ${
              selectedStatusFilter === opt.key
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 bg-red-50 text-red-700 rounded-md flex items-start gap-3 border border-red-100">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="text-sm font-medium">{error}</p>
        </div>
      )}

      {successMsg && (
        <div className="p-4 bg-emerald-50 text-emerald-700 rounded-md flex items-start gap-3 border border-emerald-100">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="text-sm font-medium">{successMsg}</p>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
        </div>
      ) : (
        <>
          {/* OVERALL SUMMARY & STATUS BREAKDOWN CARDS */}
          <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <DollarSign className="w-4 h-4 text-indigo-600" />
                  <span>
                    สรุปยอดรวมใบเสนอราคา & สถานะ ({selectedMonthFilter === 'ALL' ? 'รวมทุกเดือน' : `เดือน ${selectedMonthFilter}`}
                    {selectedJobTypeFilter !== 'ALL' ? ` · ${selectedJobTypeFilter}` : ''})
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  แสดงยอดรวมทั้งหมดและแยกตามสถานะในช่อง K ของแผ่นงาน Quotations
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded">
                รวม {overallSummary.totalCount} ใบ
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Total All */}
              <div className="p-4 rounded-lg border border-indigo-200 bg-indigo-50/60 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-800 uppercase">ยอดรวมทั้งหมด</span>
                  <FileText className="w-4 h-4 text-indigo-600" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-black font-mono text-indigo-900">
                    {formatCurrency(overallSummary.totalValue)}
                  </div>
                  <div className="text-xs text-indigo-700 mt-1 flex items-center justify-between">
                    <span>ทั้งหมด {overallSummary.totalCount} รายการ</span>
                    <span className="font-mono font-semibold">
                      คาดการณ์: {formatCurrency(overallSummary.expectedValue)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Done */}
              <div
                onClick={() => setSelectedStatusFilter(selectedStatusFilter === 'ดำเนินการแล้ว' ? 'ALL' : 'ดำเนินการแล้ว')}
                className={`p-4 rounded-lg border cursor-pointer transition-all flex flex-col justify-between ${STATUS_STYLE_MAP['ดำเนินการแล้ว'].cardBg} ${
                  selectedStatusFilter === 'ดำเนินการแล้ว' ? 'ring-2 ring-emerald-500' : 'hover:shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-800">ดำเนินการแล้ว</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-black font-mono text-emerald-800">
                    {formatCurrency(overallSummary.doneValue)}
                  </div>
                  <div className="text-xs text-emerald-700 mt-1 flex items-center justify-between">
                    <span className="font-bold">{overallSummary.doneCount} รายการ</span>
                    <span className="font-mono">
                      {overallSummary.totalValue > 0
                        ? `${Math.round((overallSummary.doneValue / overallSummary.totalValue) * 100)}% ของยอดรวม`
                        : '0%'}
                    </span>
                  </div>
                </div>
              </div>

              {/* In Progress */}
              <div
                onClick={() => setSelectedStatusFilter(selectedStatusFilter === 'กำลังดำเนินการ' ? 'ALL' : 'กำลังดำเนินการ')}
                className={`p-4 rounded-lg border cursor-pointer transition-all flex flex-col justify-between ${STATUS_STYLE_MAP['กำลังดำเนินการ'].cardBg} ${
                  selectedStatusFilter === 'กำลังดำเนินการ' ? 'ring-2 ring-amber-500' : 'hover:shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-800">กำลังดำเนินการ</span>
                  <Clock className="w-4 h-4 text-amber-600" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-black font-mono text-amber-800">
                    {formatCurrency(overallSummary.inProgressValue)}
                  </div>
                  <div className="text-xs text-amber-700 mt-1 flex items-center justify-between">
                    <span className="font-bold">{overallSummary.inProgressCount} รายการ</span>
                    <span className="font-mono">
                      {overallSummary.totalValue > 0
                        ? `${Math.round((overallSummary.inProgressValue / overallSummary.totalValue) * 100)}% ของยอดรวม`
                        : '0%'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Rejected */}
              <div
                onClick={() => setSelectedStatusFilter(selectedStatusFilter === 'ไม่อนุมัติ' ? 'ALL' : 'ไม่อนุมัติ')}
                className={`p-4 rounded-lg border cursor-pointer transition-all flex flex-col justify-between ${STATUS_STYLE_MAP['ไม่อนุมัติ'].cardBg} ${
                  selectedStatusFilter === 'ไม่อนุมัติ' ? 'ring-2 ring-rose-500' : 'hover:shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-800">ไม่อนุมัติ</span>
                  <XCircle className="w-4 h-4 text-rose-600" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-black font-mono text-rose-800">
                    {formatCurrency(overallSummary.rejectedValue)}
                  </div>
                  <div className="text-xs text-rose-700 mt-1 flex items-center justify-between">
                    <span className="font-bold">{overallSummary.rejectedCount} รายการ</span>
                    <span className="font-mono">
                      {overallSummary.totalValue > 0
                        ? `${Math.round((overallSummary.rejectedValue / overallSummary.totalValue) * 100)}% ของยอดรวม`
                        : '0%'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {overallSummary.unspecifiedCount > 0 && (
              <div className="flex items-center justify-between px-3 py-2 bg-slate-50 border border-slate-200 rounded text-xs text-slate-600">
                <span className="flex items-center gap-1.5">
                  <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                  รายการเดิมที่ยังไม่ระบุสถานะในช่อง K:
                </span>
                <span className="font-mono font-bold">
                  {overallSummary.unspecifiedCount} รายการ ({formatCurrency(overallSummary.unspecifiedValue)})
                </span>
              </div>
            )}
          </div>

          {/* MONTHLY REVENUE CHART BY STATUS */}
          {chartMonthlyData.length > 0 && (
            <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-indigo-600" />
                    <span>กราฟสรุปยอดใบเสนอราคาแต่ละเดือน แยกตามสถานะ</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">เปรียบเทียบมูลค่ารายเดือน (บาท) ระหว่าง ดำเนินการแล้ว · กำลังดำเนินการ · ไม่อนุมัติ</p>
                </div>
              </div>
              <div className="h-64 w-full text-xs">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartMonthlyData} margin={{ top: 10, right: 16, left: 10, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      tickFormatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)}
                    />
                    <Tooltip formatter={(value: any, name: any) => [formatCurrency(Number(value) || 0), name]} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="ดำเนินการแล้ว" stackId="s" fill="#10b981" />
                    <Bar dataKey="กำลังดำเนินการ" stackId="s" fill="#f59e0b" />
                    <Bar dataKey="ไม่อนุมัติ" stackId="s" fill="#f43f5e" />
                    {overallSummary.unspecifiedCount > 0 && (
                      <Bar dataKey="ยังไม่ระบุ" stackId="s" fill="#94a3b8" />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Monthly Stats Cards (Clickable to filter by month) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sortedMonthlyEntries.map(([month, stats]) => {
              const isSelected = selectedMonthFilter === month;
              return (
                <div
                  key={month}
                  onClick={() => setSelectedMonthFilter(isSelected ? 'ALL' : month)}
                  className={`bg-white p-5 rounded-lg border transition-all cursor-pointer shadow-sm relative overflow-hidden ${
                    isSelected ? 'border-indigo-600 ring-2 ring-indigo-500/20' : 'border-slate-200 hover:border-indigo-300'
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-bold text-slate-800 flex items-center gap-2">
                      <CalendarDays className="w-4 h-4 text-indigo-600" />
                      เดือน {month}
                    </h3>
                    <span className="text-[11px] font-semibold text-indigo-600">
                      {isSelected ? 'กำลังกรองเดือนนี้ (คลิกเพื่อดูทั้งหมด)' : `${stats.totalCount} ใบ · คลิกกรอง`}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div className="bg-blue-50 p-2.5 rounded border border-blue-100">
                      <p className="text-[11px] text-blue-600 font-bold uppercase tracking-wider">PM Jobs</p>
                      <p className="text-xl font-black text-blue-800">{stats.pm}</p>
                      <p className="text-[11px] font-mono text-blue-700">{formatCurrency(stats.pmValue)}</p>
                    </div>
                    <div className="bg-orange-50 p-2.5 rounded border border-orange-100">
                      <p className="text-[11px] text-orange-600 font-bold uppercase tracking-wider">CM Jobs</p>
                      <p className="text-xl font-black text-orange-800">{stats.cm}</p>
                      <p className="text-[11px] font-mono text-orange-700">{formatCurrency(stats.cmValue)}</p>
                    </div>
                  </div>

                  {/* Per-month Status Summary */}
                  <div className="space-y-1.5 text-xs bg-slate-50/80 p-2.5 rounded border border-slate-100 mb-3">
                    <div className="flex items-center justify-between">
                      <span className="text-emerald-700 font-semibold">ดำเนินการแล้ว ({stats.doneCount})</span>
                      <span className="font-mono font-bold text-emerald-700">{formatCurrency(stats.doneValue)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-amber-700 font-semibold">กำลังดำเนินการ ({stats.inProgressCount})</span>
                      <span className="font-mono font-bold text-amber-700">{formatCurrency(stats.inProgressValue)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-rose-700 font-semibold">ไม่อนุมัติ ({stats.rejectedCount})</span>
                      <span className="font-mono font-bold text-rose-700">{formatCurrency(stats.rejectedValue)}</span>
                    </div>
                    {stats.unspecifiedCount > 0 && (
                      <div className="flex items-center justify-between text-slate-500">
                        <span>ยังไม่ระบุ ({stats.unspecifiedCount})</span>
                        <span className="font-mono">{formatCurrency(stats.unspecifiedValue)}</span>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-slate-100 pt-2.5 flex justify-between items-center">
                    <span className="text-xs text-slate-500 font-semibold">ยอดรวมประจำเดือน</span>
                    <span className="text-sm font-black font-mono text-slate-800">{formatCurrency(stats.totalValue)}</span>
                  </div>
                </div>
              );
            })}

            {sortedMonthlyEntries.length === 0 && (
              <div className="col-span-full py-12 text-center border-2 border-dashed border-slate-200 rounded-lg text-slate-500">
                <FileText className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                <p>No quotation data found.</p>
                <p className="text-sm mt-1">Use the Quotation Reader to scan and save quotations.</p>
              </div>
            )}
          </div>

          {/* Quotation List */}
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-slate-700 text-sm">
                รายการใบเสนอราคา ({selectedMonthFilter === 'ALL' ? 'ทุกเดือน' : `เดือน ${selectedMonthFilter}`}
                {selectedStatusFilter !== 'ALL' ? ` · สถานะ: ${selectedStatusFilter}` : ''}) — แสดง {filteredQuotations.length} รายการ
                <span className="ml-2 font-mono text-indigo-700">
                  ({formatCurrency(filteredQuotations.reduce((s, q) => s + (q.totalAmount || 0), 0))})
                </span>
              </h3>
              {(selectedMonthFilter !== 'ALL' || selectedStatusFilter !== 'ALL') && (
                <button
                  onClick={() => {
                    setSelectedMonthFilter('ALL');
                    setSelectedStatusFilter('ALL');
                  }}
                  className="text-xs font-bold text-indigo-600 hover:underline cursor-pointer"
                >
                  ล้างตัวกรองทั้งหมด
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Month</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Quotation No.</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Job Name</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Job Type</th>
                    <th className="px-4 py-3">Win Prob (%)</th>
                    <th className="px-4 py-3">สถานะ (ช่อง K)</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredQuotations.map((q) => {
                    const mInfo = extractQuotationMonthYear(q.date, `${q.quotationNumber || ''} ${q.fileName || ''}`);
                    const normStatus = normalizeQuotationStatus(q.status);
                    const selectColorClass = STATUS_STYLE_MAP[normStatus].select;
                    const isDirty = Boolean(dirtyRows[q.rowIndex]);
                    return (
                      <tr key={q.id || q.rowIndex} className="hover:bg-slate-50">
                        <td className="px-4 py-3 whitespace-nowrap font-mono font-bold text-indigo-700">{mInfo.key}</td>
                        <td className="px-4 py-3 whitespace-nowrap">{q.date}</td>
                        <td className="px-4 py-3 whitespace-nowrap font-medium">{q.quotationNumber}</td>
                        <td className="px-4 py-3 max-w-[150px] truncate" title={q.customerName}>{q.customerName}</td>
                        <td className="px-4 py-3 max-w-[200px] truncate" title={q.jobName}>{q.jobName}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-right font-mono font-semibold text-slate-800">
                          {formatCurrency(q.totalAmount)}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            value={q.jobType}
                            onChange={(e) => handleJobTypeChangeLocally(q.rowIndex, e.target.value)}
                            className="px-2 py-1 bg-white border border-slate-300 rounded text-xs focus:ring-1 focus:ring-indigo-500"
                          >
                            <option value="PM">PM</option>
                            <option value="CM">CM</option>
                            <option value="Other">Other</option>
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={q.winRate}
                              onChange={(e) => handleWinRateChangeLocally(q.rowIndex, e.target.value)}
                              className="w-16 px-2 py-1 bg-white border border-slate-300 rounded text-xs focus:ring-1 focus:ring-indigo-500"
                            />
                            <span className="text-xs text-slate-500">%</span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <select
                            value={q.status || ''}
                            onChange={(e) => handleStatusChangeLocally(q.rowIndex, e.target.value)}
                            className={`px-2 py-1 border rounded text-xs focus:ring-1 focus:ring-indigo-500 cursor-pointer ${selectColorClass}`}
                          >
                            {!q.status && <option value="">-- ยังไม่ระบุ --</option>}
                            {QUOTATION_STATUS_OPTIONS.map(opt => (
                              <option key={opt} value={opt} className="bg-white text-slate-800">
                                {opt}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            onClick={() => handleUpdateRow(q.rowIndex, q.winRate, q.jobType, q.status || 'กำลังดำเนินการ')}
                            disabled={updatingRowIndex === q.rowIndex}
                            className={`px-3 py-1 rounded text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${
                              isDirty
                                ? 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm'
                                : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                            }`}
                          >
                            {updatingRowIndex === q.rowIndex ? 'Saving...' : 'Update'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredQuotations.length === 0 && (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                        No quotations found for the selected filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
