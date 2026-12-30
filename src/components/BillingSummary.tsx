import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { ServiceJob } from '../types';
import {
  FileText,
  Building2,
  DollarSign,
  ChevronDown,
  ChevronRight,
  Download,
  CheckCircle2,
  AlertTriangle,
  Search,
  CalendarDays,
  Phone
} from 'lucide-react';

interface BillingSummaryProps {
  jobs: ServiceJob[];
  yearlyJobs?: ServiceJob[];
  activeMonthYear?: string;
}

const isBillableEligible = (job: ServiceJob): boolean => {
  const jt = String(job.jobType || '').trim().toUpperCase();
  const ws = String(job.warrantyStatus || '').trim().toLowerCase();
  return (jt.startsWith('PM') && ws === 'contract') || (jt === 'CM' && ws === 'paid repair');
};

const getMonthString = (dateStr: string) => {
  if (!dateStr) return 'Unknown';
  const parts = dateStr.split(/[\/-]/);
  if (parts.length >= 3) {
    if (dateStr.includes('-')) {
      const y = parts[0].length === 4 ? parts[0] : parts[2];
      const m = parts[0].length === 4 ? parts[1] : parts[1];
      return `${String(m).padStart(2, '0')}/${y}`;
    } else {
      let y = parts[2];
      if (y.length === 2) y = '20' + y;
      return `${String(parts[1]).padStart(2, '0')}/${y}`;
    }
  }
  return 'Unknown';
};

