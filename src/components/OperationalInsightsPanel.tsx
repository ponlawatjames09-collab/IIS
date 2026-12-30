import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Clock,
  DollarSign,
  ShieldAlert,
  Download,
  Wrench,
  CheckCircle2,
  FileText,
  Package,
  Search,
  ArrowRight,
  Database
} from 'lucide-react';
import { ServiceJob } from '../types';

interface OperationalInsightsPanelProps {
  jobs: ServiceJob[];
  periodLabel: string;
  onNavigateToTab?: (tab: string) => void;
  canOpenBilling?: boolean;
}

const VALID_JOB_STATUSES = new Set(['Done', 'Inprogress', 'Pending', 'Cancelled', 'Sale Support']);
const VALID_JOB_TYPES = new Set(['PM', 'CM', 'IB', 'FCO', 'Ortho']);
const VALID_WARRANTIES = new Set(['Guarantee', 'Contract', 'SaleSupport', 'Paid Repair', 'Non Contract', 'N/A', 'Demo', 'อยู่ระหว่างต่อสัญญา']);

const parseDateSafe = (raw?: string): Date | null => {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s.slice(0, 10));
    return isNaN(d.getTime()) ? null : d;
  }
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]) - 1;
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    if (year > 2400) year -= 543;
    const d = new Date(year, month, day);
    return isNaN(d.getTime()) ? null : d;
  }
  const fallback = new Date(s);
  return isNaN(fallback.getTime()) ? null : fallback;
};

