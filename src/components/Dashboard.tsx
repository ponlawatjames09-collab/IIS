import * as XLSX from "xlsx";
import React, { useMemo, useState, useEffect } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, ComposedChart } from 'recharts';
import { ServiceJob, SystemSettings, CMStatusRecord, PMScheduleItem, PMFleetSummary, PMFleetLifecycleStatus, PMFleetMachineDetail } from '../types';
import { fetchCMStatusRecords, fetchPMFleetAndScheduleRecords, fetchCMOnCallRecords, fetchQuotations, QuotationRecord, normalizeQuotationStatus, extractQuotationMonthYear, MONTHS_2026, MONTHS_2027 } from '../sheetsService';
import OperationalInsightsPanel from './OperationalInsightsPanel';
import { TrendingUp, Users, DollarSign, CheckCircle2, ShieldCheck, AlertTriangle, Briefcase, Clock, Activity, AlertCircle, Wrench, Package, Building2, CalendarDays, Download, Layers, ArrowRight, FileText, XCircle, Search, ChevronDown, ChevronUp } from 'lucide-react';

interface DashboardProps {
  jobs: ServiceJob[];
  yearlyJobs?: ServiceJob[];
  settings: SystemSettings;
  activeMonthYear: string;
  accessToken?: string | null;
  onMonthChange?: (month: string) => void;
  onNavigateToTab?: (tab: 'pm-schedule' | 'pm-service' | string) => void;
  canOpenBilling?: boolean;
}