export default function BillingSummary({ jobs, yearlyJobs, activeMonthYear }: BillingSummaryProps) {
  const hasYearly = Boolean(yearlyJobs && yearlyJobs.length > 0);
  const [scope, setScope] = useState<'all' | 'current'>(hasYearly ? 'all' : 'current');
  const [activeTab, setActiveTab] = useState<'pending' | 'unassigned' | 'billed'>('pending');
  const [expandedHospitals, setExpandedHospitals] = useState<Record<string, boolean>>({});
  const [selectedMonth, setSelectedMonth] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const sourceJobs = useMemo(() => {
    if (scope === 'all' && hasYearly && yearlyJobs) return yearlyJobs;
    return jobs;
  }, [scope, hasYearly, yearlyJobs, jobs]);

  const allMonths = useMemo(() => {
    const months = new Set<string>();
    sourceJobs.forEach((job) => {
      months.add(getMonthString(job.callDate));
    });
    const arr = Array.from(months).filter((m) => m !== 'Unknown');
    arr.sort((a, b) => {
      const [mA, yA] = a.split('/').map(Number);
      const [mB, yB] = b.split('/').map(Number);
      if (yA !== yB) return yB - yA;
      return mB - mA;
    });
    return arr;
  }, [sourceJobs]);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sourceJobs.filter((job) => {
      if (selectedMonth !== 'All' && getMonthString(job.callDate) !== selectedMonth) {
        return false;
      }
      if (!q) return true;
      return (
        (job.hospitalName || '').toLowerCase().includes(q) ||
        (job.jobNumber || '').toLowerCase().includes(q) ||
        (job.invoiceNumber || '').toLowerCase().includes(q) ||
        (job.contractNumber || '').toLowerCase().includes(q) ||
        (job.billingOfficerName || '').toLowerCase().includes(q)
      );
    });
  }, [sourceJobs, selectedMonth, searchQuery]);

  const pendingJobs = useMemo(
    () => filteredJobs.filter((job) => job.billingStatus === 'ยังไม่ได้วางบิล'),
    [filteredJobs]
  );

  const billedJobs = useMemo(
    () => filteredJobs.filter((job) => job.billingStatus === 'วางบิลเรียบร้อยแล้ว'),
    [filteredJobs]
  );

  const unassignedJobs = useMemo(
    () =>
      filteredJobs.filter((job) => {
        const st = String(job.billingStatus || '').trim();
        const isUnset = !st || st === '-- Select --';
        return isUnset && isBillableEligible(job);
      }),
    [filteredJobs]
  );

  const activeJobs =
    activeTab === 'pending'
      ? pendingJobs
      : activeTab === 'unassigned'
      ? unassignedJobs
      : billedJobs;

  const summaryData = useMemo(() => {
    const data: Record<string, { totalAmount: number; invoiceCount: number; jobs: ServiceJob[] }> = {};

    activeJobs.forEach((job) => {
      const hospital = job.hospitalName || 'Unknown Hospital';
      if (!data[hospital]) {
        data[hospital] = { totalAmount: 0, invoiceCount: 0, jobs: [] };
      }
      data[hospital].jobs.push(job);
      data[hospital].totalAmount += job.revenue || 0;
      if (job.invoiceNumber && job.invoiceNumber.trim()) {
        data[hospital].invoiceCount += 1;
      }
    });

    return Object.entries(data).sort((a, b) => {
      if (b[1].totalAmount !== a[1].totalAmount) return b[1].totalAmount - a[1].totalAmount;
      return b[1].jobs.length - a[1].jobs.length;
    });
  }, [activeJobs]);

  const totalPendingAmount = useMemo(
    () => pendingJobs.reduce((sum, job) => sum + (job.revenue || 0), 0),
    [pendingJobs]
  );
  const totalUnassignedAmount = useMemo(
    () => unassignedJobs.reduce((sum, job) => sum + (job.revenue || 0), 0),
    [unassignedJobs]
  );
  const totalBilledAmount = useMemo(
    () => billedJobs.reduce((sum, job) => sum + (job.revenue || 0), 0),
    [billedJobs]
  );

  const totalAllCount = pendingJobs.length + unassignedJobs.length + billedJobs.length;
  const totalAllAmount = totalPendingAmount + totalUnassignedAmount + totalBilledAmount;
  const billedCountPct = totalAllCount > 0 ? Math.round((billedJobs.length / totalAllCount) * 100) : 0;
  const billedAmtPct = totalAllAmount > 0 ? Math.round((totalBilledAmount / totalAllAmount) * 100) : 0;

  const toggleHospital = (hospital: string) => {
    setExpandedHospitals((prev) => ({
      ...prev,
      [hospital]: !prev[hospital]
    }));
  };

  const handleExportExcel = () => {
    const data: any[] = [];
    const tabLabel =
      activeTab === 'pending'
        ? 'ยังไม่ได้วางบิล'
        : activeTab === 'unassigned'
        ? 'ยังไม่ระบุสถานะ (Billable)'
        : 'วางบิลเรียบร้อยแล้ว';

    summaryData.forEach(([hospital, hospitalData]) => {
      hospitalData.jobs.forEach((job) => {
        data.push({
          'Hospital Name': hospital,
          'Job Number': job.jobNumber || '',
          'Job Type': job.jobType || '',
          'Warranty': job.warrantyStatus || '',
          'Call Date': job.callDate || '',
          'Billing Status': job.billingStatus || tabLabel,
          'Invoice': job.invoiceNumber || '',
          'เลขที่สัญญา': job.contractNumber || '',
          'เจ้าหน้าที่วางบิล': job.billingOfficerName || '',
          'เบอร์โทรวางบิล': job.billingOfficerPhone || '',
          'Status Work': job.statusWork || '',
          'Amount (Revenue)': job.revenue || 0
        });
      });
    });

    const worksheet = XLSX.utils.json_to_sheet(data);
    worksheet['!cols'] = [
      { wch: 30 },
      { wch: 14 },
      { wch: 10 },
      { wch: 14 },
      { wch: 12 },
      { wch: 22 },
      { wch: 16 },
      { wch: 18 },
      { wch: 22 },
      { wch: 16 },
      { wch: 28 },
      { wch: 16 }
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Billing Summary');
    const timestamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `Billing_Summary_${activeTab}_${timestamp}.xlsx`);
  };

  const accentText =
    activeTab === 'pending'
      ? 'text-amber-600'
      : activeTab === 'unassigned'
      ? 'text-rose-600'
      : 'text-emerald-600';

  const accentBadge =
    activeTab === 'pending'
      ? 'bg-amber-50 text-amber-700 border-amber-200'
      : activeTab === 'unassigned'
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  return (
    <div className="space-y-4 font-sans" id="billing-summary-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-200 pb-2.5 gap-3 select-none">
        <div>
          <h2 className="text-xl font-bold text-slate-800 tracking-tight flex items-center gap-2">
            <DollarSign className="w-6 h-6 text-emerald-600" />
            Billing Summary
          </h2>
          <p className="text-xs text-slate-500 font-medium">
            ติดตามงานวางบิล (PM Contract &amp; CM Paid Repair) พร้อมตรวจจับงานที่ยังไม่ระบุสถานะ
          </p>
        </div>

        <button
          onClick={handleExportExcel}
          disabled={activeJobs.length === 0}
          className="px-3 min-h-[44px] md:min-h-0 py-2 md:py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded text-sm md:text-xs font-bold cursor-pointer shrink-0 transition-colors flex items-center gap-1.5 select-none"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Excel</span>
        </button>
      </div>

      {/* Filters Row */}
      <div className="bg-white rounded-lg border border-slate-200 p-3 flex flex-col md:flex-row md:items-center gap-2.5 shadow-sm">
        {hasYearly && (
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200 shrink-0">
            <button
              type="button"
              onClick={() => {
                setScope('all');
                setSelectedMonth('All');
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all ${
                scope === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              ทั้งปี ({yearlyJobs?.length || 0})
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('current');
                setSelectedMonth('All');
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all ${
                scope === 'current' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {activeMonthYear || 'เดือนปัจจุบัน'} ({jobs.length})
            </button>
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <CalendarDays className="w-4 h-4 text-slate-400" />
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="กรองตามเดือน"
            className="bg-slate-50 border border-slate-300 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="All">ทุกเดือน (All Months)</option>
            {allMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ค้นหา โรงพยาบาล, Job No., Invoice, เลขที่สัญญา, เจ้าหน้าที่วางบิล..."
            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-800 outline-none focus:bg-white focus:border-blue-500"
          />
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          className={`bg-white rounded-lg border ${
            activeTab === 'pending' ? 'border-amber-400 ring-1 ring-amber-400' : 'border-slate-200 hover:border-amber-300'
          } cursor-pointer shadow-sm p-4 flex items-center gap-3 transition-all`}
          onClick={() => setActiveTab('pending')}
        >
          <div className="w-11 h-11 bg-amber-50 rounded-full flex items-center justify-center border border-amber-100 shrink-0">
            <FileText className="w-5 h-5 text-amber-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider truncate">
              ยังไม่ได้วางบิล (Pending)
            </p>
            <p className="text-xl font-bold text-amber-600 font-mono mt-0.5">
              ฿{totalPendingAmount.toLocaleString()}
            </p>
            <span className="text-[11px] font-semibold text-slate-400">{pendingJobs.length} jobs</span>
          </div>
        </div>

        <div
          className={`bg-white rounded-lg border ${
            activeTab === 'unassigned' ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-200 hover:border-rose-300'
          } cursor-pointer shadow-sm p-4 flex items-center gap-3 transition-all`}
          onClick={() => setActiveTab('unassigned')}
        >
          <div className="w-11 h-11 bg-rose-50 rounded-full flex items-center justify-center border border-rose-100 shrink-0">
            <AlertTriangle className="w-5 h-5 text-rose-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider truncate">
              ยังไม่ระบุสถานะ (Billable)
            </p>
            <p className="text-xl font-bold text-rose-600 font-mono mt-0.5">
              ฿{totalUnassignedAmount.toLocaleString()}
            </p>
            <span className="text-[11px] font-semibold text-slate-400">{unassignedJobs.length} jobs</span>
          </div>
        </div>

        <div
          className={`bg-white rounded-lg border ${
            activeTab === 'billed' ? 'border-emerald-400 ring-1 ring-emerald-400' : 'border-slate-200 hover:border-emerald-300'
          } cursor-pointer shadow-sm p-4 flex items-center gap-3 transition-all`}
          onClick={() => setActiveTab('billed')}
        >
          <div className="w-11 h-11 bg-emerald-50 rounded-full flex items-center justify-center border border-emerald-100 shrink-0">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider truncate">
              วางบิลเรียบร้อยแล้ว (Billed)
            </p>
            <p className="text-xl font-bold text-emerald-600 font-mono mt-0.5">
              ฿{totalBilledAmount.toLocaleString()}
            </p>
            <span className="text-[11px] font-semibold text-slate-400">{billedJobs.length} jobs</span>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 flex flex-col justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-blue-50 rounded-full flex items-center justify-center border border-blue-100 shrink-0">
              <Building2 className="w-5 h-5 text-blue-600" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider truncate">
                รวมยอดที่ต้องวางบิลทั้งหมด
              </p>
              <p className="text-xl font-bold text-blue-600 font-mono mt-0.5">
                ฿{totalAllAmount.toLocaleString()}
              </p>
              <span className="text-[11px] font-semibold text-slate-400">
                {totalAllCount} jobs · วางบิลแล้ว {billedCountPct}%
              </span>
            </div>
          </div>
          <div className="mt-2.5 w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-emerald-500 h-1.5 rounded-full transition-all"
              style={{ width: `${Math.min(100, billedAmtPct)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Main Content Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        {activeJobs.length === 0 ? (
          <div className="p-10 text-center text-slate-500">
            <DollarSign className="w-10 h-10 mx-auto text-slate-300 mb-2" />
            <p className="font-semibold text-slate-600">ไม่พบรายการงานในหมวดนี้</p>
            <p className="text-xs mt-1">ลองเปลี่ยนตัวกรองเดือนหรือคำค้นหา</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left whitespace-nowrap">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono text-[10px] uppercase tracking-wider">
                  <th className="px-4 py-3 font-bold w-10"></th>
                  <th className="px-4 py-3 font-bold">Hospital Name</th>
                  <th className="px-4 py-3 font-bold text-center">Jobs</th>
                  <th className="px-4 py-3 font-bold text-center">มี Invoice</th>
                  <th className="px-4 py-3 font-bold text-right">Total Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summaryData.map(([hospital, data]) => {
                  const isExpanded = expandedHospitals[hospital];
                  return (
                    <React.Fragment key={hospital}>
                      <tr
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                        onClick={() => toggleHospital(hospital)}
                      >
                        <td className="px-4 py-3 text-slate-400">
                          {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-bold text-slate-700 text-sm">{hospital}</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className={`px-2 py-0.5 border rounded font-mono text-xs font-bold ${accentBadge}`}>
                            {data.jobs.length}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center font-mono text-xs text-slate-600">
                          {data.invoiceCount}/{data.jobs.length}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span className={`font-mono font-bold text-sm ${accentText}`}>
                            ฿{data.totalAmount.toLocaleString()}
                          </span>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/60">
                          <td colSpan={5} className="p-0 border-t border-slate-200">
                            <div className="px-4 sm:px-8 py-3 overflow-x-auto">
                              <table className="w-full border-collapse text-left bg-white rounded shadow-sm border border-slate-200 overflow-hidden text-xs">
                                <thead>
                                  <tr className="bg-slate-100 border-b border-slate-200 text-slate-500 font-mono text-[9px] uppercase tracking-wider">
                                    <th className="px-3 py-2 font-bold">Job No.</th>
                                    <th className="px-3 py-2 font-bold text-center">Type</th>
                                    <th className="px-3 py-2 font-bold text-center">Warranty</th>
                                    <th className="px-3 py-2 font-bold text-center">Call Date</th>
                                    <th className="px-3 py-2 font-bold">Invoice</th>
                                    <th className="px-3 py-2 font-bold">เลขที่สัญญา</th>
                                    <th className="px-3 py-2 font-bold">เจ้าหน้าที่วางบิล</th>
                                    <th className="px-3 py-2 font-bold text-right">Amount</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {data.jobs.map((job, idx) => (
                                    <tr key={`${job.jobNumber}-${idx}`} className="hover:bg-slate-50">
                                      <td className="px-3 py-2 font-mono font-semibold text-slate-700">
                                        {job.jobNumber}
                                      </td>
                                      <td className="px-3 py-2 text-center">
                                        <span
                                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-tight border ${
                                            job.jobType === 'PM'
                                              ? 'bg-blue-50 text-blue-600 border-blue-200'
                                              : job.jobType === 'CM'
                                              ? 'bg-amber-50 text-amber-600 border-amber-200'
                                              : 'bg-slate-100 text-slate-500 border-slate-200'
                                          }`}
                                        >
                                          {job.jobType}
                                        </span>
                                      </td>
                                      <td className="px-3 py-2 text-center text-[11px] font-semibold text-slate-600">
                                        {job.warrantyStatus}
                                      </td>
                                      <td className="px-3 py-2 text-center text-slate-500 font-mono">
                                        {job.callDate}
                                      </td>
                                      <td className="px-3 py-2 font-mono text-blue-700 font-semibold">
                                        {job.invoiceNumber || '-'}
                                      </td>
                                      <td className="px-3 py-2 font-mono text-slate-600">
                                        {job.contractNumber || '-'}
                                      </td>
                                      <td className="px-3 py-2 text-slate-600">
                                        {job.billingOfficerName ? (
                                          <div className="flex flex-col leading-tight">
                                            <span className="font-medium text-slate-800">{job.billingOfficerName}</span>
                                            {job.billingOfficerPhone && (
                                              <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 font-mono">
                                                <Phone className="w-2.5 h-2.5" />
                                                {job.billingOfficerPhone}
                                              </span>
                                            )}
                                          </div>
                                        ) : (
                                          '-'
                                        )}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono font-bold text-slate-800">
                                        ฿{(job.revenue || 0).toLocaleString()}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