const getMonthKey = (callDate?: string): string => {
  const d = parseDateSafe(callDate);
  if (!d) return 'unknown';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function OperationalInsightsPanel({
  jobs,
  periodLabel,
  onNavigateToTab,
  canOpenBilling = true
}: OperationalInsightsPanelProps) {
  const [activeSubTab, setActiveSubTab] = useState<'repeat-cm' | 'backlog' | 'quality'>('repeat-cm');
  const [searchQuery, setSearchQuery] = useState('');

  const insights = useMemo(() => {
    const now = new Date();
    const cmBySN = new Map<
      string,
      {
        sn: string;
        hospital: string;
        model: string;
        warranty: string;
        count: number;
        lastDate: string;
        lastTime: number;
        totalRev: number;
        problems: string[];
      }
    >();

    // Billing Leakage
    let billableTotal = 0;
    let billableBilled = 0;
    let billablePending = 0;
    let billableUnset = 0;
    let billableUnbilledRev = 0;
    let billableTotalRev = 0;
    let withInvoice = 0;
    let withContract = 0;
    let withBillingOfficer = 0;

    // Backlog Aging
    const agingBuckets = { d0_7: 0, d8_14: 0, d15_30: 0, d31p: 0 };
    const openBacklogJobs: Array<{
      job: ServiceJob;
      ageDays: number;
    }> = [];

    // Status Work (Column AZ)
    let swFinished = 0;
    let swQuotation = 0;
    let swWaitingPart = 0;
    let swUnset = 0;

    // Data Quality Audit
    const seenByMonthJob = new Map<string, number>();
    let missingSN = 0;
    let blankEngineer = 0;
    let missingTime = 0;
    let missingProcess = 0;
    let invalidStatus = 0;
    let invalidJobType = 0;
    let invalidWarranty = 0;
    let totalRevenue = 0;
    let totalCost = 0;
    let cleanCoreRows = 0;

    const cleanupRows: Array<{
      jobNumber: string;
      callDate: string;
      hospital: string;
      engineer: string;
      issues: string[];
    }> = [];

    for (const job of jobs) {
      const jt = String(job.jobType || '').trim();
      const jtUpper = jt.toUpperCase();
      const isPM = jtUpper.startsWith('PM');
      const isCM = jtUpper === 'CM';
      const st = String(job.jobStatus || '').trim();
      const ws = String(job.warrantyStatus || '').trim();
      const sn = String(job.serialNumber || '').trim();
      const eng = String(job.engineerName || '').trim();
      const rev = Number(job.revenue) || 0;
      const cost = Number(job.cost) || 0;

      totalRevenue += rev;
      totalCost += cost;

      // Track month+jobNumber duplicates
      const jnKey = `${getMonthKey(job.callDate)}::${String(job.jobNumber || '').trim().replace(/^0+(?=\d)/, '')}`;
      if (job.jobNumber && job.jobNumber.trim()) {
        seenByMonthJob.set(jnKey, (seenByMonthJob.get(jnKey) || 0) + 1);
      }

      // Repeat CM by unique Serial Number
      if (isCM && sn) {
        const d = parseDateSafe(job.callDate);
        const ts = d ? d.getTime() : 0;
        const existing = cmBySN.get(sn);
        if (!existing) {
          cmBySN.set(sn, {
            sn,
            hospital: job.hospitalName || '-',
            model: job.equipmentName || '-',
            warranty: ws || '-',
            count: 1,
            lastDate: job.callDate || '-',
            lastTime: ts,
            totalRev: rev,
            problems: job.problemDescription ? [job.problemDescription.trim()] : []
          });
        } else {
          existing.count += 1;
          existing.totalRev += rev;
          if (ts >= existing.lastTime) {
            existing.lastTime = ts;
            existing.lastDate = job.callDate || existing.lastDate;
            existing.warranty = ws || existing.warranty;
            existing.hospital = job.hospitalName || existing.hospital;
          }
          if (job.problemDescription && existing.problems.length < 3) {
            const p = job.problemDescription.trim();
            if (p && !existing.problems.includes(p)) existing.problems.push(p);
          }
        }
      }

      // Billing Eligibility
      const isEligible = (isPM && ws.toLowerCase() === 'contract') || (isCM && ws.toLowerCase() === 'paid repair');
      if (isEligible) {
        billableTotal += 1;
        billableTotalRev += rev;
        const bs = String(job.billingStatus || '').trim();
        if (bs === 'วางบิลเรียบร้อยแล้ว') {
          billableBilled += 1;
        } else if (bs === 'ยังไม่ได้วางบิล') {
          billablePending += 1;
          billableUnbilledRev += rev;
        } else {
          billableUnset += 1;
          billableUnbilledRev += rev;
        }
        if (job.invoiceNumber && job.invoiceNumber.trim()) withInvoice += 1;
        if (job.contractNumber && job.contractNumber.trim()) withContract += 1;
        if (job.billingOfficerName && job.billingOfficerName.trim()) withBillingOfficer += 1;
      }

      // Open Backlog Aging
      if (st === 'Pending' || st === 'Inprogress') {
        const d = parseDateSafe(job.callDate);
        const ageDays = d ? Math.max(0, Math.floor((now.getTime() - d.getTime()) / 86_400_000)) : 0;
        if (ageDays <= 7) agingBuckets.d0_7 += 1;
        else if (ageDays <= 14) agingBuckets.d8_14 += 1;
        else if (ageDays <= 30) agingBuckets.d15_30 += 1;
        else agingBuckets.d31p += 1;
        openBacklogJobs.push({ job, ageDays });
      }

      // Status Work (Column AZ)
      if (job.statusWork === 'ดำเนินการแล้วเสร็จ / Finished') swFinished += 1;
      else if (job.statusWork === 'รอเสนอราคา / Quotation') swQuotation += 1;
      else if (job.statusWork === 'รออะไหล่ / Waiting For Spae Part') swWaitingPart += 1;
      else swUnset += 1;

      // Data Quality Checks
      const rowIssues: string[] = [];
      if (!sn) {
        missingSN += 1;
        rowIssues.push('ไม่มี Serial Number');
      }
      if (!eng || eng === '-- Select --') {
        blankEngineer += 1;
        rowIssues.push('ไม่มีชื่อช่าง');
      }
      if (!st || !VALID_JOB_STATUSES.has(st)) {
        invalidStatus += 1;
        rowIssues.push(`Status ผิด/ว่าง (${st || 'ว่าง'})`);
      }
      if (!jt || !VALID_JOB_TYPES.has(isPM ? 'PM' : jt)) {
        invalidJobType += 1;
        rowIssues.push(`Job Type ผิด/ว่าง (${jt || 'ว่าง'})`);
      }
      if (!ws || !VALID_WARRANTIES.has(ws)) {
        invalidWarranty += 1;
        rowIssues.push(`Warranty ผิด/ว่าง (${ws || 'ว่าง'})`);
      }
      const hasTime = Boolean(job.travelTimeStart || job.travelTimeStop || job.processTimeStart || job.processTimeStop);
      if (!hasTime) missingTime += 1;
      if (!job.processDescription || !job.processDescription.trim()) missingProcess += 1;

      if (rowIssues.length === 0) cleanCoreRows += 1;
      else {
        cleanupRows.push({
          jobNumber: job.jobNumber || '-',
          callDate: job.callDate || '-',
          hospital: job.hospitalName || '-',
          engineer: eng || '-',
          issues: rowIssues
        });
      }
    }

    let duplicateJobCount = 0;
    for (const cnt of seenByMonthJob.values()) {
      if (cnt > 1) duplicateJobCount += cnt - 1;
    }

    const repeatCMList = Array.from(cmBySN.values())
      .filter((x) => x.count >= 2)
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return b.totalRev - a.totalRev;
      });

    openBacklogJobs.sort((a, b) => b.ageDays - a.ageDays);

    const qualityScore = jobs.length > 0 ? Math.round((cleanCoreRows / jobs.length) * 100) : 100;
    const billedPct = billableTotal > 0 ? Math.round((billableBilled / billableTotal) * 100) : 0;

    return {
      totalJobs: jobs.length,
      repeatCMList,
      maxRepeatCM: repeatCMList[0]?.count || 0,
      billableTotal,
      billableBilled,
      billablePending,
      billableUnset,
      billableUnbilledRev,
      billableTotalRev,
      billedPct,
      withInvoice,
      withContract,
      withBillingOfficer,
      agingBuckets,
      openBacklogJobs,
      swFinished,
      swQuotation,
      swWaitingPart,
      swUnset,
      duplicateJobCount,
      missingSN,
      blankEngineer,
      missingTime,
      missingProcess,
      invalidStatus,
      invalidJobType,
      invalidWarranty,
      totalRevenue,
      totalCost,
      qualityScore,
      cleanupRows
    };
  }, [jobs]);

  const filteredRepeatCM = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return insights.repeatCMList;
    return insights.repeatCMList.filter(
      (item) =>
        item.sn.toLowerCase().includes(q) ||
        item.hospital.toLowerCase().includes(q) ||
        item.model.toLowerCase().includes(q) ||
        item.warranty.toLowerCase().includes(q)
    );
  }, [insights.repeatCMList, searchQuery]);

  const handleExportRepeatCM = () => {
    const rows = insights.repeatCMList.map((item) => ({
      'Serial Number': item.sn,
      'Hospital': item.hospital,
      'Model': item.model,
      'Warranty Status': item.warranty,
      'CM Calls': item.count,
      'Last CM Date': item.lastDate,
      'CM Revenue (THB)': item.totalRev,
      'Recent Problems': item.problems.join(' | ')
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 20 }, { wch: 30 }, { wch: 18 }, { wch: 14 }, { wch: 10 }, { wch: 13 }, { wch: 16 }, { wch: 45 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Repeat CM Watchlist');
    XLSX.writeFile(wb, `IIS_Repeat_CM_Watchlist_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleExportCleanup = () => {
    const rows = insights.cleanupRows.map((r) => ({
      'Job Number': r.jobNumber,
      'Call Date': r.callDate,
      'Hospital': r.hospital,
      'Engineer': r.engineer,
      'Data Issues': r.issues.join(', ')
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 14 }, { wch: 12 }, { wch: 30 }, { wch: 22 }, { wch: 48 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data Cleanup');
    XLSX.writeFile(wb, `IIS_Data_Quality_Cleanup_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (jobs.length === 0) return null;

  return (
    <section
      className="bg-white rounded-lg border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4"
      id="dashboard-operational-insights"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-600" />
            <span>วิเคราะห์ความเสี่ยง รายได้ค้างวางบิล และคุณภาพข้อมูล</span>
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            สรุปเชิงลึกจากข้อมูลจริงช่วง {periodLabel} ({insights.totalJobs.toLocaleString()} ใบงาน)
          </p>
        </div>

        {canOpenBilling && onNavigateToTab && (
          <button
            type="button"
            onClick={() => onNavigateToTab('billing')}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-lg cursor-pointer transition-colors shrink-0 self-start sm:self-auto"
          >
            <DollarSign className="w-3.5 h-3.5" />
            <span>จัดการงานค้างวางบิล</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* 4 High-Signal KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
          <div className="flex items-center justify-between text-[10px] font-bold text-amber-800 uppercase">
            <span>ยอดรอวางบิล (Billable)</span>
            <DollarSign className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono text-amber-700 mt-1">
            ฿{insights.billableUnbilledRev.toLocaleString()}
          </p>
          <p className="text-[10px] text-amber-900/75 mt-0.5">
            ค้าง {insights.billablePending + insights.billableUnset}/{insights.billableTotal} งาน · วางบิลแล้ว {insights.billedPct}%
          </p>
        </div>

        <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3">
          <div className="flex items-center justify-between text-[10px] font-bold text-rose-800 uppercase">
            <span>เครื่องเสียซ้ำ (CM ≥ 2)</span>
            <Wrench className="w-3.5 h-3.5 text-rose-600" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono text-rose-700 mt-1">
            {insights.repeatCMList.length} <span className="text-xs font-sans font-semibold">เครื่อง</span>
          </p>
          <p className="text-[10px] text-rose-900/75 mt-0.5">
            สูงสุด {insights.maxRepeatCM} ครั้ง/เครื่อง (อ้างอิง S/N)
          </p>
        </div>

        <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-3">
          <div className="flex items-center justify-between text-[10px] font-bold text-orange-800 uppercase">
            <span>งานค้างเกิน 30 วัน</span>
            <Clock className="w-3.5 h-3.5 text-orange-600" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono text-orange-700 mt-1">
            {insights.agingBuckets.d31p} <span className="text-xs font-sans font-semibold">งาน</span>
          </p>
          <p className="text-[10px] text-orange-900/75 mt-0.5">
            จากงานค้างทั้งหมด {insights.openBacklogJobs.length} งาน
          </p>
        </div>

        <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
          <div className="flex items-center justify-between text-[10px] font-bold text-blue-800 uppercase">
            <span>คะแนนความสมบูรณ์ข้อมูล</span>
            <Database className="w-3.5 h-3.5 text-blue-600" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono text-blue-700 mt-1">
            {insights.qualityScore}%
          </p>
          <p className="text-[10px] text-blue-900/75 mt-0.5">
            ต้องตรวจสอบ {insights.cleanupRows.length} งาน · เลขซ้ำ {insights.duplicateJobCount}
          </p>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
          <button
            type="button"
            onClick={() => setActiveSubTab('repeat-cm')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all ${
              activeSubTab === 'repeat-cm' ? 'bg-white text-rose-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            เครื่องเสียซ้ำ ({insights.repeatCMList.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('backlog')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all ${
              activeSubTab === 'backlog' ? 'bg-white text-orange-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            งานค้าง &amp; Status Work ({insights.openBacklogJobs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('quality')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all ${
              activeSubTab === 'quality' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            คุณภาพข้อมูล ({insights.cleanupRows.length})
          </button>
        </div>

        {activeSubTab === 'repeat-cm' && (
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหา S/N, รพ., รุ่น..."
                className="pl-7 pr-2.5 py-1.5 rounded-md border border-slate-300 bg-slate-50 text-xs outline-none focus:bg-white focus:border-rose-400 w-44 sm:w-56"
              />
            </div>
            <button
              type="button"
              onClick={handleExportRepeatCM}
              disabled={insights.repeatCMList.length === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Excel</span>
            </button>
          </div>
        )}

        {activeSubTab === 'quality' && (
          <button
            type="button"
            onClick={handleExportCleanup}
            disabled={insights.cleanupRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export รายการแก้ไข ({insights.cleanupRows.length})</span>
          </button>
        )}
      </div>

      {/* Tab 1: Repeat CM Watchlist */}
      {activeSubTab === 'repeat-cm' && (
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          {filteredRepeatCM.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              ไม่พบเครื่องที่มีประวัติซ่อมซ้ำ (CM ≥ 2) ตามเงื่อนไขที่ค้นหา
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-mono">
                  <tr>
                    <th className="py-2 px-3">Serial Number</th>
                    <th className="py-2 px-3">โรงพยาบาล</th>
                    <th className="py-2 px-3">รุ่น</th>
                    <th className="py-2 px-3 text-center">สถานะ</th>
                    <th className="py-2 px-3 text-center">ซ่อม (ครั้ง)</th>
                    <th className="py-2 px-3 text-center">ล่าสุด</th>
                    <th className="py-2 px-3 text-right">รายได้ CM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRepeatCM.slice(0, 30).map((item) => (
                    <tr key={item.sn} className="hover:bg-rose-50/40">
                      <td className="py-2 px-3 font-mono font-bold text-slate-800 whitespace-nowrap">{item.sn}</td>
                      <td className="py-2 px-3 text-slate-700 font-medium max-w-[240px] truncate" title={item.hospital}>
                        {item.hospital}
                      </td>
                      <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{item.model}</td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                          {item.warranty}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] ${
                            item.count >= 8
                              ? 'bg-rose-600 text-white'
                              : item.count >= 4
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {item.count}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-slate-500 whitespace-nowrap">{item.lastDate}</td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-slate-800 whitespace-nowrap">
                        ฿{item.totalRev.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Backlog Aging & Status Work (Col AZ) */}
      {activeSubTab === 'backlog' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Aging Buckets */}
            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
              <p className="text-[11px] font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-orange-600" />
                <span>อายุงานค้าง (Pending / Inprogress)</span>
              </p>
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="bg-white rounded border border-slate-200 p-2">
                  <div className="text-[10px] text-slate-500 font-semibold">0–7 วัน</div>
                  <div className="text-base font-bold font-mono text-emerald-600">{insights.agingBuckets.d0_7}</div>
                </div>
                <div className="bg-white rounded border border-slate-200 p-2">
                  <div className="text-[10px] text-slate-500 font-semibold">8–14 วัน</div>
                  <div className="text-base font-bold font-mono text-amber-600">{insights.agingBuckets.d8_14}</div>
                </div>
                <div className="bg-white rounded border border-slate-200 p-2">
                  <div className="text-[10px] text-slate-500 font-semibold">15–30 วัน</div>
                  <div className="text-base font-bold font-mono text-orange-600">{insights.agingBuckets.d15_30}</div>
                </div>
                <div className="bg-rose-50 rounded border border-rose-200 p-2">
                  <div className="text-[10px] text-rose-700 font-bold">&gt; 30 วัน</div>
                  <div className="text-base font-bold font-mono text-rose-700">{insights.agingBuckets.d31p}</div>
                </div>
              </div>
            </div>

            {/* Status Work (Col AZ) Breakdown */}
            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
              <p className="text-[11px] font-bold text-slate-700 mb-2">สรุป Status Work (คอลัมน์ AZ)</p>
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="bg-emerald-50 rounded border border-emerald-200 p-2">
                  <div className="text-[10px] text-emerald-800 font-semibold flex items-center justify-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Finished
                  </div>
                  <div className="text-base font-bold font-mono text-emerald-700">{insights.swFinished}</div>
                </div>
                <div className="bg-amber-50 rounded border border-amber-200 p-2">
                  <div className="text-[10px] text-amber-800 font-semibold flex items-center justify-center gap-1">
                    <FileText className="w-3 h-3" /> Quotation
                  </div>
                  <div className="text-base font-bold font-mono text-amber-700">{insights.swQuotation}</div>
                </div>
                <div className="bg-rose-50 rounded border border-rose-200 p-2">
                  <div className="text-[10px] text-rose-800 font-semibold flex items-center justify-center gap-1">
                    <Package className="w-3 h-3" /> Wait Part
                  </div>
                  <div className="text-base font-bold font-mono text-rose-700">{insights.swWaitingPart}</div>
                </div>
                <div className="bg-white rounded border border-slate-200 p-2">
                  <div className="text-[10px] text-slate-500 font-semibold">ยังไม่ระบุ</div>
                  <div className="text-base font-bold font-mono text-slate-600">{insights.swUnset}</div>
                </div>
              </div>
            </div>
          </div>

          {insights.openBacklogJobs.length > 0 && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="overflow-x-auto max-h-[240px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-mono">
                    <tr>
                      <th className="py-2 px-3">Job No.</th>
                      <th className="py-2 px-3">Call Date</th>
                      <th className="py-2 px-3 text-center">อายุ (วัน)</th>
                      <th className="py-2 px-3">โรงพยาบาล</th>
                      <th className="py-2 px-3">ช่างหลัก</th>
                      <th className="py-2 px-3">สถานะ</th>
                      <th className="py-2 px-3">Status Work</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {insights.openBacklogJobs.slice(0, 25).map(({ job, ageDays }, idx) => (
                      <tr key={`${job.jobNumber}-${idx}`} className="hover:bg-orange-50/40">
                        <td className="py-2 px-3 font-mono font-bold text-slate-800 whitespace-nowrap">{job.jobNumber}</td>
                        <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{job.callDate}</td>
                        <td className="py-2 px-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] ${
                              ageDays > 30 ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {ageDays}d
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-700 max-w-[220px] truncate" title={job.hospitalName}>
                          {job.hospitalName}
                        </td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{job.engineerName || '-'}</td>
                        <td className="py-2 px-3 whitespace-nowrap text-[11px] font-semibold text-orange-700">
                          {job.jobStatus}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap text-[11px] text-slate-600">
                          {job.statusWork || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Data Quality Health Check */}
      {activeSubTab === 'quality' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
            <div className="border border-slate-200 rounded-lg p-2.5 bg-slate-50">
              <div className="text-[10px] font-bold text-slate-500">เลขใบงานซ้ำ</div>
              <div className={`text-lg font-bold font-mono mt-0.5 ${insights.duplicateJobCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                {insights.duplicateJobCount}
              </div>
            </div>
            <div className="border border-slate-200 rounded-lg p-2.5 bg-slate-50">
              <div className="text-[10px] font-bold text-slate-500">ไม่มี S/N</div>
              <div className={`text-lg font-bold font-mono mt-0.5 ${insights.missingSN > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                {insights.missingSN}
              </div>
            </div>
            <div className="border border-slate-200 rounded-lg p-2.5 bg-slate-50">
              <div className="text-[10px] font-bold text-slate-500">ไม่มีชื่อช่าง</div>
              <div className={`text-lg font-bold font-mono mt-0.5 ${insights.blankEngineer > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                {insights.blankEngineer}
              </div>
            </div>
            <div className="border border-slate-200 rounded-lg p-2.5 bg-slate-50">
              <div className="text-[10px] font-bold text-slate-500">Status/Type ผิด</div>
              <div className={`text-lg font-bold font-mono mt-0.5 ${insights.invalidStatus + insights.invalidJobType > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                {insights.invalidStatus + insights.invalidJobType}
              </div>
            </div>
            <div className="border border-slate-200 rounded-lg p-2.5 bg-slate-50">
              <div className="text-[10px] font-bold text-slate-500">ไม่ลงเวลาเดินทาง/ซ่อม</div>
              <div className="text-lg font-bold font-mono mt-0.5 text-slate-700">
                {insights.missingTime}
              </div>
            </div>
            <div className="border border-slate-200 rounded-lg p-2.5 bg-slate-50">
              <div className="text-[10px] font-bold text-slate-500">ต้นทุน (Cost = 0)</div>
              <div className={`text-lg font-bold font-mono mt-0.5 ${insights.totalRevenue > 0 && insights.totalCost === 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                {insights.totalCost === 0 && insights.totalRevenue > 0 ? 'ยังไม่บันทึก' : `฿${insights.totalCost.toLocaleString()}`}
              </div>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-blue-50/60 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              ระบบปรับค่าข้อมูลที่พิมพ์คลาดเคลื่อน (เช่น Donne → Done, Guatantee → Guarantee, Sale support → SaleSupport) ให้อัตโนมัติตอนแสดงรายงานแล้ว และเพิ่มการตรวจสอบความครบถ้วนก่อนบันทึกในหน้า New Job Entry แล้ว — สามารถกด <strong>Export รายการแก้ไข</strong> เพื่อตามเก็บข้อมูลเก่าย้อนหลังใน Google Sheets ได้ทันที
              <div className="mt-1 text-[11px] text-blue-800/90">
                ความครอบคลุมข้อมูลวางบิล (จาก {insights.billableTotal} งาน): มีเลขที่ Invoice <strong>{insights.withInvoice}</strong> งาน · มีเลขที่สัญญา <strong>{insights.withContract}</strong> งาน · มีชื่อเจ้าหน้าที่วางบิล <strong>{insights.withBillingOfficer}</strong> งาน
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
