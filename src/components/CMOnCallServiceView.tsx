import React, { useState, useEffect, useRef } from 'react';
import { SystemSettings, CMStatusRecord } from '../types';
import { fetchCMOnCallRecords, appendCMOnCallRecord, updateCMOnCallRecord } from '../sheetsService';
import { uploadImageToDrive, SMART_SERVICE_IMAGES_FOLDER_ID } from '../driveService';
import { isBridgeToken } from '../googleBridgeClient';
import { AlertCircle, Camera, UploadCloud, RefreshCw, Loader2, Plus, X, Edit2, Send, LogIn, Settings as SettingsIcon } from 'lucide-react';

interface CMOnCallServiceViewProps {
  settings: SystemSettings;
  accessToken: string | null;
  onNotifyLine?: (record: CMStatusRecord, isEdit: boolean) => void;
  onOpenCMJob?: (hospitalName: string, equipment: string, serialNumber: string, problem: string) => void;
  onTriggerPDF?: (job: import('../types').ServiceJob) => void;
  onGoogleSignIn?: () => Promise<void>;
  onNavigateToSettings?: () => void;
}

export default function CMOnCallServiceView({ settings, accessToken, onNotifyLine, onOpenCMJob, onTriggerPDF, onGoogleSignIn, onNavigateToSettings }: CMOnCallServiceViewProps) {
  const targetSpreadsheetId = settings.cmOnCallSpreadsheetId || '19c9vJhO4qMdCP1O7rwWP_aUZyTqQrTwnzWWxtH7zDdE';
  const [records, setRecords] = useState<CMStatusRecord[]>([]);
  // CM On Call uses similar statuses
  const [statusFilter, setStatusFilter] = useState<'All' | 'Repair request' | 'Pending' | 'In Progress Checking' | 'Waiting for replacement parts' | 'Waiting for Claim spare parts' | 'Submit a price offer' | 'Submit the invoice' | 'Closed'>('All');
  const [dateRange, setDateRange] = useState<{ start: string; end: string }>({ start: '', end: '' });
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editRowIndex, setEditRowIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    dateTime: '',
    hospital: '',
    namecontract: '',
    phonecontract: '',
    equipment: '',
    problem: '',
    status: 'Repair request',
    warranty: 'Warranty',
    reportDate: new Date().toISOString().split('T')[0],
    engineer: '',
    serialNumber: '',
    ibDate: '',
    expiryDate: '',
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  const parseFlexDate = (raw?: string): Date | null => {
    if (!raw) return null;
    const s = String(raw).trim();
    if (!s) return null;
    const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dmy) {
      let yr = parseInt(dmy[3], 10);
      if (yr > 2400) yr -= 543;
      return new Date(yr, parseInt(dmy[2], 10) - 1, parseInt(dmy[1], 10));
    }
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  };

  const toInputDate = (raw?: string): string => {
    if (!raw) return '';
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmy) {
      let yr = parseInt(dmy[3], 10);
      if (yr > 2400) yr -= 543;
      return `${yr}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }
    return '';
  };

  const loadRecords = async () => {
    if (!targetSpreadsheetId || !accessToken) return;
    setIsLoading(true);
    setError(null);
    console.log('Loading records for CM On Call, spreadsheet ID:', targetSpreadsheetId);
    try {
      const data = await fetchCMOnCallRecords(targetSpreadsheetId, accessToken);
      console.log('CM On Call fetched data:', data);
      setRecords(data);
    } catch (err: any) {
      const msg = err?.message || '';
      if (isBridgeToken(accessToken) || msg.includes('Bridge') || msg.includes('Apps Script') || msg.includes('Service Account')) {
        setError(msg || 'Failed to load CM On Call records via Google Bridge.');
      } else if (msg.includes("403")) {
        setError("Failed to load CM On Call records. 403 Forbidden. Please make sure the Google Sheets API is enabled for this project and you have access to the spreadsheet.");
      } else if (msg.includes('401')) {
        setError('Session expired. Please sign out and sign in again.');
      } else {
        setError(msg || 'Failed to load CM On Call records.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRecords();
  }, [targetSpreadsheetId, accessToken]);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setImageFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetSpreadsheetId || !accessToken) return;
    setIsSubmitting(true);
    setError(null);

    try {
      let imageUrl = imagePreview || ''; // Use existing preview URL if available
      if (imageFile) {
        const uploadRes = await uploadImageToDrive(accessToken, imageFile, SMART_SERVICE_IMAGES_FOLDER_ID);
        imageUrl = uploadRes.webViewLink;
      }

      const newRecord: CMStatusRecord = {
        dateTime: formData.dateTime || undefined,
        hospital: formData.hospital,
        namecontract: formData.namecontract,
        phonecontract: formData.phonecontract,
        equipment: formData.equipment,
        problem: formData.problem,
        image: imageUrl,
        status: formData.status,
        warranty: formData.warranty,
        reportDate: formData.reportDate,
        engineer: formData.engineer,
        serialNumber: formData.serialNumber,
        ibDate: formData.ibDate,
        expiryDate: formData.expiryDate
      };

      if (editRowIndex !== null) {
        await updateCMOnCallRecord(targetSpreadsheetId, accessToken, editRowIndex, newRecord);
      } else {
        await appendCMOnCallRecord(targetSpreadsheetId, accessToken, newRecord);
      }
      
      if (onNotifyLine) {
        onNotifyLine(newRecord, editRowIndex !== null);
      }
      
      // Reset form
      setShowForm(false);
      setEditRowIndex(null);
      setFormData({
        dateTime: '',
        hospital: '',
        namecontract: '',
        phonecontract: '',
        equipment: '',
        problem: '',
        status: 'Repair request',
        warranty: 'Warranty',
        reportDate: new Date().toISOString().split('T')[0],
        engineer: '',
        serialNumber: '',
        ibDate: '',
        expiryDate: '',
      });
      setImageFile(null);
      setImagePreview(null);
      
      // Reload records
      loadRecords();

    } catch (err: any) {
      setError(err.message || 'Failed to submit report.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredRecords = records.filter(r => {
    const recStatus = r.status || 'Repair request';
    if (statusFilter !== 'All') {
      if (recStatus !== statusFilter) return false;
    } else if (recStatus === 'Closed') {
      return false;
    }
    
    if (dateRange.start || dateRange.end) {
      const recDate = parseFlexDate(r.reportDate || r.dateTime);
      if (!recDate) return false;
      
      const startDate = dateRange.start ? new Date(dateRange.start) : null;
      const endDate = dateRange.end ? new Date(dateRange.end) : null;
      
      if (startDate && endDate) {
        if (recDate < startDate || recDate > endDate) return false;
      } else if (startDate) {
        if (recDate < startDate) return false;
      } else if (endDate) {
        if (recDate > endDate) return false;
      }
    }
    
    return true;
  }).sort((a, b) => {
    const dateA = (parseFlexDate(a.reportDate || a.dateTime)?.getTime()) || 0;
    const dateB = (parseFlexDate(b.reportDate || b.dateTime)?.getTime()) || 0;
    return dateB - dateA;
  });

  const handleEditRecord = (record: CMStatusRecord) => {
    setFormData({
      dateTime: record.dateTime || '',
      hospital: record.hospital || '',
      namecontract: record.namecontract || '',
      phonecontract: record.phonecontract || '',
      equipment: record.equipment || '',
      problem: record.problem || '',
      status: record.status || 'Repair request',
      warranty: record.warranty || 'Warranty',
      reportDate: toInputDate(record.reportDate) || new Date().toISOString().split('T')[0],
      engineer: record.engineer || '',
      serialNumber: record.serialNumber || '',
      ibDate: toInputDate(record.ibDate),
      expiryDate: toInputDate(record.expiryDate)
    });
    setEditRowIndex(record.rowIndex || null);
    setImagePreview(record.image || null);
    setImageFile(null);
    setShowForm(true);
  };

  if (!targetSpreadsheetId) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 text-center bg-white rounded shadow-sm border border-slate-200">
        <AlertCircle className="w-12 h-12 text-slate-300 mb-4" />
        <h2 className="text-lg font-bold text-slate-700">Database Not Connected</h2>
        <p className="text-sm text-slate-500 mt-2 max-w-sm">Please connect a Google Spreadsheet in the settings to use the CM Record Warranty feature.</p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-slate-50 relative">
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between shrink-0">
        <div>
          <h1 className="font-bold text-slate-800">CM Record Warranty (งานแจ้งซ่อม Warranty)</h1>
          <p className="text-xs text-slate-500">Track corrective maintenance requests and statuses.</p>
        </div>
        <div className="flex gap-2">
          <button 
            onClick={loadRecords} 
            disabled={isLoading}
            className="p-2 text-slate-500 hover:bg-slate-100 rounded transition-colors disabled:opacity-50"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <button 
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded text-sm font-medium transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>New Report</span>
          </button>
        </div>
      </div>

      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto shrink-0">
        {['All', 'Repair request', 'Pending', 'In Progress Checking', 'Waiting for replacement parts', 'Waiting for Claim spare parts', 'Submit a price offer', 'Submit the invoice', 'Closed'].map((status) => (
          <button
            key={status}
            onClick={() => setStatusFilter(status as any)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
              statusFilter === status 
                ? 'bg-slate-800 text-white' 
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {status}
          </button>
        ))}
      </div>
      
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-4 shrink-0 flex-wrap">
        <div className="flex items-center gap-2">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">Start Date</label>
          <input
            type="date"
            value={dateRange.start}
            onChange={(e) => setDateRange({ ...dateRange, start: e.target.value })}
            className="px-2 py-1 bg-white border border-slate-300 rounded text-xs text-slate-700"
          />
        </div>
        <div className="flex items-center gap-2">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">End Date</label>
          <input
            type="date"
            value={dateRange.end}
            onChange={(e) => setDateRange({ ...dateRange, end: e.target.value })}
            className="px-2 py-1 bg-white border border-slate-300 rounded text-xs text-slate-700"
          />
        </div>
        {(dateRange.start || dateRange.end) && (
          <button 
            onClick={() => setDateRange({ start: '', end: '' })}
            className="text-xs text-blue-600 hover:text-blue-800 font-medium"
          >
            Clear Dates
          </button>
        )}
      </div>

      {error && (
        <div className="mx-4 mt-4 p-3 bg-rose-50 border border-rose-200 text-rose-600 rounded text-sm flex items-start gap-2 shrink-0">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showForm && (
        <div className="absolute inset-0 z-10 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-full overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b border-slate-100 sticky top-0 bg-white z-10">
              <h2 className="font-bold text-slate-800">{editRowIndex !== null ? 'Edit CM Report (แก้ไขข้อมูลแจ้งซ่อม)' : 'Report New CM (แจ้งซ่อมใหม่)'}</h2>
              <button onClick={() => { setShowForm(false); setEditRowIndex(null); }} className="p-1 hover:bg-slate-100 rounded-full">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-4 space-y-4">
              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
                    <span className="leading-relaxed">{error}</span>
                  </div>
                  {(onNavigateToSettings || onGoogleSignIn) && (
                    <div className="flex flex-wrap gap-2 pl-6">
                      {onNavigateToSettings && (
                        <button
                          type="button"
                          onClick={() => { setShowForm(false); onNavigateToSettings(); }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold text-xs cursor-pointer transition-colors"
                        >
                          <SettingsIcon className="w-3.5 h-3.5" />
                          <span>ตั้งค่า Apps Script Bridge (ทำครั้งเดียว ไม่ต้อง Login Mail)</span>
                        </button>
                      )}
                      {onGoogleSignIn && isBridgeToken(accessToken) && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              setError(null);
                              await onGoogleSignIn();
                            } catch {}
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded font-semibold text-xs cursor-pointer transition-colors"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Sign In Google (ชั่วคราว)</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Report Date (วันที่แจ้ง)</label>
                  <input type="date" required value={formData.reportDate} onChange={e => setFormData({...formData, reportDate: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Engineer (ช่างที่รับผิดชอบ)</label>
                  <select required value={formData.engineer} onChange={e => setFormData({...formData, engineer: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500 bg-white">
                    <option value="" disabled>Select Engineer</option>
                    <option value="เจี๊ยบ">เจี๊ยบ</option>
                    <option value="เจมส์">เจมส์</option>
                    <option value="วุฒิ">วุฒิ</option>
                    <option value="ตี๋">ตี๋</option>
                    <option value="ฟลุ๊ค">ฟลุ๊ค</option>
                    <option value="เอก">เอก</option>
                    <option value="อาท">อาท</option>
                    <option value="ลีฟ">ลีฟ</option>
                    <option value="โย">โย</option>
                    <option value="รอฟ">รอฟ</option>
                    <option value="โอ">โอ</option>
                    <option value="กอล์ฟ">กอล์ฟ</option>
                    <option value="เดียร์">เดียร์</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Hospital (โรงพยาบาล)</label>
                  <input required value={formData.hospital} onChange={e => setFormData({...formData, hospital: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Equipment (เครื่องมือ)</label>
                  <input required value={formData.equipment} onChange={e => setFormData({...formData, equipment: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Serial Number (หมายเลขเครื่อง)</label>
                  <input required value={formData.serialNumber} onChange={e => setFormData({...formData, serialNumber: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Contact Name (ชื่อผู้ติดต่อ)</label>
                  <input required value={formData.namecontract} onChange={e => setFormData({...formData, namecontract: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Contact Phone (เบอร์ติดต่อ)</label>
                  <input required value={formData.phonecontract} onChange={e => setFormData({...formData, phonecontract: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500" />
                </div>
              </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">IB Date (วันติดตั้ง)</label>
                  <input type="date" value={formData.ibDate} onChange={e => setFormData({...formData, ibDate: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Expiry Date (วันหมดประกัน)</label>
                  <input type="date" value={formData.expiryDate} onChange={e => setFormData({...formData, expiryDate: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500" />
                </div>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Status (สถานะ)</label>
                  <select required value={formData.status} onChange={e => setFormData({...formData, status: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500 bg-white">
                    <option value="Repair request">Repair request</option>
                    <option value="Pending">Pending</option>
                    <option value="In Progress Checking">In Progress Checking</option>
                    <option value="Waiting for replacement parts">Waiting for replacement parts</option>
                    <option value="Waiting for Claim spare parts">Waiting for Claim spare parts</option>
                    <option value="Submit a price offer">Submit a price offer</option>
                    <option value="Submit the invoice">Submit the invoice</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Warranty (การรับประกัน)</label>
                  <select required value={formData.warranty} onChange={e => setFormData({...formData, warranty: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500 bg-white">
                    <option value="Warranty">Warranty</option>
                    <option value="Contract(non-part)">Contract(non-part)</option>
                    <option value="Contract(part)">Contract(part)</option>
                    <option value="SaleSupport">SaleSupport</option>
                  </select>
                </div>
              </div>
              
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Problem (อาการเสีย)</label>
                <textarea required rows={3} value={formData.problem} onChange={e => setFormData({...formData, problem: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-blue-500 resize-none" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Image Attachment (แนบรูปภาพ → SmartService_Images)</label>
                <input type="file" accept="image/*" onChange={handleImageChange} ref={fileInputRef} className="hidden" />
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="flex items-center gap-2 px-4 py-2 border border-slate-300 rounded text-sm hover:bg-slate-50 transition-colors cursor-pointer">
                    <Camera className="w-4 h-4 text-slate-500" />
                    <span>Select Image</span>
                  </button>
                  {imageFile && <span className="text-xs text-slate-500 truncate max-w-[200px]">{imageFile.name}</span>}
                </div>
                {imagePreview && (
                  <div className="mt-3 relative w-32 h-32 rounded border border-slate-200 overflow-hidden">
                    <img src={imagePreview} alt="Preview" className="w-full h-full object-cover" />
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 flex justify-end gap-2 sticky bottom-0 bg-white">
                <button type="button" onClick={() => { setShowForm(false); setEditRowIndex(null); }} className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded transition-colors" disabled={isSubmitting}>Cancel</button>
                <button type="submit" disabled={isSubmitting} className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm font-medium transition-colors disabled:opacity-70">
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                  <span>{editRowIndex !== null ? 'Update Report' : 'Submit Report'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-auto p-4">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center h-40">
            <Loader2 className="w-8 h-8 text-blue-500 animate-spin mb-2" />
            <p className="text-sm text-slate-500">Loading records...</p>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 bg-white border border-slate-200 rounded">
            <AlertCircle className="w-8 h-8 text-slate-300 mb-2" />
            <p className="text-sm text-slate-500">No CM records found.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {filteredRecords.map((r, i) => (
              <div key={i} className="bg-white border border-slate-200 rounded shadow-sm hover:shadow-md transition-shadow flex flex-col lg:flex-row overflow-hidden">
                <div className="flex-1 p-4">
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <h3 className="font-bold text-slate-800 text-base">{r.hospital || 'Unknown Hospital'}</h3>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                          (r.status || 'Repair request') === 'Repair request' ? 'bg-purple-100 text-purple-700' :
                          (r.status || 'Repair request') === 'Pending' ? 'bg-amber-100 text-amber-700' :
                          (r.status || 'Repair request') === 'In Progress Checking' ? 'bg-blue-100 text-blue-700' :
                          (r.status || 'Repair request') === 'Waiting for replacement parts' ? 'bg-orange-100 text-orange-700' :
                          (r.status || 'Repair request') === 'Waiting for Claim spare parts' ? 'bg-purple-100 text-purple-700' :
                          (r.status || 'Repair request') === 'Submit a price offer' ? 'bg-indigo-100 text-indigo-700' :
                          (r.status || 'Repair request') === 'Submit the invoice' ? 'bg-teal-100 text-teal-700' :
                          (r.status || 'Repair request') === 'Closed' ? 'bg-emerald-100 text-emerald-700' :
                          'bg-slate-100 text-slate-700'
                        }`}>
                          {r.status || 'Repair request'}
                        </span>
                        {r.dateTime && (
                          <span className="text-[11px] text-slate-400 font-medium ml-auto">{r.dateTime}</span>
                        )}
                      </div>
                      <p className="text-sm text-blue-600 font-medium mb-3">
                        {r.equipment || 'No equipment'} {r.serialNumber && <span className="text-slate-500 font-normal">({r.serialNumber})</span>}
                      </p>
                      
                      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 mb-3">
                        {r.reportDate && (
                          <div>
                            <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Report Date</p>
                            <p className="text-sm font-semibold text-slate-800">{r.reportDate}</p>
                          </div>
                        )}
                        {r.engineer && (
                          <div>
                            <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Engineer</p>
                            <p className="text-sm font-semibold text-slate-800">{r.engineer}</p>
                          </div>
                        )}
                        {r.warranty && (
                          <div>
                            <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Warranty</p>
                            <p className="text-sm font-semibold text-slate-800">{r.warranty}</p>
                          </div>
                        )}
                        {r.ibDate && (
                          <div>
                            <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">IB Date</p>
                            <p className="text-sm font-semibold text-slate-800">{r.ibDate}</p>
                          </div>
                        )}
                        {r.expiryDate && (
                          <div>
                            <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Expiry Date</p>
                            <p className="text-sm font-semibold text-slate-800">{r.expiryDate}</p>
                          </div>
                        )}
                        <div>
                          <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Contact</p>
                          <p className="text-sm font-semibold text-slate-800">{r.namecontract || '-'} <span className="text-slate-500 font-normal ml-1">{r.phonecontract ? (String(r.phonecontract).startsWith('0') || String(r.phonecontract).startsWith('+') ? String(r.phonecontract) : '0' + String(r.phonecontract)) : ''}</span></p>
                        </div>
                      </div>
                      
                      <div>
                        <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Problem</p>
                        <p className="text-sm text-slate-700">{r.problem || '-'}</p>
                      </div>
                    </div>
                  </div>
                </div>
                
                <div className="bg-slate-50 border-t lg:border-t-0 lg:border-l border-slate-200 p-4 flex flex-row lg:flex-col items-center justify-center gap-2 lg:w-32 shrink-0">
                                    {r.image ? (
                    <a href={r.image} target="_blank" rel="noopener noreferrer" className="w-full text-center py-2 px-3 text-xs font-semibold text-blue-700 bg-blue-100 hover:bg-blue-200 rounded transition-colors">
                      View Image
                    </a>
                  ) : (
                    <div className="w-full text-center py-2 px-3 text-xs font-semibold text-slate-500 bg-slate-200 rounded">
                      No Image
                    </div>
                  )}
                  {onTriggerPDF && (
                    <button 
                      onClick={() => {
                        onTriggerPDF({
                          jobNumber: "CM-" + Date.now().toString().slice(-6),
                          callDate: r.reportDate || '',
                          jobStatus: r.status === 'Closed' ? 'Done' : 'Inprogress',
                          pmCycle: '',
                          jobType: 'CM',
                          hospitalName: r.hospital || '',
                          department: '',
                          equipmentName: r.equipment || '',
                          serialNumber: r.serialNumber || '',
                          equipmentType: '',
                          problemDescription: r.problem || '',
                          safetyQ1: 'N/A',
                          safetyQ2: 'N/A',
                          customerName: r.namecontract || '',
                          customerPhone: String(r.phonecontract || ''),
                          buildingFloor: '',
                          engineerName: r.engineer || '',
                          serviceDate: r.reportDate || '',
                          warrantyStatus: (r.warranty === 'Warranty' ? 'Guarantee' : '-- Select --') as any,
                          remark: '',
                          documentStatus: '',
                          revenue: 0,
                          cost: 0,
                          product: '',
                        });
                      }}
                      className="w-full text-center py-2 px-3 text-xs font-semibold text-purple-700 bg-purple-100 hover:bg-purple-200 rounded transition-colors mt-2">
                      Generate PDF
                    </button>
                  )}
                  <button 
                    onClick={() => handleEditRecord(r)}
                    className="w-full py-2 px-3 text-xs font-semibold text-amber-700 bg-amber-100 hover:bg-amber-200 rounded transition-colors flex items-center justify-center"
                  >
                    <Edit2 className="w-3.5 h-3.5 mr-1" />
                    Edit
                  </button>
                  <button 
                    onClick={() => onNotifyLine && onNotifyLine(r, false)}
                    className="w-full py-2 px-3 text-xs font-semibold text-emerald-700 bg-emerald-100 hover:bg-emerald-200 rounded transition-colors flex items-center justify-center"
                  >
                    <Send className="w-3.5 h-3.5 mr-1" />
                    Notify
                  </button>
                  {onOpenCMJob && (
                    <button
                      onClick={() => onOpenCMJob(r.hospital || '', r.equipment || '', r.serialNumber || '', r.problem || '')}
                      className="w-full py-2 px-3 text-xs font-semibold text-indigo-700 bg-indigo-100 hover:bg-indigo-200 rounded transition-colors flex items-center justify-center"
                      title="Open CM Job"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" />
                      เปิดงาน CM
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
