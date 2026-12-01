import React, { useState, useEffect, useRef } from 'react';
import { PMScheduleItem, SystemSettings, ServiceJob } from '../types';
import { fetchPMScheduleRecords, fetchYearlyJobs } from '../sheetsService';
import { RefreshCw, CalendarDays, AlertCircle, FileSpreadsheet, Search, Loader2, List, Calendar as CalendarIcon, X, ChevronDown, MapPin } from 'lucide-react';
import PMCalendarView from './PMCalendarView';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

interface PMScheduleViewProps {
  settings: SystemSettings;
  accessToken: string | null;
  yearlyJobs?: ServiceJob[];
  onRefreshYearlyJobs?: () => Promise<void> | void;
  onOpenPMJob?: (hospitalName: string, model: string, sn: string, pmCycle: string, iteration: string, totalPMs?: string, product?: string) => void;
  onNavigateToMap?: () => void;
}

export default function PMScheduleView({ settings, accessToken, onOpenPMJob, yearlyJobs, onRefreshYearlyJobs, onNavigateToMap }: PMScheduleViewProps) {
  const targetSpreadsheetId = settings.pmSpreadsheetId || settings.spreadsheetId;
  const [records, setRecords] = useState<PMScheduleItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [displayMode, setDisplayMode] = useState<'list' | 'calendar'>('list');
  const [error, setError] = useState<string | null>(null);

  const currentDate = new Date();
  const currentYear = currentDate.getFullYear().toString();
  const currentMonth = currentDate.toLocaleString('en-US', { month: 'short' });

  const [filterYear, setFilterYear] = useState<string>(currentYear);
  const [filterMonth, setFilterMonth] = useState<string>(currentMonth);
  const [filterEquipment, setFilterEquipment] = useState<string>('All');
  const [filterContract, setFilterContract] = useState<string>('All');
  const [filterRegion, setFilterRegion] = useState<string>('All');
  const [searchHospital, setSearchHospital] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  
  

  const loadRecords = async () => {
    if (!targetSpreadsheetId || !accessToken) return;
    setIsLoading(true);
    setError(null);
    try {
      const [scheduleData] = await Promise.all([
        fetchPMScheduleRecords(targetSpreadsheetId, accessToken),
        onRefreshYearlyJobs ? Promise.resolve(onRefreshYearlyJobs()).catch(() => undefined) : Promise.resolve()
      ]);
      setRecords(scheduleData);
    } catch (err: any) {
      if (err.message && err.message.includes('401')) { setError('Session expired. Please sign out and sign in again.'); } else { setError(err.message || 'Failed to load PM schedules.'); }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRecords();
  }, [settings.spreadsheetId, settings.pmSpreadsheetId, accessToken]);

  const uniqueHospitals = Array.from(new Set(records.map(r => r.hospitalName))).filter(Boolean).sort() as string[];
  const filteredHospitals = uniqueHospitals.filter(h => h.toLowerCase().includes(searchHospital.toLowerCase()));
  const uniqueYears = Array.from(new Set(records.map(r => r.year))).filter(Boolean).sort();
  const uniqueContracts = Array.from(new Set(records.map(r => r.warrantyType))).filter(Boolean).sort();
  const uniqueRegions = Array.from(new Set(records.map(r => r.region))).filter(Boolean).sort();
  const monthsOrder = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const parsePmCycle = (raw?: string): { month: string; year: string } | null => {
    const s = String(raw || '').trim();
    if (!s) return null;

    // Excel / Google Sheets serial date number (e.g. 46327 -> 2026-11-01)
    if (/^\d{5}$/.test(s)) {
      const serial = parseInt(s, 10);
      if (serial > 40000 && serial < 70000) {
        const d = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
        return { month: monthsOrder[d.getUTCMonth()], year: String(d.getUTCFullYear()) };
      }
    }

    // MM/YYYY or M/YYYY (tolerate trailing typo digits like 08/20262)
    const m1 = s.match(/^(\d{1,2})[\/\-](20\d{2})\d*$/);
    if (m1) {
      const mo = parseInt(m1[1], 10);
      if (mo >= 1 && mo <= 12) return { month: monthsOrder[mo - 1], year: m1[2] };
    }

    // MM/YY or M/YY
    const m2 = s.match(/^(\d{1,2})[\/\-](\d{2})$/);
    if (m2) {
      const mo = parseInt(m2[1], 10);
      if (mo >= 1 && mo <= 12) return { month: monthsOrder[mo - 1], year: `20${m2[2]}` };
    }

    // MMM/YYYY or MMM YYYY (e.g. Nov/2026, Sep/2026)
    const m3 = s.match(/^([a-zA-Z]{3,9})[\/\-\s]+(20\d{2}|\d{2})$/);
    if (m3) {
      const prefix = m3[1].slice(0, 3).toLowerCase();
      const idx = monthsOrder.findIndex(x => x.toLowerCase() === prefix);
      if (idx !== -1) {
        const y = m3[2].length === 2 ? `20${m3[2]}` : m3[2];
        return { month: monthsOrder[idx], year: y };
      }
    }

    // YYYY-MM or YYYY-MM-DD
    const m4 = s.match(/^(20\d{2})-(\d{1,2})(?:-\d{1,2})?$/);
    if (m4) {
      const mo = parseInt(m4[2], 10);
      if (mo >= 1 && mo <= 12) return { month: monthsOrder[mo - 1], year: m4[1] };
    }

    return null;
  };

  const normalizeHospitalName = (name?: string): string =>
    String(name || '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\b\d{2,}-\d+[\d\-/]*\b/g, ' ')
      .replace(/hospital|โรงพยาบาล/gi, ' ')
      .replace(/r(?=[knt])/g, '')
      .replace(/[^a-z0-9ก-๙]/g, '');

  const isHospitalMatch = (jobHosp?: string, schedHosp?: string): boolean => {
    const a = normalizeHospitalName(jobHosp);
    const b = normalizeHospitalName(schedHosp);
    if (!a || !b) return false;
    return a === b || a.includes(b) || b.includes(a);
  };

  const isSnMatch = (jobSn?: string, schedSn?: string): boolean => {
    const a = String(jobSn || '').replace(/\s+/g, '').toLowerCase();
    const b = String(schedSn || '').replace(/\s+/g, '').toLowerCase();
    if (!a || !b) return false;
    if (a === b) return true;
    const tailA = a.split('/').pop() || '';
    const tailB = b.split('/').pop() || '';
    return (tailA.length >= 4 && tailA === b) || (tailB.length >= 4 && tailB === a);
  };

  const isJobOpened = (r: PMScheduleItem) => {
    if (!yearlyJobs || yearlyJobs.length === 0) return false;

    return yearlyJobs.some(job => {
      if ((job.jobStatus || '').toLowerCase().includes('cancel')) return false;

      const rawType = (job.jobType || '').trim().toUpperCase();
      if (!rawType.includes('PM') && rawType !== 'IB') return false;

      const hasJobSn = Boolean(job.serialNumber && job.serialNumber.trim() && job.serialNumber.trim() !== '-');
      const hasSchedSn = Boolean(r.sn && r.sn.trim() && r.sn.trim() !== '-');
      if (hasJobSn && hasSchedSn) {
        if (!isSnMatch(job.serialNumber, r.sn)) return false;
      } else if (!isHospitalMatch(job.hospitalName, r.hospitalName)) {
        return false;
      }

      if (!isHospitalMatch(job.hospitalName, r.hospitalName)) return false;

      const parsedCycle = parsePmCycle(job.pmCycle);
      if (parsedCycle && parsedCycle.month === r.month && parsedCycle.year === r.year) {
        return true;
      }

      // Also match when PM iteration (from Job Type like "PM 6/6" or job.pmTimesTotal) matches within the same year
      const iterSource = job.pmTimesTotal || job.jobType || '';
      const iterMatch = String(iterSource).match(/(\d+)\s*\/\s*(\d+)/);
      if (iterMatch && parsedCycle && parsedCycle.year === r.year) {
        const jobIter = parseInt(iterMatch[1], 10);
        const schedIter = parseInt(String(r.iteration || '').trim(), 10);
        if (!isNaN(jobIter) && !isNaN(schedIter) && jobIter === schedIter) {
          return true;
        }
      }

      return false;
    });
  };

  const scheduledBaseRecords = React.useMemo(() => {
    return records.filter(r => {
      if (filterYear !== 'All' && r.year !== filterYear) return false;
      if (filterMonth !== 'All' && r.month !== filterMonth) return false;
      if (filterEquipment !== 'All') {
        if (filterEquipment === 'C-Arm' && r.equipmentCategory !== 'C-Arm') return false;
        if (filterEquipment === 'Ultrasound' && r.equipmentCategory !== 'Ultrasound') return false;
      }
      if (filterContract !== 'All' && r.warrantyType !== filterContract) return false;
      if (filterRegion !== 'All' && r.region !== filterRegion) return false;
      if (searchHospital && !r.hospitalName.toLowerCase().includes(searchHospital.toLowerCase())) return false;
      return true;
    });
  }, [records, filterYear, filterMonth, filterEquipment, filterContract, filterRegion, searchHospital]);

  const filteredRecords = scheduledBaseRecords.filter(r => !isJobOpened(r));

  
  const hospitalProgress = React.useMemo(() => {
    const baseRecords = records.filter(r => {
      if (filterYear !== 'All' && r.year !== filterYear) return false;
      if (filterMonth !== 'All' && r.month !== filterMonth) return false;
      if (filterEquipment !== 'All') {
        if (filterEquipment === 'C-Arm' && r.equipmentCategory !== 'C-Arm') return false;
        if (filterEquipment === 'Ultrasound' && r.equipmentCategory !== 'Ultrasound') return false;
      }
      if (filterContract !== 'All' && r.warrantyType !== filterContract) return false;
      if (filterRegion !== 'All' && r.region !== filterRegion) return false;
      if (searchHospital && !r.hospitalName.toLowerCase().includes(searchHospital.toLowerCase())) return false;
      return true;
    });

    const progressMap: Record<string, { hospital: string, total: number, completed: number }> = {};
    baseRecords.forEach(r => {
      const h = r.hospitalName || 'Unknown';
      if (!progressMap[h]) {
        progressMap[h] = { hospital: h, total: 0, completed: 0 };
      }
      progressMap[h].total++;
      
      const opened = isJobOpened(r);

      if (opened) {
        progressMap[h].completed++;
      }
    });

    return Object.values(progressMap).sort((a, b) => {
        if (b.total !== a.total) return b.total - a.total;
        return (b.completed / b.total) - (a.completed / a.total);
    });
  }, [records, yearlyJobs, filterYear, filterMonth, filterEquipment, filterContract, filterRegion, searchHospital]);

  const chartData = React.useMemo(() => {
    const recordsForChart = records.filter(r => {
      if (filterYear !== 'All' && r.year !== filterYear) return false;
      if (filterEquipment !== 'All') {
        if (filterEquipment === 'C-Arm' && r.equipmentCategory !== 'C-Arm') return false;
        if (filterEquipment === 'Ultrasound' && r.equipmentCategory !== 'Ultrasound') return false;
      }
      if (filterContract !== 'All' && r.warrantyType !== filterContract) return false;
      if (filterRegion !== 'All' && r.region !== filterRegion) return false;
      if (searchHospital && !r.hospitalName.toLowerCase().includes(searchHospital.toLowerCase())) return false;

      // Hide opened PMs from chart to show true remaining PMs across all 12 months
      if (isJobOpened(r)) return false;

      return true;
    });

    return monthsOrder.map(month => {
      const monthRecords = recordsForChart.filter(r => r.month === month);
      return {
        name: month,
        'C-Arm': monthRecords.filter(r => r.equipmentCategory === 'C-Arm').length,
        'Ultrasound': monthRecords.filter(r => r.equipmentCategory === 'Ultrasound').length,
      };
    });
  }, [records, yearlyJobs, filterYear, filterEquipment, filterContract, filterRegion, searchHospital]);

  return (
    <div className="flex flex-col h-full bg-slate-50 relative rounded-lg border border-slate-200 overflow-hidden shadow-sm">
      <div className="bg-white border-b border-slate-200 px-2 sm:px-4 py-2 sm:py-3 flex items-center justify-between sticky top-0 z-10 shrink-0">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <div className="bg-blue-100 p-1.5 rounded">
              <CalendarDays className="w-5 h-5 text-blue-700" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-800 leading-tight">PM Schedule</h2>
              <p className="text-xs text-slate-500 font-medium">Monthly Maintenance Planning</p>
            </div>
          </div>
          
          <div className="hidden sm:flex bg-slate-100 rounded-lg p-0.5 border border-slate-200">
            <button
              onClick={() => setDisplayMode('list')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${displayMode === 'list' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              <List className="w-3.5 h-3.5" />
              <span>List View</span>
            </button>
            <button
              onClick={() => setDisplayMode('calendar')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${displayMode === 'calendar' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              <span>Calendar View</span>
            </button>
            {onNavigateToMap && (
              <button
                onClick={onNavigateToMap}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-colors text-slate-600 hover:text-blue-700 hover:bg-white"
                title="เปิดดูตำแหน่งเครื่องบนแผนที่ประเทศไทยแยกตามภาค"
              >
                <MapPin className="w-3.5 h-3.5 text-rose-500" />
                <span>Hospital Map</span>
              </button>
            )}
          </div>
        </div>
        <button 
          onClick={loadRecords} 
          disabled={isLoading || !accessToken}
          className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors disabled:opacity-50"
          title="Refresh Data"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="bg-white border-b border-slate-200 px-2 sm:px-4 py-2 sm:py-3 flex flex-wrap items-center gap-4 shrink-0">
        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">Year</label>
          <select 
            value={filterYear} 
            onChange={e => setFilterYear(e.target.value)}
            className="px-2 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs text-slate-700 w-24"
          >
            <option value="All">All Years</option>
            {uniqueYears.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">Month</label>
          <select 
            value={filterMonth} 
            onChange={e => setFilterMonth(e.target.value)}
            className="px-2 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs text-slate-700 w-28"
          >
            <option value="All">All Months</option>
            {monthsOrder.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">Equipment Type</label>
          <select 
            value={filterEquipment} 
            onChange={e => setFilterEquipment(e.target.value)}
            className="px-2 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs text-slate-700 w-32"
          >
            <option value="All">All Types</option>
            <option value="C-Arm">C-Arm</option>
            <option value="Ultrasound">Ultrasound</option>
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">Region</label>
          <select 
            value={filterRegion} 
            onChange={e => setFilterRegion(e.target.value)}
            className="px-2 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs text-slate-700 w-32"
          >
            <option value="All">All Regions</option>
            {uniqueRegions.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        
        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">Contract Type</label>
          <select 
            value={filterContract} 
            onChange={e => setFilterContract(e.target.value)}
            className="px-2 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs text-slate-700 w-40"
          >
            <option value="All">All Contracts</option>
            {uniqueContracts.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        <div className="flex-1 min-w-[200px] relative" ref={dropdownRef}>
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">Search Hospital</label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 z-10" />
            <input 
              type="text" 
              placeholder="Search or select hospital..." 
              value={searchHospital}
              onChange={e => {
                setSearchHospital(e.target.value);
                setIsDropdownOpen(true);
              }}
              onFocus={() => setIsDropdownOpen(true)}
              className="w-full pl-8 pr-8 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs text-slate-700 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-shadow"
            />
            {searchHospital ? (
              <button 
                onClick={() => { setSearchHospital(''); setIsDropdownOpen(false); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-200 transition-colors z-10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <div className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                <ChevronDown className="w-3.5 h-3.5" />
              </div>
            )}
          </div>
          
          {isDropdownOpen && (
            <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-md shadow-lg max-h-60 overflow-y-auto py-1">
              {filteredHospitals.length === 0 ? (
                <div className="p-3 text-xs text-slate-500 text-center italic">No hospitals found</div>
              ) : (
                filteredHospitals.map(h => (
                  <div 
                    key={h}
                    className={`px-3 py-2 text-xs cursor-pointer transition-colors ${searchHospital === h ? 'bg-blue-50 text-blue-700 font-medium' : 'text-slate-700 hover:bg-slate-50'}`}
                    onClick={() => {
                      setSearchHospital(h);
                      setIsDropdownOpen(false);
                    }}
                  >
                    {h}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-4 p-3 bg-rose-50 border border-rose-200 text-rose-600 rounded text-sm flex items-start gap-2 shrink-0">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex-1 overflow-auto p-4">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center h-40">
            <Loader2 className="w-8 h-8 animate-spin text-blue-500 mb-4" />
            <p className="text-sm text-slate-500 font-medium">Extracting PM schedules from sheets...</p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 shrink-0">
              {(() => {
                const isWarranty = (r: PMScheduleItem) =>
                  r.sheetName === 'IIS All PM C-Arm' || r.sheetName === 'IIS All PM Ultrasound';
                const isContract = (r: PMScheduleItem) =>
                  r.sheetName === 'PM Contract C-Arm' || r.sheetName === 'PM Contract Ultrasound';

                const totalAll = scheduledBaseRecords.length;
                const remAll = filteredRecords.length;
                const doneAll = Math.max(0, totalAll - remAll);
                const pctAll = totalAll > 0 ? Math.round((doneAll / totalAll) * 100) : 0;

                const totalWarranty = scheduledBaseRecords.filter(isWarranty).length;
                const remWarranty = filteredRecords.filter(isWarranty).length;
                const doneWarranty = Math.max(0, totalWarranty - remWarranty);

                const totalContract = scheduledBaseRecords.filter(isContract).length;
                const remContract = filteredRecords.filter(isContract).length;
                const doneContract = Math.max(0, totalContract - remContract);

                return (
                  <div className="bg-white border border-slate-200 rounded p-4 shadow-sm">
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Total PM (คงเหลือ / ทั้งหมด)</p>
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">{pctAll}% Done</span>
                    </div>
                    <div className="flex items-end gap-2">
                      <span className="text-3xl font-bold text-blue-700 leading-none">{remAll}</span>
                      <span className="text-base font-bold text-slate-400 leading-none mb-0.5">/ {totalAll}</span>
                      <span className="text-xs font-semibold text-slate-400 mb-0.5">Machines</span>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full transition-all" style={{ width: `${pctAll}%` }} />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      คงเหลือ <strong className="text-blue-700">{remAll}</strong> • ทำแล้ว <strong className="text-emerald-700">{doneAll}</strong> จากทั้งหมด <strong>{totalAll}</strong> เครื่อง
                    </p>
                    <div className="grid grid-cols-2 gap-2 mt-2.5 pt-2.5 border-t border-slate-100">
                      <div className="bg-amber-50/70 border border-amber-200/80 rounded px-2.5 py-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Warranty</div>
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <span className="text-base font-bold text-amber-700 leading-none">{remWarranty}</span>
                          <span className="text-xs font-semibold text-slate-400">/ {totalWarranty}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          ทำแล้ว <strong className="text-emerald-700">{doneWarranty}</strong>
                        </div>
                      </div>
                      <div className="bg-violet-50/70 border border-violet-200/80 rounded px-2.5 py-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-violet-800">Contract</div>
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <span className="text-base font-bold text-violet-700 leading-none">{remContract}</span>
                          <span className="text-xs font-semibold text-slate-400">/ {totalContract}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          ทำแล้ว <strong className="text-emerald-700">{doneContract}</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
              {(() => {
                const totalCArm = scheduledBaseRecords.filter(r => r.equipmentCategory === 'C-Arm').length;
                const remCArm = filteredRecords.filter(r => r.equipmentCategory === 'C-Arm').length;
                const doneCArm = Math.max(0, totalCArm - remCArm);
                const pctCArm = totalCArm > 0 ? Math.round((doneCArm / totalCArm) * 100) : 0;

                const totalCArmWarranty = scheduledBaseRecords.filter(r => r.sheetName === 'IIS All PM C-Arm').length;
                const remCArmWarranty = filteredRecords.filter(r => r.sheetName === 'IIS All PM C-Arm').length;
                const doneCArmWarranty = Math.max(0, totalCArmWarranty - remCArmWarranty);

                const totalCArmContract = scheduledBaseRecords.filter(r => r.sheetName === 'PM Contract C-Arm').length;
                const remCArmContract = filteredRecords.filter(r => r.sheetName === 'PM Contract C-Arm').length;
                const doneCArmContract = Math.max(0, totalCArmContract - remCArmContract);

                return (
                  <div className="bg-white border border-slate-200 rounded p-4 shadow-sm">
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">C-Arm (คงเหลือ / ทั้งหมด)</p>
                      <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">{pctCArm}% Done</span>
                    </div>
                    <div className="flex items-end gap-2">
                      <span className="text-3xl font-bold text-indigo-700 leading-none">{remCArm}</span>
                      <span className="text-base font-bold text-slate-400 leading-none mb-0.5">/ {totalCArm}</span>
                      <span className="text-xs font-semibold text-slate-400 mb-0.5">Machines</span>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-indigo-600 rounded-full transition-all" style={{ width: `${pctCArm}%` }} />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      คงเหลือ <strong className="text-indigo-700">{remCArm}</strong> • ทำแล้ว <strong className="text-emerald-700">{doneCArm}</strong> จากทั้งหมด <strong>{totalCArm}</strong> เครื่อง
                    </p>
                    <div className="grid grid-cols-2 gap-2 mt-2.5 pt-2.5 border-t border-slate-100">
                      <div className="bg-amber-50/70 border border-amber-200/80 rounded px-2.5 py-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Warranty</div>
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <span className="text-base font-bold text-amber-700 leading-none">{remCArmWarranty}</span>
                          <span className="text-xs font-semibold text-slate-400">/ {totalCArmWarranty}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          ทำแล้ว <strong className="text-emerald-700">{doneCArmWarranty}</strong>
                        </div>
                      </div>
                      <div className="bg-violet-50/70 border border-violet-200/80 rounded px-2.5 py-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-violet-800">Contract</div>
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <span className="text-base font-bold text-violet-700 leading-none">{remCArmContract}</span>
                          <span className="text-xs font-semibold text-slate-400">/ {totalCArmContract}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          ทำแล้ว <strong className="text-emerald-700">{doneCArmContract}</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
              {(() => {
                const totalUS = scheduledBaseRecords.filter(r => r.equipmentCategory === 'Ultrasound').length;
                const remUS = filteredRecords.filter(r => r.equipmentCategory === 'Ultrasound').length;
                const doneUS = Math.max(0, totalUS - remUS);
                const pctUS = totalUS > 0 ? Math.round((doneUS / totalUS) * 100) : 0;

                const totalUSWarranty = scheduledBaseRecords.filter(r => r.sheetName === 'IIS All PM Ultrasound').length;
                const remUSWarranty = filteredRecords.filter(r => r.sheetName === 'IIS All PM Ultrasound').length;
                const doneUSWarranty = Math.max(0, totalUSWarranty - remUSWarranty);

                const totalUSContract = scheduledBaseRecords.filter(r => r.sheetName === 'PM Contract Ultrasound').length;
                const remUSContract = filteredRecords.filter(r => r.sheetName === 'PM Contract Ultrasound').length;
                const doneUSContract = Math.max(0, totalUSContract - remUSContract);

                return (
                  <div className="bg-white border border-slate-200 rounded p-4 shadow-sm">
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Ultrasound (คงเหลือ / ทั้งหมด)</p>
                      <span className="text-[10px] font-bold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded">{pctUS}% Done</span>
                    </div>
                    <div className="flex items-end gap-2">
                      <span className="text-3xl font-bold text-teal-700 leading-none">{remUS}</span>
                      <span className="text-base font-bold text-slate-400 leading-none mb-0.5">/ {totalUS}</span>
                      <span className="text-xs font-semibold text-slate-400 mb-0.5">Machines</span>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-teal-600 rounded-full transition-all" style={{ width: `${pctUS}%` }} />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      คงเหลือ <strong className="text-teal-700">{remUS}</strong> • ทำแล้ว <strong className="text-emerald-700">{doneUS}</strong> จากทั้งหมด <strong>{totalUS}</strong> เครื่อง
                    </p>
                    <div className="grid grid-cols-2 gap-2 mt-2.5 pt-2.5 border-t border-slate-100">
                      <div className="bg-amber-50/70 border border-amber-200/80 rounded px-2.5 py-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Warranty</div>
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <span className="text-base font-bold text-amber-700 leading-none">{remUSWarranty}</span>
                          <span className="text-xs font-semibold text-slate-400">/ {totalUSWarranty}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          ทำแล้ว <strong className="text-emerald-700">{doneUSWarranty}</strong>
                        </div>
                      </div>
                      <div className="bg-violet-50/70 border border-violet-200/80 rounded px-2.5 py-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-violet-800">Contract</div>
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <span className="text-base font-bold text-violet-700 leading-none">{remUSContract}</span>
                          <span className="text-xs font-semibold text-slate-400">/ {totalUSContract}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          ทำแล้ว <strong className="text-emerald-700">{doneUSContract}</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 shrink-0">
              <div className="bg-white border border-slate-200 rounded p-4 shadow-sm h-72 flex flex-col">
                <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider mb-4 shrink-0">Monthly PM Distribution (Remaining)</p>
                <div className="flex-1 min-h-[200px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                      <Tooltip 
                        contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)', fontSize: '12px' }}
                        cursor={{ fill: '#f1f5f9' }}
                      />
                      <Legend iconType="circle" wrapperStyle={{ fontSize: '10px', paddingTop: '10px' }} />
                      <Bar dataKey="C-Arm" stackId="a" fill="#4338ca" radius={[0, 0, 0, 0]} maxBarSize={40} />
                      <Bar dataKey="Ultrasound" stackId="a" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded p-4 shadow-sm h-72 flex flex-col">
                <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider mb-4 shrink-0">Hospital PM Progress</p>
                <div className="flex-1 overflow-y-auto pr-2 space-y-4">
                  {hospitalProgress.map((hp: any) => (
                    <div key={hp.hospital}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-bold text-slate-700 truncate mr-2" title={hp.hospital}>{hp.hospital}</span>
                        <span className="font-semibold text-slate-500 whitespace-nowrap">{hp.completed} / {hp.total} ({(hp.completed / hp.total * 100).toFixed(0)}%)</span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div 
                           className={`h-full rounded-full ${hp.completed === hp.total ? 'bg-emerald-500' : 'bg-blue-500'}`}
                           style={{ width: `${Math.max(0, Math.min(100, (hp.completed / hp.total) * 100))}%` }}
                        ></div>
                      </div>
                    </div>
                  ))}
                  {hospitalProgress.length === 0 && (
                     <div className="text-xs text-slate-400 h-full flex items-center justify-center">No data available</div>
                  )}
                </div>
              </div>
            </div>

            {filteredRecords.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 bg-white border border-slate-200 border-dashed rounded-lg text-slate-400">
                <FileSpreadsheet className="w-10 h-10 mb-3 opacity-20" />
                <p className="text-sm font-medium">No remaining PM records found for the selected filters.</p>
              </div>
            ) : displayMode === 'list' ? (
            <div className="bg-white border border-slate-200 rounded shadow-sm overflow-hidden flex-1 flex flex-col min-h-[300px]">
              <div className="overflow-x-auto flex-1">
                <table className="w-full text-left border-collapse whitespace-nowrap">
                  <thead className="sticky top-0 z-20 bg-slate-50">
                    <tr className="border-b border-slate-200 text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                      <th className="px-2 sm:px-4 py-2 sm:py-3">Month-Year</th>
                      <th className="px-2 sm:px-4 py-2 sm:py-3">Hospital</th>
                      <th className="px-2 sm:px-4 py-2 sm:py-3">SN / Model</th>
                      <th className="px-2 sm:px-4 py-2 sm:py-3 text-center hidden sm:table-cell">Iteration</th>
                      <th className="px-2 sm:px-4 py-2 sm:py-3 hidden lg:table-cell">Region</th>
                      <th className="px-2 sm:px-4 py-2 sm:py-3 hidden md:table-cell">Contract Info</th>
                      <th className="px-2 sm:px-4 py-2 sm:py-3 hidden xl:table-cell">Warranty Info</th>
                      <th className="px-2 sm:px-4 py-2 sm:py-3 hidden xl:table-cell">Source Sheet</th>
                      <th className="px-2 sm:px-4 py-2 sm:py-3 text-center sticky right-0 bg-slate-50 shadow-[-4px_0_10px_rgba(0,0,0,0.05)] z-20">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredRecords.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50 transition-colors group">
                        <td className="px-2 sm:px-4 py-2 sm:py-3">
                          <div className="font-semibold text-slate-700">{r.month} {r.year}</div>
                        </td>
                        <td className="px-2 sm:px-4 py-2 sm:py-3 font-bold text-slate-800">
                          {r.hospitalName}
                        </td>
                        <td className="px-2 sm:px-4 py-2 sm:py-3">
                          <div className="text-blue-700 font-medium">{r.sn}</div>
                          <div className="text-slate-500 text-[10px]">{r.model}</div>
                        </td>
                        <td className="px-2 sm:px-4 py-2 sm:py-3 text-center hidden sm:table-cell">
                          <span className="inline-flex items-center justify-center min-w-[24px] px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 font-bold text-[10px]">
                            {r.iteration}{r.pmTimesTotal ? ` / ${r.pmTimesTotal}` : ''}
                          </span>
                        </td>
                        <td className="px-2 sm:px-4 py-2 sm:py-3 hidden lg:table-cell">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                            {r.region || '-'}
                          </span>
                        </td>
                        <td className="px-2 sm:px-4 py-2 sm:py-3 hidden md:table-cell">
                          <div className="font-semibold text-slate-700 truncate max-w-[200px]" title={r.warrantyType}>{r.warrantyType || '-'}</div>
                          <div className="text-slate-500 text-[10px] truncate max-w-[200px]" title={r.paymentCondition}>{r.paymentCondition || '-'}</div>
                        </td>
                        <td className="px-2 sm:px-4 py-2 sm:py-3 hidden xl:table-cell">
                          <div className="font-semibold text-slate-700 truncate max-w-[200px]" title={r.warrantyPeriod}>{r.warrantyPeriod || '-'}</div>
                          <div className="text-slate-500 text-[10px] truncate max-w-[200px]" title={r.warrantyExpiry}>{r.warrantyExpiry || '-'}</div>
                        </td>
                        <td className="px-2 sm:px-4 py-2 sm:py-3 text-slate-400 text-[10px] hidden xl:table-cell">
                          {r.sheetName}
                        </td>
                        <td className="px-2 sm:px-4 py-2 sm:py-3 text-center sticky right-0 bg-white shadow-[-4px_0_10px_rgba(0,0,0,0.05)] group-hover:bg-slate-50 transition-colors z-10">
                          <button
                              onClick={() => {
                                if (!onOpenPMJob) return;
                                const monthNumMap: Record<string, string> = {
                                  'Jan': '01', 'Feb': '02', 'Mar': '03', 'Apr': '04', 'May': '05', 'Jun': '06',
                                  'Jul': '07', 'Aug': '08', 'Sep': '09', 'Oct': '10', 'Nov': '11', 'Dec': '12'
                                };
                                const rMonthNum = monthNumMap[r.month] || '01';
                                const expectedPmCycle = `${rMonthNum}/${r.year}`;
                                
                                let product = "";
                                if (r.sheetName.includes('C-Arm') || r.equipmentCategory === 'C-Arm') product = "C-ARM";
                                else if (r.sheetName.includes('Ultrasound') || r.equipmentCategory === 'Ultrasound') product = "US";
                                
                                onOpenPMJob(r.hospitalName, r.model, r.sn, expectedPmCycle, r.iteration, r.pmTimesTotal, product);
                              }}
                              className="px-2.5 py-1 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white rounded border border-blue-200 transition-colors text-[10px] font-bold shadow-3xs"
                              title="Open PM Job"
                            >ตรวจเช็ค PM</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <PMCalendarView 
               records={filteredRecords} 
               monthsOrder={monthsOrder}
               filterYear={filterYear}
               filterMonth={filterMonth}
            />
          )}
          </div>
        )}
      </div>
    </div>
  );
}