export default function Dashboard({ jobs: rawJobs, yearlyJobs: rawYearlyJobs, settings, activeMonthYear, accessToken, onMonthChange, onNavigateToTab, canOpenBilling = true }: DashboardProps) {
  const [cmRecords, setCmRecords] = useState<CMStatusRecord[]>([]);
  const [cmOnCallRecords, setCmOnCallRecords] = useState<CMStatusRecord[]>([]);
  const [pmRecords, setPmRecords] = useState<PMScheduleItem[]>([]);
  const [pmFleetSummary, setPmFleetSummary] = useState<PMFleetSummary | null>(null);
  const [quotations, setQuotations] = useState<QuotationRecord[]>([]);
  const [isLoadingExternal, setIsLoadingExternal] = useState(false);
  const [fleetInsightView, setFleetInsightView] = useState<'region' | 'model'>('region');
  const [fleetDrilldownOpen, setFleetDrilldownOpen] = useState(false);
  const [fleetListFilter, setFleetListFilter] = useState<'warrantyEnded' | 'converted' | 'notRenewed' | 'expiringSoon' | 'uncontractedCM' | 'all'>('notRenewed');
  const [fleetCategoryFilter, setFleetCategoryFilter] = useState<'All' | 'C-Arm' | 'Ultrasound'>('All');
  const [fleetSearchQuery, setFleetSearchQuery] = useState('');
  const [fleetShowAllRows, setFleetShowAllRows] = useState(false);

  useEffect(() => {
    async function loadExternal() {
      if (!accessToken) return;
      setIsLoadingExternal(true);
      try {
        if (settings.spreadsheetId || settings.pmSpreadsheetId) {
          const targetCM = settings.pmSpreadsheetId || settings.spreadsheetId;
          if (targetCM) {
            const cm = await fetchCMStatusRecords(targetCM, accessToken).catch(() => []);
            setCmRecords(cm);
          }
          
          const targetCMOnCall = settings.cmOnCallSpreadsheetId || '19c9vJhO4qMdCP1O7rwWP_aUZyTqQrTwnzWWxtH7zDdE';
          if (targetCMOnCall) {
            const cmOnCall = await fetchCMOnCallRecords(targetCMOnCall, accessToken).catch(() => []);
            setCmOnCallRecords(cmOnCall);
          }
          const targetPM = settings.pmSpreadsheetId || settings.spreadsheetId;
          if (targetPM) {
            const result = await fetchPMFleetAndScheduleRecords(targetPM, accessToken).catch(() => null);
            if (result) {
              setPmRecords(result.scheduleRecords);
              setPmFleetSummary(result.fleetSummary);
            }
          }
          if (settings.spreadsheetId) {
            const qList = await fetchQuotations(settings.spreadsheetId, accessToken).catch(() => []);
            setQuotations(qList);
          }
        }
      } catch (err) {
        // console.error(err);
      } finally {
        setIsLoadingExternal(false);
      }
    }
    loadExternal();
  }, [settings.spreadsheetId, settings.pmSpreadsheetId, accessToken]);

  const jobs = useMemo(() => {
    return rawJobs.map(job => {
      let type = job.jobType || '';
      if (typeof type === 'string' && type.toUpperCase().includes('PM')) type = 'PM' as any;
      return { ...job, jobType: type };
    });
  }, [rawJobs]);

  const isYearlyPeriod = activeMonthYear.startsWith('YEARLY');
  const selectedPeriodYear = isYearlyPeriod
    ? (activeMonthYear.replace('YEARLY', '') || '2026')
    : (activeMonthYear.slice(3) || '2026');
  const displayMonthYear = isYearlyPeriod ? `Year ${selectedPeriodYear}` : activeMonthYear;

  // KEY METRICS SUMMARY (This Month / Active Period)
  const summaryMetrics = useMemo(() => {
    const now = new Date();
    const currentMonthIndex = now.getMonth();
    const currentYear = now.getFullYear();
    const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

    let monthJobs: ServiceJob[] = [];
    let periodLabel = '';

    if (!isYearlyPeriod) {
      monthJobs = jobs;
      periodLabel = activeMonthYear;
    } else {
      const yearFilteredAll = (rawYearlyJobs && rawYearlyJobs.length > 0)
        ? rawYearlyJobs.filter(j => {
            const d = String(j.callDate || j.serviceDate || '');
            return d.includes(selectedPeriodYear) || d.includes(`/${selectedPeriodYear.slice(2)}`);
          })
        : jobs;
      const allJobs = jobs.length > 0 ? jobs : yearFilteredAll;
      if (String(currentYear) === selectedPeriodYear) {
        const monthPrefix = `${currentYear}-${String(currentMonthIndex + 1).padStart(2, '0')}`;
        monthJobs = allJobs.filter(j => {
          const d = j.serviceDate || j.callDate || '';
          return d.startsWith(monthPrefix) || d.includes(`/${String(currentMonthIndex + 1).padStart(2, '0')}/${currentYear}`) || d.includes(`-${String(currentMonthIndex + 1).padStart(2, '0')}-${currentYear}`);
        });
      }
      if (monthJobs.length === 0) {
        monthJobs = allJobs;
        periodLabel = `Year ${selectedPeriodYear}`;
      } else {
        periodLabel = `${monthNames[currentMonthIndex]} ${currentYear}`;
      }
    }

    // 1. Total Jobs this Month
    const totalJobs = monthJobs.length;
    const doneJobs = monthJobs.filter(j => (j.jobStatus || '').toLowerCase() === 'done').length;
    const inProgressJobs = monthJobs.filter(j => (j.jobStatus || '').toLowerCase() === 'inprogress').length;
    const pendingJobs = monthJobs.filter(j => (j.jobStatus || '').toLowerCase() === 'pending').length;
    const overallCompletionRate = totalJobs > 0 ? Math.round((doneJobs / totalJobs) * 100) : 0;

    // 2. PM Completion Rate
    const pmJobs = monthJobs.filter(j => {
      const type = (j.jobType || '').toUpperCase();
      return type.includes('PM');
    });
    const totalPM = pmJobs.length;
    const donePM = pmJobs.filter(j => (j.jobStatus || '').toLowerCase() === 'done').length;
    const pmCompletionRate = totalPM > 0 ? Math.round((donePM / totalPM) * 100) : 0;

    const cmJobs = monthJobs.filter(j => {
      const type = (j.jobType || '').toUpperCase();
      return type.includes('CM');
    });
    const totalCM = cmJobs.length;
    const doneCM = cmJobs.filter(j => (j.jobStatus || '').toLowerCase() === 'done').length;

    // 3. Average Response Time (Call Date to Service Date)
    const parseDate = (dStr?: string): Date | null => {
      if (!dStr) return null;
      const s = String(dStr).trim();
      if (!s) return null;
      if (/^\d{4}-\d{1,2}-\d{1,2}/.test(s)) {
        const p = s.split(/[-T\s]/);
        return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
      }
      const parts = s.split(/[-/]/);
      if (parts.length === 3) {
        if (parts[2].length === 4) {
          const p0 = parseInt(parts[0], 10);
          const p1 = parseInt(parts[1], 10);
          const p2 = parseInt(parts[2], 10);
          if (p0 > 12) {
            return new Date(p2, p1 - 1, p0);
          } else {
            return new Date(p2, p0 - 1, p1);
          }
        }
      }
      const d = new Date(s);
      return isNaN(d.getTime()) ? null : d;
    };

    let totalResponseDays = 0;
    let responseCount = 0;
    let sameDayCount = 0;

    monthJobs.forEach(j => {
      const call = parseDate(j.callDate);
      const service = parseDate(j.serviceDate);
      if (call && service && service >= call) {
        const diffMs = service.getTime() - call.getTime();
        const diffDays = diffMs / (1000 * 60 * 60 * 24);
        totalResponseDays += diffDays;
        responseCount += 1;
        if (diffDays === 0) {
          sameDayCount += 1;
        }
      }
    });

    const avgResponseDays = responseCount > 0 
      ? Number((totalResponseDays / responseCount).toFixed(1)) 
      : 0;
    const sameDayRate = responseCount > 0 
      ? Math.round((sameDayCount / responseCount) * 100) 
      : 0;

    // Travel & Process Duration
    let totalServiceDurationMins = 0;
    let durationCount = 0;
    monthJobs.forEach(j => {
      if (j.processTimeStart && j.processTimeStop) {
        const [h1, m1] = j.processTimeStart.split(':').map(Number);
        const [h2, m2] = j.processTimeStop.split(':').map(Number);
        if (!isNaN(h1) && !isNaN(m1) && !isNaN(h2) && !isNaN(m2)) {
          let mins = (h2 * 60 + m2) - (h1 * 60 + m1);
          if (mins < 0) mins += 24 * 60;
          if (mins > 0 && mins < 1440) {
            totalServiceDurationMins += mins;
            durationCount += 1;
          }
        }
      }
    });
    const avgDurationHours = durationCount > 0 
      ? Number((totalServiceDurationMins / durationCount / 60).toFixed(1)) 
      : 0;

    return {
      periodLabel,
      totalJobs,
      doneJobs,
      inProgressJobs,
      pendingJobs,
      overallCompletionRate,
      totalPM,
      donePM,
      pmCompletionRate,
      totalCM,
      doneCM,
      avgResponseDays,
      responseCount,
      sameDayRate,
      avgDurationHours,
      durationCount
    };
  }, [jobs, rawYearlyJobs, activeMonthYear]);

  // 1. FINANCIAL & BUSINESS GROWTH
  const financialMetrics = useMemo(() => {
    const totalRevenue = jobs.reduce((sum, j) => sum + (j.revenue || 0), 0);
    const totalCost = jobs.reduce((sum, j) => sum + (j.cost || 0), 0);
    const totalProfit = totalRevenue - totalCost;
    const profitMargin = totalRevenue > 0 ? Math.round((totalProfit / totalRevenue) * 100) : 0;

    const revByJobType = jobs.reduce((acc, job) => {
      const type = job.jobType || 'Other';
      acc[type] = (acc[type] || 0) + (job.revenue || 0);
      return acc;
    }, {} as Record<string, number>);

    return { totalRevenue, totalCost, totalProfit, profitMargin, revByJobType };
  }, [jobs]);

  const contractRenewals = useMemo(() => {
    // Attempt to find PM items with near expiry (mocking logic using year/month if expiry not set)
    // We just return a sample list if actual date parsing is too complex without moment.js
    const renewals = pmRecords
      .filter(p => p.warrantyType && p.warrantyType.toLowerCase().includes('contract'))
      .slice(0, 5); // Just top 5 for display
    return renewals;
  }, [pmRecords]);
  // 5. JOB TYPE TREND
  const jobTypeTrend = useMemo(() => {
    // Group jobs by date (day if month view, month if year view)
    const isYearly = activeMonthYear.startsWith('YEARLY');
    
    const dateGroups = jobs.reduce((acc, job) => {
      if (!job.callDate) return acc;
      
      let dateKey = '';
      try {
        const d = new Date(job.callDate);
        if (isNaN(d.getTime())) return acc;
        
        if (isYearly) {
          // Format as "Jan", "Feb" etc.
          dateKey = d.toLocaleString('en-US', { month: 'short' });
        } else {
          // Format as "DD"
          dateKey = d.getDate().toString().padStart(2, '0');
        }
      } catch(e) {
        return acc;
      }

      if (!acc[dateKey]) {
        acc[dateKey] = { date: dateKey, PM: 0, CM: 0, Other: 0 };
      }
      
      const type = (job.jobType === 'PM' || job.jobType === 'CM') ? job.jobType : 'Other';
      acc[dateKey][type] += 1;
      
      return acc;
    }, {} as Record<string, { date: string, PM: number, CM: number, Other: number }>);
    
    // Sort logic
    let result: { date: string, PM: number, CM: number, Other: number }[] = Object.values(dateGroups);
    if (isYearly) {
      const monthOrder = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      result.sort((a, b) => monthOrder.indexOf(a.date) - monthOrder.indexOf(b.date));
    } else {
      result.sort((a, b) => parseInt(a.date) - parseInt(b.date));
    }
    
    return result;
  }, [jobs, activeMonthYear]);


  // 2. OPERATIONS & SLA
  const opMetrics = useMemo(() => {
    const total = jobs.length;
    const done = jobs.filter(j => j.jobStatus === 'Done').length;
    const inProgress = jobs.filter(j => j.jobStatus === 'Inprogress').length;
    const pending = jobs.filter(j => j.jobStatus === 'Pending').length;
    
    const pmCount = jobs.filter(j => j.jobType === 'PM').length;
    const cmCount = jobs.filter(j => j.jobType === 'CM').length;
    
    const engineerWorkload = jobs.reduce((acc, job) => {
      const eng = [job.engineerName, job.engineer2, job.engineer3, job.engineer4].filter(e => e && e !== '-- Select --').join(', ') || 'Unassigned';
      if (!acc[eng]) acc[eng] = { name: eng, total: 0, done: 0, active: 0, totalResolutionDays: 0, resolutionCount: 0 };
      acc[eng].total += 1;
      if (job.jobStatus === 'Done') {
        acc[eng].done += 1;
        if (job.callDate && job.finishedDate) {
          let callDate = new Date(job.callDate);
          let finishedDate = new Date(job.finishedDate);
          
          if (isNaN(callDate.getTime())) {
            const parts = String(job.callDate).split(/[-/]/);
            if (parts.length >= 3) {
              callDate = new Date(parseInt(parts[0], 10) > 12 ? `${parts[2]}-${parts[1]}-${parts[0]}` : `${parts[2]}-${parts[0]}-${parts[1]}`);
            }
          }
          if (isNaN(finishedDate.getTime())) {
            const parts = String(job.finishedDate).split(/[-/]/);
            if (parts.length >= 3) {
              finishedDate = new Date(parseInt(parts[0], 10) > 12 ? `${parts[2]}-${parts[1]}-${parts[0]}` : `${parts[2]}-${parts[0]}-${parts[1]}`);
            }
          }

          if (!isNaN(callDate.getTime()) && !isNaN(finishedDate.getTime()) && finishedDate >= callDate) {
            const diffTime = Math.abs(finishedDate.getTime() - callDate.getTime());
            const diffDays = diffTime / (1000 * 60 * 60 * 24);
            acc[eng].totalResolutionDays += diffDays;
            acc[eng].resolutionCount += 1;
          }
        }
      }
      else if (job.jobStatus === 'Inprogress' || job.jobStatus === 'Pending') {
        acc[eng].active += 1;
      }
      return acc;
    }, {} as Record<string, { name: string; total: number; done: number; active: number; totalResolutionDays: number; resolutionCount: number; }>);
    
    const engineerData = (Object.values(engineerWorkload) as { name: string; total: number; done: number; active: number; totalResolutionDays: number; resolutionCount: number; }[]).map(eng => ({
      ...eng,
      avgResolutionDays: eng.resolutionCount > 0 ? Number((eng.totalResolutionDays / eng.resolutionCount).toFixed(1)) : 0
    }));

    return { total, done, inProgress, pending, pmCount, cmCount, engineerWorkload: engineerData.sort((a,b) => b.active - a.active), engineerResolution: engineerData.filter(e => e.resolutionCount > 0).sort((a,b) => a.avgResolutionDays - b.avgResolutionDays) };
  }, [jobs]);

  // Job Volume Distribution among Engineering Team
  const engineerDistribution = useMemo(() => {
    const list = opMetrics.engineerWorkload.filter(e => e.total > 0);
    const totalVolume = list.reduce((sum, e) => sum + e.total, 0);

    const palette = [
      '#3b82f6', // blue
      '#10b981', // emerald
      '#f59e0b', // amber
      '#8b5cf6', // purple
      '#06b6d4', // cyan
      '#ec4899', // pink
      '#f97316', // orange
      '#64748b', // slate
      '#14b8a6', // teal
      '#a855f7'  // violet
    ];

    return {
      totalVolume,
      engineers: list.map((eng, idx) => ({
        ...eng,
        color: palette[idx % palette.length],
        percentage: totalVolume > 0 ? Number(((eng.total / totalVolume) * 100).toFixed(1)) : 0
      }))
    };
  }, [opMetrics.engineerWorkload]);

  // 3. CUSTOMER HEALTH
  const customerHealth = useMemo(() => {
    const hospCounts = jobs.reduce((acc, job) => {
      const hosp = job.hospitalName || 'Unknown';
      if (!acc[hosp]) acc[hosp] = { name: hosp, total: 0, PM: 0, CM: 0, Other: 0 };
      acc[hosp].total += 1;
      
      const type = job.jobType === 'PM' || job.jobType === 'CM' ? job.jobType : 'Other';
      acc[hosp][type] += 1;
      return acc;
    }, {} as Record<string, { name: string; total: number; PM: number; CM: number; Other: number }>);

    const topHospitals = (Object.values(hospCounts) as { name: string; total: number; PM: number; CM: number; Other: number }[]).sort((a, b) => b.total - a.total).slice(0, 10);
    const top5CMHospitals = (Object.values(hospCounts) as { name: string; total: number; PM: number; CM: number; Other: number }[]).sort((a, b) => b.CM - a.CM).slice(0, 5);
    return { topHospitals, top5CMHospitals };
  }, [jobs]);

  // 4. EQUIPMENT & QUALITY
  const equipmentQuality = useMemo(() => {
    const eqFailures = jobs.filter(j => j.jobType === 'CM').reduce((acc, job) => {
      const eq = job.equipmentName || 'Unknown';
      acc[eq] = (acc[eq] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    const topFailures = (Object.entries(eqFailures) as [string, number][]).sort((a, b) => b[1] - a[1]).slice(0, 5);

    const problems = jobs.filter(j => j.jobType === 'CM' && j.problemDescription).reduce((acc, job) => {
      const prob = job.problemDescription.toLowerCase().trim();
      acc[prob] = (acc[prob] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    const topProblems = (Object.entries(problems) as [string, number][]).sort((a, b) => b[1] - a[1]).slice(0, 5);

    const partsUsed = jobs.filter(j => j.spareParts).length;

    return { topFailures, topProblems, partsUsed };
  }, [jobs]);



  const cmStatusMetrics = useMemo(() => {
    const total = cmRecords.length;
    const activeRecords = cmRecords.filter(r => (r.status || 'Repair request') !== 'Closed');
    const active = activeRecords.length;
    const closed = total - active;
    
    const byStatus = cmRecords.reduce((acc, r) => {
      const s = r.status || 'Repair request';
      acc[s] = (acc[s] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    const activeByEngineer = activeRecords.reduce((acc, r) => {
      const e = r.engineer || 'Unassigned';
      if (!acc[e]) acc[e] = [];
      acc[e].push(r);
      return acc;
    }, {} as Record<string, CMStatusRecord[]>);
    
    return { total, active, closed, byStatus, activeByEngineer };
  }, [cmRecords]);

  const yearlyPmStats = useMemo(() => {
    let plannedCArm = 0;
    let plannedUS = 0;
    
    const targetYear = selectedPeriodYear || new Date().getFullYear().toString();
    pmRecords.forEach(r => {
      if (r.year && !r.year.includes(targetYear)) return; // Only count PMs in the selected year
      if (r.equipmentCategory === 'C-Arm' || (r.sheetName && r.sheetName.includes('C-Arm'))) plannedCArm++;
      else if (r.equipmentCategory === 'Ultrasound' || (r.sheetName && r.sheetName.includes('Ultrasound'))) plannedUS++;
    });

    let completedCArm = 0;
    let completedUS = 0;

    const yearlyPmJobs = (rawYearlyJobs || []).filter(j => {
      const type = (j.jobType || '').toString().toUpperCase().trim();
      const status = (j.jobStatus || '').toString().toUpperCase().trim();
      const dateStr = String(j.callDate || j.serviceDate || '');
      const matchesYear = !dateStr || dateStr.includes(targetYear) || dateStr.includes(`/${targetYear.slice(2)}`);
      return type.includes('PM') && status === 'DONE' && matchesYear;
    });

    yearlyPmJobs.forEach(job => {
      
      let prod = job.product || '';
      if (!prod && job.equipmentName) {
        const cArmModels = ['bv', 'zenition', 'veradius', 'c-arm', 'pulsera', 'endura'];
        const modelLower = job.equipmentName.toLowerCase();
        if (cArmModels.some(m => modelLower.includes(m))) {
          prod = 'C-ARM';
        } else {
          prod = 'US';
        }
      }
      
      if (prod === 'C-ARM' || prod === 'C-Arm') completedCArm++;
      else if (prod === 'US' || prod === 'Ultrasound') completedUS++;
    });

    return {
      cArm: { planned: plannedCArm, completed: completedCArm },
      us: { planned: plannedUS, completed: completedUS },
      total: { 
        planned: plannedCArm + plannedUS, 
        completed: completedCArm + completedUS 
      }
    };
  }, [pmRecords, rawYearlyJobs, selectedPeriodYear]);

  const cmOnCallMetrics = useMemo(() => {
    const total = cmOnCallRecords.length;
    const active = cmOnCallRecords.filter(r => (r.status || 'Repair request') !== 'Closed').length;
    const closed = total - active;
    
    const byStatus = cmOnCallRecords.reduce((acc, r) => {
      const s = r.status || 'Repair request';
      acc[s] = (acc[s] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    return { total, active, closed, byStatus };
  }, [cmOnCallRecords]);

  // Quotation Overview & Monthly / Status Summary
  const quotationMetrics = useMemo(() => {
    const totals = {
      totalCount: quotations.length,
      totalAmount: 0,
      doneCount: 0,
      doneAmount: 0,
      inProgressCount: 0,
      inProgressAmount: 0,
      rejectedCount: 0,
      rejectedAmount: 0,
      unspecifiedCount: 0,
      unspecifiedAmount: 0
    };

    type MonthAgg = {
      month: string;
      sortKey: number;
      totalCount: number;
      totalAmount: number;
      doneCount: number;
      doneAmount: number;
      inProgressCount: number;
      inProgressAmount: number;
      rejectedCount: number;
      rejectedAmount: number;
      unspecifiedCount: number;
      unspecifiedAmount: number;
    };

    const byMonthMap: Record<string, MonthAgg> = {};

    quotations.forEach(q => {
      const amt = q.totalAmount || 0;
      const status = normalizeQuotationStatus(q.status);
      const { key: month, sortKey } = extractQuotationMonthYear(q.date, `${q.quotationNumber || ''} ${q.fileName || ''}`);

      if (!byMonthMap[month]) {
        byMonthMap[month] = {
          month,
          sortKey,
          totalCount: 0,
          totalAmount: 0,
          doneCount: 0,
          doneAmount: 0,
          inProgressCount: 0,
          inProgressAmount: 0,
          rejectedCount: 0,
          rejectedAmount: 0,
          unspecifiedCount: 0,
          unspecifiedAmount: 0
        };
      }

      const m = byMonthMap[month];
      totals.totalAmount += amt;
      m.totalCount += 1;
      m.totalAmount += amt;

      if (status === 'ดำเนินการแล้ว') {
        totals.doneCount += 1;
        totals.doneAmount += amt;
        m.doneCount += 1;
        m.doneAmount += amt;
      } else if (status === 'กำลังดำเนินการ') {
        totals.inProgressCount += 1;
        totals.inProgressAmount += amt;
        m.inProgressCount += 1;
        m.inProgressAmount += amt;
      } else if (status === 'ไม่อนุมัติ') {
        totals.rejectedCount += 1;
        totals.rejectedAmount += amt;
        m.rejectedCount += 1;
        m.rejectedAmount += amt;
      } else {
        totals.unspecifiedCount += 1;
        totals.unspecifiedAmount += amt;
        m.unspecifiedCount += 1;
        m.unspecifiedAmount += amt;
      }
    });

    const monthlyList = Object.values(byMonthMap).sort((a, b) => a.sortKey - b.sortKey);

    return {
      ...totals,
      monthlyList
    };
  }, [quotations]);

  const formatTHB = (val: number) =>
    new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB', maximumFractionDigits: 0 }).format(val || 0);

  // Cross-system analysis: Match PM All Fleet (by unique Serial Number) with CM Jobs & Quotations
  const fleetCrossInsights = useMemo(() => {
    if (!pmFleetSummary || !pmFleetSummary.machines) {
      return {
        cmByNormSn: new Map<string, { count: number; revenue: number; paidRepairCount: number }>(),
        uncontractedWithCmMachines: 0,
        uncontractedCmJobs: 0,
        uncontractedCmRevenue: 0,
        activeWithCmMachines: 0,
        activeCmJobs: 0,
        topCmMachines: [] as Array<{ machine: PMFleetMachineDetail; cmCount: number; revenue: number }>,
      };
    }

    const normalizeSn = (raw?: string) =>
      String(raw || '')
        .replace(/^(s\/n|sn)\s*[:：\-]?\s*/i, '')
        .replace(/\s+/g, '')
        .toLowerCase();

    const targetYear = selectedPeriodYear || new Date().getFullYear().toString();
    const sourceJobs = (rawYearlyJobs && rawYearlyJobs.length > 0 ? rawYearlyJobs : jobs).filter(j => {
      const type = String(j.jobType || '').toUpperCase();
      if (!type.includes('CM')) return false;
      const d = String(j.callDate || j.serviceDate || '');
      return !d || d.includes(targetYear) || d.includes(`/${targetYear.slice(2)}`);
    });

    const jobSnStats = new Map<string, { count: number; revenue: number; paidRepairCount: number }>();
    sourceJobs.forEach(j => {
      const nsn = normalizeSn(j.serialNumber);
      if (nsn.length < 3 || nsn === 'n/a' || nsn === 'na' || nsn === 'none' || nsn === '-') return;
      const prev = jobSnStats.get(nsn) || { count: 0, revenue: 0, paidRepairCount: 0 };
      prev.count += 1;
      prev.revenue += Number(j.revenue) || 0;
      if (String(j.warrantyStatus || '').toLowerCase().includes('paid')) {
        prev.paidRepairCount += 1;
      }
      jobSnStats.set(nsn, prev);
    });

    const cmByNormSn = new Map<string, { count: number; revenue: number; paidRepairCount: number }>();
    let uncontractedWithCmMachines = 0;
    let uncontractedCmJobs = 0;
    let uncontractedCmRevenue = 0;
    let activeWithCmMachines = 0;
    let activeCmJobs = 0;
    const topCmList: Array<{ machine: PMFleetMachineDetail; cmCount: number; revenue: number }> = [];

    pmFleetSummary.machines.forEach(m => {
      if (!m.normSn) return;
      let matched = jobSnStats.get(m.normSn);
      if (!matched && m.normSn.includes('/')) {
        const tail = m.normSn.split('/').pop() || '';
        if (tail.length >= 5) matched = jobSnStats.get(tail);
      }
      if (!matched || matched.count === 0) return;

      cmByNormSn.set(m.normSn, matched);
      topCmList.push({ machine: m, cmCount: matched.count, revenue: matched.revenue });

      const isExpiredOrUncontracted =
        m.lifecycleStatus === 'warranty_not_renewed' ||
        m.lifecycleStatus === 'warranty_to_contract_expired' ||
        m.lifecycleStatus === 'direct_contract_expired';

      if (isExpiredOrUncontracted) {
        uncontractedWithCmMachines += 1;
        uncontractedCmJobs += matched.count;
        uncontractedCmRevenue += matched.revenue;
      } else {
        activeWithCmMachines += 1;
        activeCmJobs += matched.count;
      }
    });

    topCmList.sort((a, b) => b.cmCount - a.cmCount || b.revenue - a.revenue);

    return {
      cmByNormSn,
      uncontractedWithCmMachines,
      uncontractedCmJobs,
      uncontractedCmRevenue,
      activeWithCmMachines,
      activeCmJobs,
      topCmMachines: topCmList.slice(0, 5),
    };
  }, [pmFleetSummary, rawYearlyJobs, jobs, selectedPeriodYear]);

  const getLifecycleLabel = (status: PMFleetLifecycleStatus): string => {
    switch (status) {
      case 'active_warranty':
        return 'ยังอยู่ในแผน Warranty';
      case 'warranty_to_contract_active':
        return 'Warranty → Contract (Active)';
      case 'warranty_to_contract_expired':
        return 'Warranty → Contract (หมดรอบ)';
      case 'warranty_not_renewed':
        return 'หมด Warranty (ไม่ต่อ Contract)';
      case 'direct_contract_active':
        return 'Contract โดยตรง (Active)';
      case 'direct_contract_expired':
        return 'Contract โดยตรง (หมดรอบ)';
    }
  };

  const handleExportFleetExcel = () => {
    if (!pmFleetSummary) return;
    const convAll = pmFleetSummary.conversion.all;
    const convCArm = pmFleetSummary.conversion.cArm;
    const convUS = pmFleetSummary.conversion.ultrasound;

    const summaryRows = [
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'เครื่องทั้งหมดใน PM All', 'รวมทั้งหมด': pmFleetSummary.totalMachines, 'C-Arm': pmFleetSummary.totalCArm, 'Ultrasound': pmFleetSummary.totalUltrasound },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'ยังมีแผนทำ PM อยู่ (Active)', 'รวมทั้งหมด': pmFleetSummary.activeTotal, 'C-Arm': pmFleetSummary.activeCArm, 'Ultrasound': pmFleetSummary.activeUltrasound },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'ไม่มีแผนทำ PM แล้ว (Expired)', 'รวมทั้งหมด': pmFleetSummary.expiredTotal, 'C-Arm': pmFleetSummary.expiredCArm, 'Ultrasound': pmFleetSummary.expiredUltrasound },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'ฐาน Warranty เดิมทั้งหมด', 'รวมทั้งหมด': convAll.warrantyOriginTotal, 'C-Arm': convCArm.warrantyOriginTotal, 'Ultrasound': convUS.warrantyOriginTotal },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'ยังอยู่ในแผน Warranty', 'รวมทั้งหมด': convAll.stillInWarranty, 'C-Arm': convCArm.stillInWarranty, 'Ultrasound': convUS.stillInWarranty },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'ส่วนที่หมดแผน Warranty แล้ว', 'รวมทั้งหมด': convAll.warrantyEndedTotal, 'C-Arm': convCArm.warrantyEndedTotal, 'Ultrasound': convUS.warrantyEndedTotal },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'หมด Warranty -> เปลี่ยนสถานะเป็น Contract ได้', 'รวมทั้งหมด': convAll.convertedToContract, 'C-Arm': convCArm.convertedToContract, 'Ultrasound': convUS.convertedToContract },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': '  - ปัจจุบัน Contract ยัง Active', 'รวมทั้งหมด': convAll.convertedActiveContract, 'C-Arm': convCArm.convertedActiveContract, 'Ultrasound': convUS.convertedActiveContract },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': '  - เคยต่อ Contract แต่หมดรอบแล้ว', 'รวมทั้งหมด': convAll.convertedExpiredContract, 'C-Arm': convCArm.convertedExpiredContract, 'Ultrasound': convUS.convertedExpiredContract },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'จาก Warranty ไม่มีการต่อสัญญา Contract', 'รวมทั้งหมด': convAll.notRenewed, 'C-Arm': convCArm.notRenewed, 'Ultrasound': convUS.notRenewed },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'อัตราการเปลี่ยนเป็น Contract (%)', 'รวมทั้งหมด': `${convAll.conversionRatePct}%`, 'C-Arm': `${convCArm.conversionRatePct}%`, 'Ultrasound': `${convUS.conversionRatePct}%` },
      { 'หัวข้อวิเคราะห์ (นับจาก S/N ไม่ซ้ำ)': 'Contract โดยตรง (ไม่อยู่ในชีต Warranty)', 'รวมทั้งหมด': convAll.directContractTotal, 'C-Arm': convCArm.directContractTotal, 'Ultrasound': convUS.directContractTotal },
    ];

    const machineRows = pmFleetSummary.machines.map(m => {
      const cmInfo = m.normSn ? fleetCrossInsights.cmByNormSn.get(m.normSn) : undefined;
      return {
        'Serial Number': m.sn,
        'ประเภทเครื่อง': m.category,
        'รุ่น (Model)': m.model,
        'โรงพยาบาล': m.hospitalName,
        'ภูมิภาค': m.region,
        'สถานะวงจรสัญญา': getLifecycleLabel(m.lifecycleStatus),
        'มีข้อมูลในชีต Warranty': m.inWarrantySheet ? 'ใช่' : 'ไม่ใช่',
        'มีข้อมูลในชีต Contract': m.inContractSheet ? 'ใช่' : 'ไม่ใช่',
        'PM ล่าสุด (Warranty)': m.lastWarrantyPmLabel || '-',
        'PM ล่าสุด (Contract)': m.lastContractPmLabel || '-',
        'คงเหลือ (เดือน)': m.monthsUntilExpiry !== null ? m.monthsUntilExpiry : '-',
        [`จำนวนงาน CM ปี ${selectedPeriodYear}`]: cmInfo ? cmInfo.count : 0,
        [`มูลค่าซ่อม CM ปี ${selectedPeriodYear}`]: cmInfo ? cmInfo.revenue : 0,
        'วันหมดประกัน (ระบุในชีต)': m.warrantyExpiryText || '-',
        'หมายเหตุ/เงื่อนไข': m.paymentConditionText || '-',
      };
    });

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(summaryRows);
    ws1['!cols'] = [{ wch: 44 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws1, 'Conversion Summary');

    const ws2 = XLSX.utils.json_to_sheet(machineRows);
    ws2['!cols'] = [
      { wch: 20 }, { wch: 14 }, { wch: 22 }, { wch: 30 }, { wch: 14 },
      { wch: 28 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 },
      { wch: 16 }, { wch: 18 }, { wch: 20 }, { wch: 20 }, { wch: 25 }
    ];
    XLSX.utils.book_append_sheet(wb, ws2, 'Machines (Unique SN)');

    const timestamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `PM_All_Fleet_Analysis_${timestamp}.xlsx`);
  };

  const handleExportExcel = () => {
    if (jobs.length === 0) return;
    
    const data = jobs.map(job => ({
      'Job Number': job.jobNumber || '',
      'Call Date': job.callDate || '',
      'Status': job.jobStatus || '',
      'Job Type': job.jobType || '',
      'Hospital': job.hospitalName || '',
      'Department': job.department || '',
      'Equipment': job.equipmentName || '',
      'Serial Number': job.serialNumber || '',
      'Problem': job.problemDescription || '',
      'Engineer': job.engineerName || '',
      'Service Date': job.serviceDate || '',
      'Warranty': job.warrantyStatus || ''
    }));

    const worksheet = XLSX.utils.json_to_sheet(data);
    
    const wscols = [
      { wch: 15 }, // Job Number
      { wch: 12 }, // Call Date
      { wch: 12 }, // Status
      { wch: 12 }, // Job Type
      { wch: 25 }, // Hospital
      { wch: 15 }, // Department
      { wch: 20 }, // Equipment
      { wch: 20 }, // Serial Number
      { wch: 30 }, // Problem
      { wch: 20 }, // Engineer
      { wch: 12 }, // Service Date
      { wch: 15 }  // Warranty
    ];
    worksheet['!cols'] = wscols;

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Dashboard Jobs");

    const timestamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `Dashboard_Export_${timestamp}.xlsx`);
  };

  // Custom Colors
  const COLORS = ['#3b82f6', '#f97316', '#10b981', '#8b5cf6', '#f43f5e'];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-900 p-5 rounded border border-slate-800 text-white shadow-lg">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Activity className="w-5 h-5 text-blue-400" />
            Executive Dashboard
          </h1>
          <p className="text-xs text-slate-400 mt-1">Comprehensive overview of financial, operational, and customer health metrics.</p>
        </div>
        {onMonthChange && (
          <div className="flex flex-wrap items-center gap-3">
            {onNavigateToTab && (
              <button
                onClick={() => onNavigateToTab('service-report')}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-3 py-1.5 rounded transition-colors cursor-pointer shadow-sm"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>เปิดรายงานสรุปงานช่าง & CM/PM (Full Report)</span>
              </button>
            )}
            <button 
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold px-3 py-1.5 rounded border border-slate-600 transition-colors"
              title="Export to CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Excel</span>
            </button>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider hidden sm:inline">Period:</span>
              <select 
                className="bg-slate-800 border border-slate-700 text-white text-sm rounded px-3 py-1.5 focus:outline-none focus:border-blue-500 font-mono"
                value={activeMonthYear}
                onChange={(e) => onMonthChange(e.target.value)}
              >
                <optgroup label="Year 2026" className="bg-slate-900">
                  <option value="YEARLY2026">Entire Year 2026</option>
                  {MONTHS_2026.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </optgroup>
                <optgroup label="Year 2027" className="bg-slate-900">
                  <option value="YEARLY2027">Entire Year 2027</option>
                  {MONTHS_2027.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </optgroup>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* KEY PERFORMANCE INDICATORS SUMMARY SECTION */}
      <section className="bg-white rounded border border-slate-200 p-5 shadow-sm space-y-4" id="dashboard-executive-summary">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-blue-50 text-blue-600 rounded">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Executive Performance Summary</h2>
              <p className="text-[11px] text-slate-500">Key operational metrics and service delivery indicators for {summaryMetrics.periodLabel}</p>
            </div>
          </div>
          <span className="self-start sm:self-auto text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 px-2.5 py-1 rounded font-mono">
            {summaryMetrics.periodLabel}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* 1. Total Jobs this Month */}
          <div className="p-4 bg-slate-50/80 border border-slate-200/80 rounded-lg flex flex-col justify-between hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Jobs this Month</span>
              <div className="p-2 bg-blue-100 text-blue-700 rounded-md">
                <Briefcase className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-black text-slate-800 font-mono tracking-tight">{summaryMetrics.totalJobs}</span>
                <span className="text-xs font-semibold text-slate-400">jobs logged</span>
              </div>
              <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                <span className="text-emerald-700 font-medium">Done: <strong className="font-mono font-bold">{summaryMetrics.doneJobs}</strong></span>
                <span className="text-amber-700 font-medium">In-Prog: <strong className="font-mono font-bold">{summaryMetrics.inProgressJobs}</strong></span>
                <span className="text-slate-500 font-medium">Pending: <strong className="font-mono font-bold">{summaryMetrics.pendingJobs}</strong></span>
              </div>
            </div>
          </div>

          {/* 2. PM Completion Rate */}
          <div className="p-4 bg-slate-50/80 border border-slate-200/80 rounded-lg flex flex-col justify-between hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">PM Completion Rate</span>
              <div className={`p-2 rounded-md ${summaryMetrics.pmCompletionRate >= 80 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className={`text-3xl font-black font-mono tracking-tight ${summaryMetrics.pmCompletionRate >= 80 ? 'text-emerald-600' : 'text-amber-600'}`}>
                  {summaryMetrics.totalPM > 0 ? `${summaryMetrics.pmCompletionRate}%` : '0%'}
                </span>
                <span className="text-xs font-medium text-slate-500">
                  ({summaryMetrics.donePM} of {summaryMetrics.totalPM} PMs)
                </span>
              </div>
              {/* Progress bar */}
              <div className="w-full bg-slate-200 rounded-full h-1.5 mt-2.5 overflow-hidden">
                <div 
                  className={`h-1.5 rounded-full transition-all duration-500 ${summaryMetrics.pmCompletionRate >= 80 ? 'bg-emerald-500' : 'bg-amber-500'}`} 
                  style={{ width: `${Math.min(100, summaryMetrics.pmCompletionRate)}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                <span>Completed PMs</span>
                <span className="font-mono font-bold text-slate-700">{summaryMetrics.donePM} / {summaryMetrics.totalPM}</span>
              </div>
            </div>
          </div>

          {/* 3. Average Response Time */}
          <div className="p-4 bg-slate-50/80 border border-slate-200/80 rounded-lg flex flex-col justify-between hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Average Response Time</span>
              <div className="p-2 bg-indigo-100 text-indigo-700 rounded-md">
                <Clock className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-black text-slate-800 font-mono tracking-tight">
                  {summaryMetrics.responseCount > 0 ? `${summaryMetrics.avgResponseDays}` : '-'}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  {summaryMetrics.responseCount > 0 ? (summaryMetrics.avgResponseDays <= 1 ? 'day (Fast)' : 'days') : 'no date logs'}
                </span>
              </div>
              <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Same-Day Service:</span>
                <span className="font-mono font-bold text-indigo-700">
                  {summaryMetrics.responseCount > 0 ? `${summaryMetrics.sameDayRate}%` : 'N/A'}
                </span>
              </div>
            </div>
          </div>

          {/* 4. Active Queue & Resolution */}
          <div className="p-4 bg-slate-50/80 border border-slate-200/80 rounded-lg flex flex-col justify-between hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Overall Resolution</span>
              <div className="p-2 bg-purple-100 text-purple-700 rounded-md">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-black text-purple-700 font-mono tracking-tight">
                  {summaryMetrics.overallCompletionRate}%
                </span>
                <span className="text-xs font-semibold text-slate-400">
                  {summaryMetrics.inProgressJobs + summaryMetrics.pendingJobs} active
                </span>
              </div>
              <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Avg On-Site Duration:</span>
                <span className="font-mono font-bold text-slate-700">
                  {summaryMetrics.avgDurationHours > 0 ? `${summaryMetrics.avgDurationHours} hrs` : `${summaryMetrics.doneJobs} closed`}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* OPERATIONAL INSIGHTS: REVENUE LEAKAGE, REPEAT CM, BACKLOG AGING & DATA QUALITY */}
      <OperationalInsightsPanel
        jobs={
          rawYearlyJobs && rawYearlyJobs.length > 0
            ? (() => {
                const scoped = rawYearlyJobs.filter(j => {
                  const d = String(j.callDate || j.serviceDate || '');
                  return d.includes(selectedPeriodYear) || d.includes(`/${selectedPeriodYear.slice(2)}`);
                });
                return scoped.length > 0 ? scoped : rawYearlyJobs;
              })()
            : jobs
        }
        periodLabel={`Year ${selectedPeriodYear}`}
        onNavigateToTab={onNavigateToTab}
        canOpenBilling={canOpenBilling}
      />

      {/* PM ALL EQUIPMENT FLEET OVERVIEW */}
      <section className="bg-white rounded-lg border border-slate-200 p-5 shadow-sm space-y-6" id="dashboard-pm-fleet-overview">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
          <div>
            <h2 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-600 shrink-0" />
              <span>สรุปภาพรวมเครื่องที่ดูแล (PM All Fleet Overview)</span>
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1">
              <span>ข้อมูลจาก Google Sheet PM All</span>
              <span aria-hidden="true">·</span>
              <span>นับตาม Serial Number ไม่ซ้ำ</span>
              {pmFleetSummary && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    สแกน {pmFleetSummary.totalRowsScanned.toLocaleString()} แถว → เครื่องไม่ซ้ำ {pmFleetSummary.totalMachines.toLocaleString()} เครื่อง
                    {pmFleetSummary.deduplicatedRowsCount > 0 && ` (รวมแถว S/N ซ้ำข้าม/ในชีต ${pmFleetSummary.deduplicatedRowsCount.toLocaleString()} แถว)`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    เกณฑ์มีแผน PM: {pmFleetSummary.asOfLabel}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            {pmFleetSummary && pmFleetSummary.totalMachines > 0 && (
              <button
                onClick={handleExportFleetExcel}
                className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                title="ส่งออกรายงานวิเคราะห์ราย Serial Number เป็น Excel"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Fleet Excel</span>
              </button>
            )}
            {onNavigateToTab && (
              <button
                onClick={() => onNavigateToTab('pm-schedule')}
                className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <span>ดูตาราง PM Schedule</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {isLoadingExternal && !pmFleetSummary ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-pulse">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="space-y-3 py-1">
                <div className="h-3 w-40 bg-slate-200 rounded" />
                <div className="h-9 w-24 bg-slate-200 rounded" />
                <div className="h-2 w-full bg-slate-100 rounded-full" />
                <div className="h-4 w-full bg-slate-100 rounded" />
                <div className="h-4 w-5/6 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : !pmFleetSummary || pmFleetSummary.totalMachines === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">
            ยังไม่มีข้อมูลเครื่องจากชีต PM All (กรุณาตรวจสอบการเชื่อมต่อ PM Spreadsheet ID ในหน้า Settings)
          </div>
        ) : (() => {
          const total = pmFleetSummary.totalMachines;
          const totalCArmPct = total > 0 ? Math.round((pmFleetSummary.totalCArm / total) * 1000) / 10 : 0;
          const totalUSPct = total > 0 ? Math.round((pmFleetSummary.totalUltrasound / total) * 1000) / 10 : 0;

          const activePct = total > 0 ? Math.round((pmFleetSummary.activeTotal / total) * 1000) / 10 : 0;
          const activeWarrantyPct = pmFleetSummary.activeTotal > 0
            ? Math.round((pmFleetSummary.activeWarrantyTotal / pmFleetSummary.activeTotal) * 1000) / 10
            : 0;
          const activeContractPct = pmFleetSummary.activeTotal > 0
            ? Math.round((pmFleetSummary.activeContractTotal / pmFleetSummary.activeTotal) * 1000) / 10
            : 0;

          const expiredPct = total > 0 ? Math.round((pmFleetSummary.expiredTotal / total) * 1000) / 10 : 0;
          const expiredCArmPct = pmFleetSummary.totalCArm > 0
            ? Math.round((pmFleetSummary.expiredCArm / pmFleetSummary.totalCArm) * 1000) / 10
            : 0;
          const expiredUSPct = pmFleetSummary.totalUltrasound > 0
            ? Math.round((pmFleetSummary.expiredUltrasound / pmFleetSummary.totalUltrasound) * 1000) / 10
            : 0;

          const convAll = pmFleetSummary.conversion.all;
          const convCArm = pmFleetSummary.conversion.cArm;
          const convUS = pmFleetSummary.conversion.ultrasound;

          const filteredDrilldownMachines = pmFleetSummary.machines.filter(m => {
            if (fleetCategoryFilter !== 'All' && m.category !== fleetCategoryFilter) return false;

            if (fleetListFilter === 'warrantyEnded') {
              if (
                m.lifecycleStatus !== 'warranty_to_contract_active' &&
                m.lifecycleStatus !== 'warranty_to_contract_expired' &&
                m.lifecycleStatus !== 'warranty_not_renewed'
              ) return false;
            } else if (fleetListFilter === 'converted') {
              if (
                m.lifecycleStatus !== 'warranty_to_contract_active' &&
                m.lifecycleStatus !== 'warranty_to_contract_expired'
              ) return false;
            } else if (fleetListFilter === 'notRenewed') {
              if (m.lifecycleStatus !== 'warranty_not_renewed') return false;
            } else if (fleetListFilter === 'expiringSoon') {
              if (!(m.hasActiveWarranty || m.hasActiveContract)) return false;
              if (m.monthsUntilExpiry === null || m.monthsUntilExpiry < 0 || m.monthsUntilExpiry > 5) return false;
            } else if (fleetListFilter === 'uncontractedCM') {
              const isUncontracted =
                m.lifecycleStatus === 'warranty_not_renewed' ||
                m.lifecycleStatus === 'warranty_to_contract_expired' ||
                m.lifecycleStatus === 'direct_contract_expired';
              if (!isUncontracted) return false;
              const cmInfo = m.normSn ? fleetCrossInsights.cmByNormSn.get(m.normSn) : undefined;
              if (!cmInfo || cmInfo.count === 0) return false;
            }

            if (fleetSearchQuery.trim()) {
              const q = fleetSearchQuery.trim().toLowerCase();
              const hay = `${m.hospitalName} ${m.sn} ${m.model} ${m.region}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          const visibleMachines = fleetShowAllRows ? filteredDrilldownMachines : filteredDrilldownMachines.slice(0, 10);

          const renderConversionColumn = (
            title: string,
            subtitle: string,
            stats: typeof convAll,
            accentColorClass: string,
            extraClass: string
          ) => {
            const notRenewedPct = stats.warrantyEndedTotal > 0
              ? Math.round((stats.notRenewed / stats.warrantyEndedTotal) * 1000) / 10
              : 0;
            return (
              <div className={`flex flex-col justify-between space-y-4 ${extraClass}`}>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-semibold ${accentColorClass}`}>{title}</span>
                    <span className="text-xs font-mono tabular-nums font-bold text-indigo-700">
                      ต่อสัญญา {stats.conversionRatePct}%
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{subtitle}</div>

                  <div className="mt-3 flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                      {stats.warrantyEndedTotal.toLocaleString()}
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      เครื่องหมดแผน Warranty (จากฐาน {stats.warrantyOriginTotal.toLocaleString()} เครื่อง)
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                    <div
                      className="h-full bg-indigo-600"
                      style={{ width: `${stats.conversionRatePct}%` }}
                      title={`เปลี่ยนเป็น Contract ได้: ${stats.convertedToContract} เครื่อง (${stats.conversionRatePct}%)`}
                    />
                    <div
                      className="h-full bg-rose-400"
                      style={{ width: `${notRenewedPct}%` }}
                      title={`ไม่มีการต่อสัญญา Contract: ${stats.notRenewed} เครื่อง (${notRenewedPct}%)`}
                    />
                  </div>

                  <div className="border-t border-slate-100 pt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-700 font-medium">เปลี่ยนสถานะเป็น Contract ได้</span>
                      <div className="text-right font-mono tabular-nums">
                        <strong className="text-sm text-indigo-700">{stats.convertedToContract.toLocaleString()}</strong>
                        <span className="text-[11px] text-slate-400 ml-1.5">เครื่อง ({stats.conversionRatePct}%)</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 pl-3 text-[11px] text-slate-500">
                      <span>Contract ยัง Active · หมดรอบรอต่อ</span>
                      <span className="font-mono tabular-nums">
                        <strong className="text-emerald-700">{stats.convertedActiveContract.toLocaleString()}</strong>
                        {' · '}
                        <strong className="text-slate-600">{stats.convertedExpiredContract.toLocaleString()}</strong>
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100/80">
                      <span className="text-slate-700 font-medium">จาก Warranty ไม่ต่อสัญญา Contract</span>
                      <div className="text-right font-mono tabular-nums">
                        <strong className="text-sm text-rose-700">{stats.notRenewed.toLocaleString()}</strong>
                        <span className="text-[11px] text-slate-400 ml-1.5">เครื่อง ({notRenewedPct}%)</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100/80 text-[11px] text-slate-500">
                      <span>ยังอยู่ใน Warranty · Contract โดยตรง</span>
                      <span className="font-mono tabular-nums">
                        <strong className="text-amber-700">{stats.stillInWarranty.toLocaleString()}</strong>
                        {' · '}
                        <strong className="text-slate-700">{stats.directContractTotal.toLocaleString()}</strong>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          };

          return (
            <>
              {/* 1. Primary 3-Column Overview */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-200">
                {/* Column 1: 1. เครื่องทั้งหมดใน PM All */}
                <div className="lg:pr-6 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="text-xs font-semibold text-slate-600">
                      1. เครื่องทั้งหมดใน PM All
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      รวมเครื่องใน Warranty · Contract · เครื่องที่ไม่มีแผน PM แล้ว (S/N ไม่ซ้ำ)
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                      <span className="text-3xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                        {pmFleetSummary.totalMachines.toLocaleString()}
                      </span>
                      <span className="text-xs font-medium text-slate-500">เครื่องทั้งหมด</span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden flex">
                      <div
                        className="h-full bg-blue-600"
                        style={{ width: `${totalCArmPct}%` }}
                        title={`C-ARM: ${pmFleetSummary.totalCArm} เครื่อง (${totalCArmPct}%)`}
                      />
                      <div
                        className="h-full bg-teal-600"
                        style={{ width: `${totalUSPct}%` }}
                        title={`Ultrasound: ${pmFleetSummary.totalUltrasound} เครื่อง (${totalUSPct}%)`}
                      />
                    </div>

                    <div className="border-t border-slate-100 pt-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-600 font-medium">C-ARM</span>
                        <div className="flex items-baseline gap-2 font-mono tabular-nums">
                          <span className="text-sm font-bold text-blue-700">{pmFleetSummary.totalCArm.toLocaleString()}</span>
                          <span className="text-slate-400 text-[11px]">เครื่อง ({totalCArmPct}%)</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-600 font-medium">Ultrasound</span>
                        <div className="flex items-baseline gap-2 font-mono tabular-nums">
                          <span className="text-sm font-bold text-teal-700">{pmFleetSummary.totalUltrasound.toLocaleString()}</span>
                          <span className="text-slate-400 text-[11px]">เครื่อง ({totalUSPct}%)</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Column 2: 2. เครื่องที่ยังมีแผนทำ PM อยู่ */}
                <div className="lg:px-6 pt-5 lg:pt-0 border-t lg:border-t-0 border-slate-100 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-700">
                        2. เครื่องที่ยังมีแผนทำ PM อยู่
                      </span>
                      <span className="text-xs font-mono tabular-nums font-bold text-emerald-700">
                        {activePct}%
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      เฉพาะเครื่องที่ยังมีแผน PM ใน Warranty · Contract (ไม่รวมเครื่องหมดแผน)
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                      <span className="text-3xl font-bold text-emerald-700 font-mono tabular-nums tracking-tight">
                        {pmFleetSummary.activeTotal.toLocaleString()}
                      </span>
                      <span className="text-xs font-medium text-slate-500">
                        / {pmFleetSummary.totalMachines.toLocaleString()} เครื่อง
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden flex">
                      <div
                        className="h-full bg-amber-500"
                        style={{ width: `${activeWarrantyPct}%` }}
                        title={`Warranty: ${pmFleetSummary.activeWarrantyTotal} เครื่อง (${activeWarrantyPct}%)`}
                      />
                      <div
                        className="h-full bg-indigo-600"
                        style={{ width: `${activeContractPct}%` }}
                        title={`Contract: ${pmFleetSummary.activeContractTotal} เครื่อง (${activeContractPct}%)`}
                      />
                    </div>

                    <div className="border-t border-slate-100 pt-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-600 font-medium">C-ARM</span>
                        <div className="text-right font-mono tabular-nums">
                          <span className="text-sm font-bold text-slate-900">{pmFleetSummary.activeCArm.toLocaleString()}</span>
                          <span className="text-[11px] text-slate-400 ml-1.5">
                            (W {pmFleetSummary.activeWarrantyCArm} · C {pmFleetSummary.activeContractCArm})
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-600 font-medium">Ultrasound</span>
                        <div className="text-right font-mono tabular-nums">
                          <span className="text-sm font-bold text-slate-900">{pmFleetSummary.activeUltrasound.toLocaleString()}</span>
                          <span className="text-[11px] text-slate-400 ml-1.5">
                            (W {pmFleetSummary.activeWarrantyUltrasound} · C {pmFleetSummary.activeContractUltrasound})
                          </span>
                        </div>
                      </div>
                      <div className="pt-1 flex items-center justify-between text-[11px] text-slate-500 border-t border-slate-100/80">
                        <span>
                          Warranty: <strong className="font-mono tabular-nums text-amber-700">{pmFleetSummary.activeWarrantyTotal.toLocaleString()}</strong>
                        </span>
                        <span>
                          Contract: <strong className="font-mono tabular-nums text-indigo-700">{pmFleetSummary.activeContractTotal.toLocaleString()}</strong>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Column 3: 3. ไม่มีแผนเข้า PM แล้ว */}
                <div className="lg:pl-6 pt-5 lg:pt-0 border-t lg:border-t-0 border-slate-100 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-amber-700">
                        3. ไม่มีแผนเข้า PM แล้ว
                      </span>
                      <span className="text-xs font-mono tabular-nums font-bold text-amber-700">
                        {expiredPct}%
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      หมดประกัน / สัญญาจบแล้ว ยังไม่มีแผน PM รอบใหม่
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                      <span className="text-3xl font-bold text-slate-800 font-mono tabular-nums tracking-tight">
                        {pmFleetSummary.expiredTotal.toLocaleString()}
                      </span>
                      <span className="text-xs font-medium text-slate-500">เครื่องที่ไม่มีแผน PM</span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-slate-400"
                        style={{ width: `${expiredPct}%` }}
                        title={`ไม่มีแผน PM: ${pmFleetSummary.expiredTotal} เครื่อง (${expiredPct}%)`}
                      />
                    </div>

                    <div className="border-t border-slate-100 pt-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-600 font-medium">C-ARM</span>
                        <div className="font-mono tabular-nums">
                          <span className="text-sm font-bold text-slate-800">{pmFleetSummary.expiredCArm.toLocaleString()}</span>
                          <span className="text-slate-400 text-[11px] ml-1.5">
                            ({expiredCArmPct}% ของ C-ARM)
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-600 font-medium">Ultrasound</span>
                        <div className="font-mono tabular-nums">
                          <span className="text-sm font-bold text-slate-800">{pmFleetSummary.expiredUltrasound.toLocaleString()}</span>
                          <span className="text-slate-400 text-[11px] ml-1.5">
                            ({expiredUSPct}% ของ US)
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Warranty -> Contract Conversion Analysis (Serial Number Deduplicated) */}
              <div className="pt-5 border-t border-slate-200 space-y-4" id="pm-fleet-warranty-conversion">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 tracking-tight">
                      วิเคราะห์การเปลี่ยนสถานะหลังหมดแผน Warranty เป็น Contract (อ้างอิง Serial Number ไม่ซ้ำ)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      เปรียบเทียบเครื่องจากฐาน Warranty ที่หมดแผนแล้วว่ามีกี่เครื่องเปลี่ยนสถานะเข้าสู่ PM Contract และมีกี่เครื่องที่ยังไม่ต่อสัญญา (รวมทั้ง C-ARM และ Ultrasound)
                    </p>
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums shrink-0">
                    S/N ไม่ซ้ำในฐาน Warranty: <strong className="text-slate-800">{convAll.warrantyOriginTotal.toLocaleString()}</strong> เครื่อง
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-200">
                  {renderConversionColumn(
                    'ภาพรวมทั้งหมด (C-ARM + Ultrasound)',
                    'สรุปเครื่องที่หมดแผน Warranty และย้ายไปต่อ Contract',
                    convAll,
                    'text-slate-800',
                    'lg:pr-6'
                  )}
                  {renderConversionColumn(
                    'กลุ่ม C-ARM (หมดแผน Warranty → Contract)',
                    'เทียบ S/N ระหว่าง IIS All PM C-Arm และ PM Contract C-Arm',
                    convCArm,
                    'text-blue-700',
                    'lg:px-6 pt-5 lg:pt-0 border-t lg:border-t-0 border-slate-100'
                  )}
                  {renderConversionColumn(
                    'กลุ่ม Ultrasound (หมดแผน Warranty → Contract)',
                    'เทียบ S/N ระหว่าง IIS All PM Ultrasound และ PM Contract Ultrasound',
                    convUS,
                    'text-teal-700',
                    'lg:pl-6 pt-5 lg:pt-0 border-t lg:border-t-0 border-slate-100'
                  )}
                </div>
              </div>

              {/* 3. Additional Fleet Intelligence: Renewal Forecast, CM Risk on Uncontracted Fleet, & Region/Model Analysis */}
              <div className="pt-5 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left 5 cols: Upcoming Expirations & Uncontracted CM Risk */}
                <div className="lg:col-span-5 space-y-5 lg:pr-6 lg:border-r lg:border-slate-200">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      พยากรณ์เครื่องใกล้หมดแผน PM (ล่วงหน้า 6 เดือน)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      กลุ่มเป้าหมายสำหรับเสนอขาย MA ใหม่ (Warranty ใกล้หมด) และต่ออายุสัญญา (Contract ใกล้หมด)
                    </p>

                    <div className="mt-3 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between py-2 border-b border-slate-100">
                        <div>
                          <div className="font-semibold text-slate-800">หมดแผนภายใน 0–3 เดือน</div>
                          <div className="text-[11px] text-slate-500">
                            Warranty {pmFleetSummary.upcomingExpiry.within3Months.warranty} · Contract {pmFleetSummary.upcomingExpiry.within3Months.contract}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <span className="text-base font-bold text-amber-700">
                            {pmFleetSummary.upcomingExpiry.within3Months.total.toLocaleString()}
                          </span>
                          <span className="text-[11px] text-slate-500 ml-1">เครื่อง</span>
                          <div className="text-[11px] text-slate-400">
                            C-Arm {pmFleetSummary.upcomingExpiry.within3Months.cArm} · US {pmFleetSummary.upcomingExpiry.within3Months.ultrasound}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between py-2 border-b border-slate-100">
                        <div>
                          <div className="font-semibold text-slate-800">หมดแผนภายใน 4–6 เดือน</div>
                          <div className="text-[11px] text-slate-500">
                            Warranty {pmFleetSummary.upcomingExpiry.within4To6Months.warranty} · Contract {pmFleetSummary.upcomingExpiry.within4To6Months.contract}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <span className="text-base font-bold text-slate-800">
                            {pmFleetSummary.upcomingExpiry.within4To6Months.total.toLocaleString()}
                          </span>
                          <span className="text-[11px] text-slate-500 ml-1">เครื่อง</span>
                          <div className="text-[11px] text-slate-400">
                            C-Arm {pmFleetSummary.upcomingExpiry.within4To6Months.cArm} · US {pmFleetSummary.upcomingExpiry.within4To6Months.ultrasound}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Cross-system CM Risk on Uncontracted Machines */}
                  <div className="pt-2">
                    <h3 className="text-xs font-bold text-slate-900">
                      วิเคราะห์งานซ่อม CM บนเครื่องที่ไม่มีสัญญา (ปี {selectedPeriodYear})
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      จับคู่ Serial Number ระหว่างเครื่องที่หมดแผน/ไม่ต่อสัญญา กับประวัติเปิดงาน CM ใน Call Center
                    </p>

                    <div className="mt-3 grid grid-cols-2 gap-4 py-2.5 border-y border-slate-100 text-xs">
                      <div>
                        <div className="text-[11px] text-slate-500">เครื่องนอกสัญญาที่มีงาน CM</div>
                        <div className="font-mono tabular-nums mt-0.5">
                          <span className="text-lg font-bold text-rose-700">
                            {fleetCrossInsights.uncontractedWithCmMachines.toLocaleString()}
                          </span>
                          <span className="text-[11px] text-slate-500 ml-1">
                            เครื่อง ({fleetCrossInsights.uncontractedCmJobs} งาน CM)
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">รายได้ซ่อม CM เครื่องนอกสัญญา</div>
                        <div className="font-mono tabular-nums mt-0.5">
                          <span className="text-lg font-bold text-slate-900">
                            {formatTHB(fleetCrossInsights.uncontractedCmRevenue)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {fleetCrossInsights.topCmMachines.length > 0 && (
                      <div className="mt-2.5 space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-600">
                          เครื่องที่มีการแจ้งซ่อม CM สูงสุด (อ้างอิง S/N)
                        </div>
                        {fleetCrossInsights.topCmMachines.map((item) => (
                          <div
                            key={`${item.machine.category}-${item.machine.sn}`}
                            className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-100/80 last:border-b-0"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-medium text-slate-800">{item.machine.hospitalName}</span>
                              <span className="text-slate-400 mx-1">·</span>
                              <span className="font-mono text-slate-500">{item.machine.sn}</span>
                              <span className="text-slate-400 mx-1">·</span>
                              <span className={item.machine.lifecycleStatus === 'warranty_not_renewed' ? 'text-rose-600 font-medium' : 'text-slate-500'}>
                                {getLifecycleLabel(item.machine.lifecycleStatus)}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-bold text-slate-800 shrink-0">
                              {item.cmCount} CM
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right 7 cols: By Region & Top Models Conversion Table */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">
                        {fleetInsightView === 'region'
                          ? 'วิเคราะห์อัตราการต่อสัญญาแยกตามภูมิภาค (By Region)'
                          : 'วิเคราะห์รุ่นเครื่องหลักในระบบและอัตราต่อสัญญา (Top 10 Models)'}
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        เรียงตามจำนวนเครื่องทั้งหมด (นับตาม S/N ไม่ซ้ำ) เพื่อช่วยวางแผนทีมขายและวิศวกรในแต่ละพื้นที่/รุ่น
                      </p>
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start sm:self-auto shrink-0">
                      <button
                        type="button"
                        onClick={() => setFleetInsightView('region')}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                          fleetInsightView === 'region'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        รายภูมิภาค ({pmFleetSummary.byRegion.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFleetInsightView('model')}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                          fleetInsightView === 'model'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        รุ่นเครื่องหลัก ({pmFleetSummary.topModels.length})
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    {fleetInsightView === 'region' ? (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="py-2 px-3">ภูมิภาค</th>
                            <th className="py-2 px-2.5 text-right">ทั้งหมด</th>
                            <th className="py-2 px-2.5 text-right">มีแผน PM</th>
                            <th className="py-2 px-2.5 text-right">หมด Warranty</th>
                            <th className="py-2 px-2.5 text-right text-indigo-700">ต่อ Contract</th>
                            <th className="py-2 px-2.5 text-right text-rose-700">ไม่ต่อสัญญา</th>
                            <th className="py-2 px-3 text-right">อัตราต่อสัญญา</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                          {pmFleetSummary.byRegion.map((r) => (
                            <tr key={r.region} className="hover:bg-slate-50/70">
                              <td className="py-2 px-3 font-sans font-semibold text-slate-800">{r.region}</td>
                              <td className="py-2 px-2.5 text-right text-slate-900 font-semibold">{r.total.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right text-emerald-700">{r.active.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right text-slate-700">{r.warrantyEnded.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right text-indigo-700 font-semibold">{r.convertedToContract.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right text-rose-700">{r.notRenewed.toLocaleString()}</td>
                              <td className="py-2 px-3 text-right">
                                <div className="inline-flex items-center justify-end gap-2">
                                  <div className="w-12 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                                    <div className="h-full bg-indigo-600" style={{ width: `${r.conversionRatePct}%` }} />
                                  </div>
                                  <span className="font-bold text-slate-800 w-11 text-right">{r.conversionRatePct}%</span>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="py-2 px-3">รุ่นเครื่อง (Model)</th>
                            <th className="py-2 px-2.5">ประเภท</th>
                            <th className="py-2 px-2.5 text-right">ทั้งหมด</th>
                            <th className="py-2 px-2.5 text-right">มีแผน PM</th>
                            <th className="py-2 px-2.5 text-right text-indigo-700">ต่อ Contract</th>
                            <th className="py-2 px-2.5 text-right text-rose-700">ไม่ต่อสัญญา</th>
                            <th className="py-2 px-3 text-right">อัตราต่อสัญญา</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                          {pmFleetSummary.topModels.map((m) => (
                            <tr key={`${m.category}-${m.model}`} className="hover:bg-slate-50/70">
                              <td className="py-2 px-3 font-sans font-semibold text-slate-800">{m.model}</td>
                              <td className="py-2 px-2.5 font-sans text-slate-500">{m.category}</td>
                              <td className="py-2 px-2.5 text-right text-slate-900 font-semibold">{m.total.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right text-emerald-700">{m.active.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right text-indigo-700 font-semibold">{m.convertedToContract.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right text-rose-700">{m.notRenewed.toLocaleString()}</td>
                              <td className="py-2 px-3 text-right">
                                <div className="inline-flex items-center justify-end gap-2">
                                  <div className="w-12 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                                    <div className="h-full bg-indigo-600" style={{ width: `${m.conversionRatePct}%` }} />
                                  </div>
                                  <span className="font-bold text-slate-800 w-11 text-right">{m.conversionRatePct}%</span>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>

              {/* 4. Interactive Serial-Number Machine Drill-Down */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      ตรวจสอบรายชื่อเครื่องราย Serial Number ({pmFleetSummary.machines.length.toLocaleString()} เครื่อง)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      เจาะลึกรายโรงพยาบาลและ Serial Number เพื่อติดตามเครื่องที่หมดแผน Warranty, ไม่ต่อสัญญา, ใกล้หมดอายุ หรือมีงาน CM
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFleetDrilldownOpen((prev) => !prev)}
                    className="self-start sm:self-auto px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <span>{fleetDrilldownOpen ? 'ซ่อนตารางรายเครื่อง' : 'เปิดตารางรายชื่อเครื่อง (S/N)'}</span>
                    {fleetDrilldownOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {fleetDrilldownOpen && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
                        {([
                          { id: 'notRenewed', label: `ไม่ต่อ Contract (${convAll.notRenewed})` },
                          { id: 'converted', label: `เปลี่ยนเป็น Contract (${convAll.convertedToContract})` },
                          { id: 'warrantyEnded', label: `หมด Warranty ทั้งหมด (${convAll.warrantyEndedTotal})` },
                          {
                            id: 'expiringSoon',
                            label: `ใกล้หมดใน 6 เดือน (${pmFleetSummary.upcomingExpiry.within3Months.total + pmFleetSummary.upcomingExpiry.within4To6Months.total})`,
                          },
                          {
                            id: 'uncontractedCM',
                            label: `นอกสัญญาที่มีงาน CM (${fleetCrossInsights.uncontractedWithCmMachines})`,
                          },
                          { id: 'all', label: `ทั้งหมด (${pmFleetSummary.machines.length})` },
                        ] as const).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              setFleetListFilter(tab.id);
                              setFleetShowAllRows(false);
                            }}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                              fleetListFilter === tab.id
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                          {(['All', 'C-Arm', 'Ultrasound'] as const).map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => {
                                setFleetCategoryFilter(cat);
                                setFleetShowAllRows(false);
                              }}
                              className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                                fleetCategoryFilter === cat
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {cat === 'All' ? 'ทุกประเภท' : cat}
                            </button>
                          ))}
                        </div>

                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={fleetSearchQuery}
                            onChange={(e) => {
                              setFleetSearchQuery(e.target.value);
                              setFleetShowAllRows(false);
                            }}
                            placeholder="ค้นหา รพ. / S/N / รุ่น..."
                            className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-blue-500 w-52"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto border border-slate-200 rounded-md">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="py-2 px-3">โรงพยาบาล</th>
                            <th className="py-2 px-2.5">Serial Number</th>
                            <th className="py-2 px-2.5">ประเภท · รุ่น</th>
                            <th className="py-2 px-2.5">ภาค</th>
                            <th className="py-2 px-2.5">สถานะวงจรสัญญา</th>
                            <th className="py-2 px-2.5">PM ล่าสุด (W / C)</th>
                            <th className="py-2 px-3 text-right">งาน CM ปี {selectedPeriodYear}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {visibleMachines.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-6 text-center text-slate-400">
                                ไม่พบข้อมูลเครื่องที่ตรงกับเงื่อนไขที่เลือก
                              </td>
                            </tr>
                          ) : (
                            visibleMachines.map((m, idx) => {
                              const cmInfo = m.normSn ? fleetCrossInsights.cmByNormSn.get(m.normSn) : undefined;
                              const statusColor =
                                m.lifecycleStatus === 'warranty_to_contract_active' || m.lifecycleStatus === 'direct_contract_active'
                                  ? 'text-indigo-700 font-semibold'
                                  : m.lifecycleStatus === 'active_warranty'
                                  ? 'text-emerald-700 font-semibold'
                                  : m.lifecycleStatus === 'warranty_not_renewed'
                                  ? 'text-rose-700 font-semibold'
                                  : 'text-slate-600 font-medium';
                              return (
                                <tr key={`${m.category}-${m.sn}-${idx}`} className="hover:bg-slate-50/70">
                                  <td className="py-2 px-3 font-medium text-slate-800">{m.hospitalName}</td>
                                  <td className="py-2 px-2.5 font-mono text-slate-700">{m.sn}</td>
                                  <td className="py-2 px-2.5 text-slate-600">
                                    <span className={m.category === 'C-Arm' ? 'text-blue-700 font-medium' : 'text-teal-700 font-medium'}>
                                      {m.category}
                                    </span>
                                    <span className="text-slate-400 mx-1">·</span>
                                    <span>{m.model}</span>
                                  </td>
                                  <td className="py-2 px-2.5 text-slate-500">{m.region}</td>
                                  <td className={`py-2 px-2.5 ${statusColor}`}>
                                    {getLifecycleLabel(m.lifecycleStatus)}
                                    {m.monthsUntilExpiry !== null && m.monthsUntilExpiry >= 0 && m.monthsUntilExpiry <= 5 && (
                                      <span className="text-amber-700 font-normal ml-1.5">
                                        (อีก {m.monthsUntilExpiry + 1} เดือน)
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2 px-2.5 font-mono tabular-nums text-[11px] text-slate-500">
                                    W: {m.lastWarrantyPmLabel || '-'} · C: {m.lastContractPmLabel || '-'}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                                    {cmInfo ? (
                                      <span className="text-rose-700 font-bold">{cmInfo.count} ครั้ง</span>
                                    ) : (
                                      <span className="text-slate-400">0</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    {filteredDrilldownMachines.length > 10 && (
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>
                          แสดง {visibleMachines.length.toLocaleString()} จาก {filteredDrilldownMachines.length.toLocaleString()} เครื่อง
                        </span>
                        <button
                          type="button"
                          onClick={() => setFleetShowAllRows((prev) => !prev)}
                          className="text-blue-600 hover:text-blue-700 font-semibold cursor-pointer"
                        >
                          {fleetShowAllRows ? 'ย่อรายการ' : `ดูทั้งหมด (${filteredDrilldownMachines.length.toLocaleString()} เครื่อง)`}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Per-sheet breakdown strip */}
              {pmFleetSummary.bySheet.length > 0 && (
                <div className="pt-4 border-t border-slate-100">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-2.5">
                    <span className="text-xs font-semibold text-slate-700">
                      จำแนกตามแผ่นงานใน PM All (จำนวนแถวรายชีต)
                    </span>
                    <span className="text-[11px] text-slate-400">
                      W = Warranty · C = Contract · เครื่องที่ย้ายจาก Warranty ไปต่อ Contract จะถูกนับไม่ซ้ำในสรุปด้านบน
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-0 lg:divide-x lg:divide-slate-200 text-xs pt-1">
                    {pmFleetSummary.bySheet.map((sheetStat, idx) => (
                      <div
                        key={sheetStat.sheetName}
                        className={`flex flex-col gap-1 ${idx > 0 ? 'lg:pl-4' : ''} ${idx < pmFleetSummary.bySheet.length - 1 ? 'lg:pr-4' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-700 truncate" title={sheetStat.sheetName}>
                            {sheetStat.sheetName}
                          </span>
                          <span className="text-[11px] font-medium text-slate-400 shrink-0">
                            {sheetStat.planGroup}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between font-mono tabular-nums text-[11px]">
                          <span className="text-slate-500">
                            มีแผน <strong className="text-emerald-700 text-xs">{sheetStat.activeMachines.toLocaleString()}</strong> / {sheetStat.totalMachines.toLocaleString()}
                          </span>
                          <span className="text-slate-400">
                            หมดแผน {sheetStat.expiredMachines.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </section>

      {/* PM PROGRESS SUMMARY */}
      <div className="bg-white rounded border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
          <CalendarDays className="w-5 h-5 text-blue-500" />
          <h2 className="font-bold text-sm text-slate-800 uppercase tracking-wider">Yearly PM Progress</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-bold text-slate-500 uppercase">C-ARM PMs</h3>
            <div className="flex items-end gap-2">
              <span className="text-3xl font-bold text-blue-600 font-mono">{yearlyPmStats.cArm.completed}</span>
              <span className="text-sm font-bold text-slate-400 font-mono mb-1">/ {yearlyPmStats.cArm.planned}</span>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-2.5 mt-1 overflow-hidden">
              <div className="bg-blue-500 h-2.5 rounded-full" style={{ width: `${yearlyPmStats.cArm.planned > 0 ? Math.min(100, (yearlyPmStats.cArm.completed / yearlyPmStats.cArm.planned) * 100) : 0}%` }}></div>
            </div>
          </div>
          
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-bold text-slate-500 uppercase">US PMs</h3>
            <div className="flex items-end gap-2">
              <span className="text-3xl font-bold text-blue-600 font-mono">{yearlyPmStats.us.completed}</span>
              <span className="text-sm font-bold text-slate-400 font-mono mb-1">/ {yearlyPmStats.us.planned}</span>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-2.5 mt-1 overflow-hidden">
              <div className="bg-blue-500 h-2.5 rounded-full" style={{ width: `${yearlyPmStats.us.planned > 0 ? Math.min(100, (yearlyPmStats.us.completed / yearlyPmStats.us.planned) * 100) : 0}%` }}></div>
            </div>
          </div>
          
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-bold text-slate-500 uppercase">Total PMs</h3>
            <div className="flex items-end gap-2">
              <span className="text-3xl font-bold text-slate-800 font-mono">{yearlyPmStats.total.completed}</span>
              <span className="text-sm font-bold text-slate-400 font-mono mb-1">/ {yearlyPmStats.total.planned}</span>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-2.5 mt-1 overflow-hidden">
              <div className="bg-slate-700 h-2.5 rounded-full" style={{ width: `${yearlyPmStats.total.planned > 0 ? Math.min(100, (yearlyPmStats.total.completed / yearlyPmStats.total.planned) * 100) : 0}%` }}></div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        
        {/* 2. OPERATIONS & SLA */}
        <section className="bg-white rounded border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
            <Briefcase className="w-5 h-5 text-blue-500" />
            <h2 className="font-bold text-sm text-slate-800 uppercase tracking-wider">Operations & SLA</h2>
          </div>
          
          <div className="grid grid-cols-3 gap-4 mb-6">
            <div className="p-3 bg-slate-50 border border-slate-100 rounded text-center">
              <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Done</p>
              <p className="text-xl font-bold text-emerald-600 font-mono mt-1">{opMetrics.done}</p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-100 rounded text-center">
              <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Active</p>
              <p className="text-xl font-bold text-orange-500 font-mono mt-1">{opMetrics.inProgress + opMetrics.pending}</p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-100 rounded text-center">
              <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">PM:CM Ratio</p>
              <p className="text-xl font-bold text-indigo-600 font-mono mt-1">
                {opMetrics.cmCount > 0 ? (opMetrics.pmCount / opMetrics.cmCount).toFixed(1) : opMetrics.pmCount}:1
              </p>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 mt-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-2.5">
              <div>
                <h3 className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-blue-500" />
                  <span>Job Volume Distribution by Engineer</span>
                </h3>
                <p className="text-[10px] text-slate-400">Team workload share and volume proportions</p>
              </div>
              <span className="text-[10px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded self-start sm:self-auto">
                {engineerDistribution.totalVolume} Assigned Jobs
              </span>
            </div>

            {/* 1. Visual Stacked 100% Progress Bar */}
            {engineerDistribution.totalVolume > 0 && (
              <div className="mb-3.5">
                <div className="h-3 w-full bg-slate-100 rounded-full flex overflow-hidden p-0.5 border border-slate-200/70 shadow-inner">
                  {engineerDistribution.engineers.map((eng, idx) => (
                    <div
                      key={idx}
                      className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-300 hover:opacity-90 relative cursor-pointer"
                      style={{ width: `${eng.percentage}%`, backgroundColor: eng.color }}
                      title={`${eng.name}: ${eng.total} jobs (${eng.percentage}%)`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 px-0.5 text-[9px] text-slate-500 font-mono">
                  {engineerDistribution.engineers.slice(0, 5).map((eng, idx) => (
                    <div key={idx} className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: eng.color }} />
                      <span className="truncate max-w-[90px]">{eng.name.split(' ')[0]}</span>
                      <span className="font-bold text-slate-700">{eng.percentage}%</span>
                    </div>
                  ))}
                  {engineerDistribution.engineers.length > 5 && (
                    <span className="text-slate-400">+{engineerDistribution.engineers.length - 5} more</span>
                  )}
                </div>
              </div>
            )}

            {/* 2. Donut Chart + Detailed Breakdown */}
            {engineerDistribution.totalVolume > 0 ? (
              <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
                {/* Small Donut / Pie Chart */}
                <div className="w-32 h-32 shrink-0 relative flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Tooltip
                        formatter={(val: any, name: any, item: any) => [
                          `${val} jobs (${item?.payload?.percentage || 0}%)`,
                          item?.payload?.name || name
                        ]}
                        contentStyle={{
                          fontSize: '11px',
                          borderRadius: '6px',
                          padding: '4px 8px',
                          border: '1px solid #e2e8f0',
                          boxShadow: '0 2px 4px rgba(0,0,0,0.05)'
                        }}
                      />
                      <Pie
                        data={engineerDistribution.engineers}
                        dataKey="total"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={30}
                        outerRadius={50}
                        paddingAngle={2}
                      >
                        {engineerDistribution.engineers.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
                    <span className="text-sm font-black font-mono text-slate-800 leading-none">
                      {engineerDistribution.totalVolume}
                    </span>
                    <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider mt-0.5">
                      Jobs
                    </span>
                  </div>
                </div>

                {/* Individual Engineer Workload Bars */}
                <div className="flex-1 w-full space-y-2 max-h-48 overflow-y-auto pr-1 custom-scrollbar">
                  {engineerDistribution.engineers.map((eng, idx) => {
                    const maxVal = Math.max(...engineerDistribution.engineers.map(e => e.total));
                    const pDone = maxVal > 0 ? (eng.done / maxVal) * 100 : 0;
                    const pActive = maxVal > 0 ? (eng.active / maxVal) * 100 : 0;
                    return (
                      <div key={idx} className="p-1.5 rounded bg-slate-50/80 border border-slate-200/60 hover:border-slate-300 transition-colors text-[11px]">
                        <div className="flex justify-between items-center mb-1">
                          <div className="flex items-center gap-1.5 truncate max-w-[150px]">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: eng.color }} />
                            <span className="font-bold text-slate-700 truncate" title={eng.name}>{eng.name}</span>
                          </div>
                          <div className="flex items-center gap-1.5 font-mono text-[10px]">
                            <span className="font-bold text-slate-800 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                              {eng.percentage}%
                            </span>
                            <span className="text-slate-500">
                              ({eng.total} jobs)
                            </span>
                          </div>
                        </div>
                        <div className="h-1.5 w-full bg-slate-200 rounded-full flex overflow-hidden">
                          <div className="h-full bg-emerald-500 rounded-l" style={{ width: `${pDone}%` }} title={`Done: ${eng.done}`} />
                          <div className="h-full bg-orange-400 rounded-r" style={{ width: `${pActive}%` }} title={`Active: ${eng.active}`} />
                        </div>
                        <div className="flex justify-between items-center mt-1 text-[9px] font-mono">
                          <span className="text-emerald-600 font-medium">Done: {eng.done}</span>
                          <span className="text-orange-500 font-medium">Active: {eng.active}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="text-center py-6 text-slate-400 text-xs">
                No active jobs assigned to engineers for this period.
              </div>
            )}
          </div>


        </section>

        {/* 3. CUSTOMER HEALTH */}
        <section className="bg-white rounded border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
            <Building2 className="w-5 h-5 text-indigo-500" />
            <h2 className="font-bold text-sm text-slate-800 uppercase tracking-wider">Customer Health</h2>
          </div>
          
          <h3 className="text-[11px] font-bold text-slate-600 uppercase mb-2">Top Hospitals by Service Frequency</h3>
          <div className="h-56 w-full text-[10px] font-mono">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={customerHealth.topHospitals} layout="vertical" margin={{ top: 0, right: 20, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="#f1f5f9" />
                <XAxis type="number" fontSize={9} tickLine={false} stroke="#94a3b8" />
                <YAxis type="category" dataKey="name" fontSize={9} tickLine={false} stroke="#94a3b8" width={120} tickFormatter={(v) => v.length > 15 ? v.substring(0, 15) + '...' : v} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '9px', marginTop: '4px' }} />
                <Bar dataKey="PM" stackId="a" fill="#3b82f6" name="Preventive (PM)" />
                <Bar dataKey="CM" stackId="a" fill="#f97316" name="Corrective (CM)" />
                <Bar dataKey="Other" stackId="a" fill="#94a3b8" name="Other" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* 4. EQUIPMENT & QUALITY */}
        <section className="bg-white rounded border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
            <Wrench className="w-5 h-5 text-rose-500" />
            <h2 className="font-bold text-sm text-slate-800 uppercase tracking-wider">Equipment & Quality</h2>
          </div>
          
          <div className="grid grid-cols-2 gap-6">
            <div>
              <h3 className="text-[11px] font-bold text-slate-600 uppercase mb-2">High-Failure Equipment (CM)</h3>
              <div className="space-y-2">
                {equipmentQuality.topFailures.map((eq, idx) => (
                  <div key={idx} className="flex justify-between items-center p-2 bg-rose-50 border border-rose-100 rounded text-[11px]">
                    <span className="text-rose-800 font-semibold truncate pr-2">{eq[0]}</span>
                    <span className="text-rose-600 font-bold font-mono">{eq[1]} <span className="text-[9px] font-normal">fails</span></span>
                  </div>
                ))}
                {equipmentQuality.topFailures.length === 0 && <div className="text-[10px] text-slate-500">No data</div>}
              </div>
            </div>

            <div>
              <h3 className="text-[11px] font-bold text-slate-600 uppercase mb-2">Most Common Problems</h3>
              <div className="space-y-2">
                {equipmentQuality.topProblems.map((prob, idx) => (
                  <div key={idx} className="flex justify-between items-center p-2 bg-slate-50 border border-slate-100 rounded text-[11px]">
                    <span className="text-slate-700 truncate pr-2" title={prob[0]}>{prob[0] || 'Unspecified'}</span>
                    <span className="text-slate-500 font-bold font-mono">{prob[1]}</span>
                  </div>
                ))}
                {equipmentQuality.topProblems.length === 0 && <div className="text-[10px] text-slate-500">No data</div>}
              </div>
            </div>
          </div>

          <div className="mt-4 p-3 bg-orange-50 border border-orange-100 rounded flex items-center justify-between">
            <div className="flex items-center gap-2 text-orange-800">
              <Package className="w-4 h-4" />
              <span className="text-[11px] font-bold uppercase tracking-wider">Spare Parts Usage</span>
            </div>
            <div className="text-lg font-bold font-mono text-orange-600">
              {equipmentQuality.partsUsed} <span className="text-[9px] font-normal text-orange-800/70">jobs required parts</span>
            </div>
          </div>
        </section>        {/* 5. JOB TYPE TREND */}
        <section className="bg-white rounded border border-slate-200 p-5 shadow-sm flex flex-col">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-indigo-500" />
              <h2 className="font-bold text-sm text-slate-800 uppercase tracking-wider">Job Type Trend</h2>
            </div>
            <div className="bg-indigo-100 text-indigo-800 text-xs font-bold px-2 py-0.5 rounded-full">
              {displayMonthYear}
            </div>
          </div>
          
          <div className="flex-1 min-h-[220px] flex flex-col justify-center">
            {jobTypeTrend.length > 0 ? (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={jobTypeTrend} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis 
                      dataKey="date" 
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      dy={10}
                    />
                    <YAxis 
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: '#64748b' }}
                    />
                    <Tooltip 
                      contentStyle={{ fontSize: '11px', borderRadius: '4px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                    />
                    <Legend 
                      verticalAlign="top"
                      align="right"
                      wrapperStyle={{ fontSize: '10px', paddingBottom: '10px' }}
                    />
                    <Line type="monotone" dataKey="PM" stroke="#8b5cf6" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                    <Line type="monotone" dataKey="CM" stroke="#f43f5e" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                    <Line type="monotone" dataKey="Other" stroke="#94a3b8" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center text-slate-400 h-full">
                <Activity className="w-10 h-10 mb-2 opacity-20" />
                <span className="text-xs">No trend data available</span>
              </div>
            )}
          </div>
        </section>
      </div>
      {/* Top 5 Hospitals CM Volume - Added by Request */}
      <div className="bg-white rounded border border-slate-200 p-4 mt-4 shadow-sm">
        <div>
          <h2 className="font-bold text-xs text-slate-800 uppercase tracking-wider">Top 5 Hospitals by CM Volume</h2>
          <p className="text-[10px] text-slate-400 mt-0.5">Hospitals with the highest number of corrective maintenance (CM) requests.</p>
        </div>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            {customerHealth.top5CMHospitals.length === 0 ? (
              <div className="text-[10px] text-slate-500">No data available.</div>
            ) : (
              customerHealth.top5CMHospitals.map((hosp, idx) => (
                <div key={idx} className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-100 rounded">
                  <div className="flex items-center gap-3 truncate pr-4">
                    <span className="flex items-center justify-center w-6 h-6 rounded-full bg-slate-200 text-slate-600 font-bold text-[10px] shrink-0">
                      {idx + 1}
                    </span>
                    <span className="text-sm font-semibold text-slate-700 truncate">{hosp.name}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-sm font-bold text-orange-600 font-mono">{hosp.CM}</span>
                    <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Tickets</span>
                  </div>
                </div>
              ))
            )}
          </div>
          
          <div className="flex flex-col justify-center items-center p-4 border border-slate-100 rounded bg-slate-50 relative overflow-hidden">
             <Activity className="w-16 h-16 text-orange-100 absolute -bottom-2 -right-2" />
             <div className="text-center z-10 relative">
               <span className="block text-4xl font-bold text-orange-600 font-mono">
                 {customerHealth.top5CMHospitals[0] ? customerHealth.top5CMHospitals[0].CM : 0}
               </span>
               <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Tickets from #1 Hospital</span>
             </div>
          </div>
        </div>
      </div>

      {/* CM STATUS OVERVIEW */}
      <div className="bg-white rounded border border-slate-200 p-4 mt-4 shadow-sm">
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
          <Wrench className="w-5 h-5 text-indigo-500" />
          <h2 className="font-bold text-sm text-slate-800 uppercase tracking-wider">CM Status Overview</h2>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 flex flex-col gap-4">
            <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-lg text-center relative overflow-hidden">
               <Wrench className="w-16 h-16 text-indigo-100/50 absolute -bottom-2 -right-2" />
               <div className="relative z-10">
                 <span className="block text-4xl font-bold text-indigo-600 font-mono">{cmStatusMetrics.total}</span>
                 <span className="text-xs uppercase font-bold text-indigo-500 tracking-wider">Total Tickets</span>
               </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-center">
                 <span className="block text-2xl font-bold text-slate-800 font-mono">{cmStatusMetrics.active}</span>
                 <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Active</span>
              </div>
              <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-lg text-center">
                 <span className="block text-2xl font-bold text-emerald-600 font-mono">{cmStatusMetrics.closed}</span>
                 <span className="text-[10px] uppercase font-bold text-emerald-500 tracking-wider">Closed</span>
              </div>
            </div>
          </div>
          <div className="lg:col-span-2">
            <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">Status Breakdown</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {Object.entries(cmStatusMetrics.byStatus).map(([status, count]) => {
                let colorClass = 'bg-slate-50 border-slate-200 text-slate-700';
                if (status === 'Pending') colorClass = 'bg-amber-50 border-amber-200 text-amber-700';
                if (status === 'In Progress Checking') colorClass = 'bg-blue-50 border-blue-200 text-blue-700';
                if (status === 'Waiting for replacement parts') colorClass = 'bg-orange-50 border-orange-200 text-orange-700';
                if (status === 'Waiting for Claim spare parts') colorClass = 'bg-purple-50 border-purple-200 text-purple-700';
                if (status === 'Submit a price offer') colorClass = 'bg-indigo-50 border-indigo-200 text-indigo-700';
                if (status === 'Submit the invoice') colorClass = 'bg-teal-50 border-teal-200 text-teal-700';
                if (status === 'Closed') colorClass = 'bg-emerald-50 border-emerald-200 text-emerald-700';
                
                return (
                  <div key={status} className={`p-3 border rounded-lg flex items-center justify-between ${colorClass}`}>
                    <span className="text-xs font-semibold truncate pr-2">{status}</span>
                    <span className="text-base font-bold font-mono">{count}</span>
                  </div>
                );
              })}
              {Object.keys(cmStatusMetrics.byStatus).length === 0 && (
                <div className="col-span-full text-xs text-slate-400 py-4 text-center">No CM Status records found.</div>
              )}
            </div>
          </div>
        </div>
        <div className="mt-6 border-t border-slate-100 pt-5">
          <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">Engineer Workload (Active CM Status)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.keys(cmStatusMetrics.activeByEngineer).length === 0 ? (
              <div className="col-span-full text-xs text-slate-400 py-2">No active jobs assigned to engineers.</div>
            ) : (
              Object.entries(cmStatusMetrics.activeByEngineer).map(([engineer, records]: [string, any]) => (
                <div key={engineer} className="bg-slate-50 border border-slate-200 rounded p-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-bold text-sm text-slate-700">{engineer}</span>
                    <span className="text-xs font-bold font-mono text-orange-600 bg-orange-100 px-2 py-0.5 rounded-full">{records.length} Active</span>
                  </div>
                  <div className="space-y-2 max-h-32 overflow-y-auto custom-scrollbar pr-1">
                    {records.map((r, i) => (
                      <div key={i} className="text-[10px] bg-white border border-slate-100 rounded p-2">
                        <div className="font-bold text-slate-800 truncate mb-0.5" title={r.hospital}>{r.hospital || 'Unknown Hospital'}</div>
                        <div className="flex justify-between items-center text-slate-500">
                           <span className="truncate pr-2" title={r.equipment}>{r.equipment || 'No equipment'}</span>
                           <span className="text-orange-500 font-semibold truncate shrink-0 max-w-[80px]" title={r.status}>{r.status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* CM ON CALL OVERVIEW */}
      <div className="bg-white rounded border border-slate-200 p-4 mt-4 mb-8 shadow-sm">
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
          <Activity className="w-5 h-5 text-rose-500" />
          <h2 className="font-bold text-sm text-slate-800 uppercase tracking-wider">CM Record Warranty Overview</h2>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 flex flex-col gap-4">
            <div className="p-4 bg-rose-50 border border-rose-100 rounded-lg text-center relative overflow-hidden">
               <Activity className="w-16 h-16 text-rose-100/50 absolute -bottom-2 -right-2" />
               <div className="relative z-10">
                 <span className="block text-4xl font-bold text-rose-600 font-mono">{cmOnCallMetrics.total}</span>
                 <span className="text-xs uppercase font-bold text-rose-500 tracking-wider">Total Tickets</span>
               </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-center">
                 <span className="block text-2xl font-bold text-slate-800 font-mono">{cmOnCallMetrics.active}</span>
                 <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Active</span>
              </div>
              <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-lg text-center">
                 <span className="block text-2xl font-bold text-emerald-600 font-mono">{cmOnCallMetrics.closed}</span>
                 <span className="text-[10px] uppercase font-bold text-emerald-500 tracking-wider">Closed</span>
              </div>
            </div>
          </div>
          <div className="lg:col-span-2">
            <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">Status Breakdown</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {Object.entries(cmOnCallMetrics.byStatus).map(([status, count]) => {
                let colorClass = 'bg-slate-50 border-slate-200 text-slate-700';
                if (status === 'Pending') colorClass = 'bg-amber-50 border-amber-200 text-amber-700';
                if (status === 'In Progress Checking') colorClass = 'bg-blue-50 border-blue-200 text-blue-700';
                if (status === 'Waiting for replacement parts') colorClass = 'bg-orange-50 border-orange-200 text-orange-700';
                if (status === 'Waiting for Claim spare parts') colorClass = 'bg-purple-50 border-purple-200 text-purple-700';
                if (status === 'Submit a price offer') colorClass = 'bg-indigo-50 border-indigo-200 text-indigo-700';
                if (status === 'Submit the invoice') colorClass = 'bg-teal-50 border-teal-200 text-teal-700';
                if (status === 'Closed') colorClass = 'bg-emerald-50 border-emerald-200 text-emerald-700';
                
                return (
                  <div key={status} className={`p-3 border rounded-lg flex items-center justify-between ${colorClass}`}>
                    <span className="text-xs font-semibold truncate pr-2">{status}</span>
                    <span className="text-base font-bold font-mono">{count}</span>
                  </div>
                );
              })}
              {Object.keys(cmOnCallMetrics.byStatus).length === 0 && (
                <div className="col-span-full text-xs text-slate-400 py-4 text-center">No CM Record Warranty records found.</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* QUOTATION OVERVIEW & MONTHLY / STATUS SUMMARY */}
      <section className="bg-white rounded border border-slate-200 p-5 mt-4 mb-8 shadow-sm space-y-5" id="dashboard-quotation-overview">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-purple-600" />
            <div>
              <h2 className="font-bold text-sm text-slate-800 uppercase tracking-wider">
                Quotation Summary Overview (ยอดรวมรายเดือน & สถานะใบเสนอราคา)
              </h2>
              <p className="text-[11px] text-slate-500">
                สรุปยอดใบเสนอราคาจากแผ่นงาน Quotations แยกตามสถานะ (ดำเนินการแล้ว / กำลังดำเนินการ / ไม่อนุมัติ) และสรุปรายเดือน
              </p>
            </div>
          </div>
          {onNavigateToTab && (
            <button
              onClick={() => onNavigateToTab('quotation-dashboard')}
              className="self-start sm:self-auto px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>ดูรายละเอียด Quotation Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Status Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-lg border border-indigo-200 bg-indigo-50/60">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider">ยอดรวมใบเสนอราคาทั้งหมด</span>
              <DollarSign className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-2xl font-black font-mono text-indigo-900 mt-1.5">
              {formatTHB(quotationMetrics.totalAmount)}
            </div>
            <div className="text-[11px] text-indigo-700 mt-1 font-medium">
              รวมทั้งหมด <strong className="font-mono">{quotationMetrics.totalCount}</strong> รายการ
            </div>
          </div>

          <div className="p-4 rounded-lg border border-emerald-200 bg-emerald-50/60">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">ดำเนินการแล้ว</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-black font-mono text-emerald-800 mt-1.5">
              {formatTHB(quotationMetrics.doneAmount)}
            </div>
            <div className="text-[11px] text-emerald-700 mt-1 flex items-center justify-between font-medium">
              <span><strong className="font-mono">{quotationMetrics.doneCount}</strong> รายการ</span>
              <span className="font-mono font-bold">
                {quotationMetrics.totalAmount > 0 ? `${Math.round((quotationMetrics.doneAmount / quotationMetrics.totalAmount) * 100)}%` : '0%'}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-lg border border-amber-200 bg-amber-50/60">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">กำลังดำเนินการ</span>
              <Clock className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-2xl font-black font-mono text-amber-800 mt-1.5">
              {formatTHB(quotationMetrics.inProgressAmount)}
            </div>
            <div className="text-[11px] text-amber-700 mt-1 flex items-center justify-between font-medium">
              <span><strong className="font-mono">{quotationMetrics.inProgressCount}</strong> รายการ</span>
              <span className="font-mono font-bold">
                {quotationMetrics.totalAmount > 0 ? `${Math.round((quotationMetrics.inProgressAmount / quotationMetrics.totalAmount) * 100)}%` : '0%'}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-lg border border-rose-200 bg-rose-50/60">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider">ไม่อนุมัติ</span>
              <XCircle className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-2xl font-black font-mono text-rose-800 mt-1.5">
              {formatTHB(quotationMetrics.rejectedAmount)}
            </div>
            <div className="text-[11px] text-rose-700 mt-1 flex items-center justify-between font-medium">
              <span><strong className="font-mono">{quotationMetrics.rejectedCount}</strong> รายการ</span>
              <span className="font-mono font-bold">
                {quotationMetrics.totalAmount > 0 ? `${Math.round((quotationMetrics.rejectedAmount / quotationMetrics.totalAmount) * 100)}%` : '0%'}
              </span>
            </div>
          </div>
        </div>

        {quotationMetrics.unspecifiedCount > 0 && (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded px-3 py-2 flex items-center justify-between">
            <span>รายการเดิมที่ยังไม่ระบุสถานะ (ช่อง K ว่าง):</span>
            <span className="font-mono font-bold">
              {quotationMetrics.unspecifiedCount} รายการ ({formatTHB(quotationMetrics.unspecifiedAmount)})
            </span>
          </div>
        )}

        {/* Monthly Breakdown Chart + Monthly Summary Table */}
        {quotationMetrics.monthlyList.length > 0 ? (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 pt-2">
            <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/40">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
                กราฟยอดใบเสนอราคารายเดือน (แยกตามสถานะ)
              </h3>
              <div className="h-64 w-full text-[11px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={quotationMetrics.monthlyList} margin={{ top: 10, right: 12, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#475569' }} />
                    <YAxis
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      tickFormatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)}
                    />
                    <Tooltip formatter={(value: any, name: any) => [formatTHB(Number(value) || 0), name]} />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Bar dataKey="doneAmount" name="ดำเนินการแล้ว" stackId="q" fill="#10b981" />
                    <Bar dataKey="inProgressAmount" name="กำลังดำเนินการ" stackId="q" fill="#f59e0b" />
                    <Bar dataKey="rejectedAmount" name="ไม่อนุมัติ" stackId="q" fill="#f43f5e" />
                    {quotationMetrics.unspecifiedCount > 0 && (
                      <Bar dataKey="unspecifiedAmount" name="ยังไม่ระบุ" stackId="q" fill="#94a3b8" />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  ตารางสรุปยอดใบเสนอราคาแต่ละเดือน
                </h3>
              </div>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100/80 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">เดือน</th>
                      <th className="py-2 px-3 text-center">จำนวน</th>
                      <th className="py-2 px-3 text-right text-emerald-700">ดำเนินการแล้ว</th>
                      <th className="py-2 px-3 text-right text-amber-700">กำลังดำเนินการ</th>
                      <th className="py-2 px-3 text-right text-rose-700">ไม่อนุมัติ</th>
                      <th className="py-2 px-3 text-right font-bold">ยอดรวม</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {quotationMetrics.monthlyList.map(m => (
                      <tr key={m.month} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono font-bold text-slate-800 whitespace-nowrap">{m.month}</td>
                        <td className="py-2 px-3 text-center font-mono">{m.totalCount}</td>
                        <td className="py-2 px-3 text-right font-mono text-emerald-700 whitespace-nowrap">
                          {formatTHB(m.doneAmount)}
                          <span className="text-[10px] text-slate-400 ml-1">({m.doneCount})</span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-amber-700 whitespace-nowrap">
                          {formatTHB(m.inProgressAmount)}
                          <span className="text-[10px] text-slate-400 ml-1">({m.inProgressCount})</span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-rose-700 whitespace-nowrap">
                          {formatTHB(m.rejectedAmount)}
                          <span className="text-[10px] text-slate-400 ml-1">({m.rejectedCount})</span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {formatTHB(m.totalAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold">
                    <tr>
                      <td className="py-2 px-3 text-slate-800">รวมทั้งหมด</td>
                      <td className="py-2 px-3 text-center font-mono">{quotationMetrics.totalCount}</td>
                      <td className="py-2 px-3 text-right font-mono text-emerald-700 whitespace-nowrap">{formatTHB(quotationMetrics.doneAmount)}</td>
                      <td className="py-2 px-3 text-right font-mono text-amber-700 whitespace-nowrap">{formatTHB(quotationMetrics.inProgressAmount)}</td>
                      <td className="py-2 px-3 text-right font-mono text-rose-700 whitespace-nowrap">{formatTHB(quotationMetrics.rejectedAmount)}</td>
                      <td className="py-2 px-3 text-right font-mono text-indigo-800 whitespace-nowrap">{formatTHB(quotationMetrics.totalAmount)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
            ยังไม่มีข้อมูลใบเสนอราคาในแผ่นงาน Quotations
          </div>
        )}
      </section>
    </div>
  );
}