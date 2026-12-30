import React, { useState, useEffect, useRef } from 'react';
import { Calendar, Tag, HardDrive, Clipboard, User, Phone, CheckSquare, DollarSign, Wrench, RefreshCw, AlertCircle, Sparkles, Clock, CheckCircle2, FileText, Package } from 'lucide-react';
import { ServiceJob, SystemSettings, StatusWork, STATUS_WORK_FINISHED_CONFIRM_TEXT } from '../types';
import { normalize24hTime } from '../sheetsService';

interface JobFormProps {
  settings: SystemSettings;
  onSaveJob: (job: ServiceJob) => Promise<any>;
  onCalculateJobNumber?: (date: string) => Promise<string>;
  editingJob?: ServiceJob | null;
  onCancelEdit?: () => void;
  prefillData?: Partial<ServiceJob>;
  defaultEngineerName?: string;
}

export default function JobForm({ settings, onSaveJob, onCalculateJobNumber, editingJob, onCancelEdit, prefillData, defaultEngineerName }: JobFormProps) {
  const initialEngineer = defaultEngineerName && defaultEngineerName.trim() ? defaultEngineerName.trim() : '-- Select --';
  const [formData, setFormData] = useState<Partial<ServiceJob>>({
    jobNumber: '',
    callDate: new Date().toISOString().split('T')[0],
    jobStatus: '-- Select --',
    pmCycle: '',
    jobType: '-- Select --',
    hospitalName: '-- Select --',
    department: '',
    equipmentName: '-- Select --',
    serialNumber: '',
    equipmentType: '',
    problemDescription: '',
    safetyQ1: 'N/A',
    safetyQ2: 'N/A',
    customerName: '',
    customerPhone: '',
    buildingFloor: '',
    engineerName: initialEngineer,
    engineer2: '-- Select --',
    engineer3: '-- Select --',
    engineer4: '-- Select --',
    serviceDate: new Date().toISOString().split('T')[0],
    warrantyStatus: '-- Select --',
    remark: '',
    documentStatus: 'Job Sheet',
    revenue: 0,
    cost: 0,
    product: '',
    isRepair: false,
    isComplain: false,
    spareParts: '',
    sparePartSerial: '',
    sparePartDescription: '',
    sparePartRemark: '',
    spareParts2: '',
    sparePartSerial2: '',
    sparePartDescription2: '',
    sparePartRemark2: '',
    spareParts3: '',
    sparePartSerial3: '',
    sparePartDescription3: '',
    sparePartRemark3: '',
    billingStatus: '-- Select --',
    invoiceNumber: '',
    contractNumber: '',
    billingOfficerName: '',
    billingOfficerPhone: '',
    statusWork: ''
  });

  const [isSaving, setIsSaving] = useState(false);
  const isSubmittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Sync with editing job when it changes
  useEffect(() => {
    if (editingJob) {
      setFormData(editingJob);
    } else if (prefillData) {
      setFormData(prev => ({
        ...prev,
        ...prefillData,
        engineerName: prefillData.engineerName && prefillData.engineerName !== '-- Select --'
          ? prefillData.engineerName
          : initialEngineer,
        jobNumber: ''
      }));
    } else {
      resetForm();
    }
  }, [editingJob, prefillData, initialEngineer]);

  // Handle Call Date changed -> Auto-Update Service Date (Job Number is assigned atomically at Save time)
  const handleCallDateChange = (dateVal: string) => {
    if (!dateVal) return;

    // Auto sync service date if it wasn't manually altered
    const shouldSyncServiceDate = formData.serviceDate === formData.callDate;

    setFormData(prev => ({
      ...prev,
      callDate: dateVal,
      serviceDate: shouldSyncServiceDate ? dateVal : prev.serviceDate || dateVal
    }));
  };

  const resetForm = () => {
    const today = new Date().toISOString().split('T')[0];
    setFormData({
      jobNumber: '',
      callDate: today,
      jobStatus: '-- Select --',
      pmCycle: '',
      jobType: '-- Select --',
      pmTimesTotal: '',
      hospitalName: '-- Select --',
      department: '',
      equipmentName: '-- Select --',
      serialNumber: '',
      equipmentType: '',
      problemDescription: '',
      safetyQ1: 'N/A',
      safetyQ2: 'N/A',
      customerName: '',
      customerPhone: '',
      buildingFloor: '',
      engineerName: initialEngineer,
      serviceDate: today,
      warrantyStatus: '-- Select --',
      remark: '',
      documentStatus: 'Job Sheet',
      revenue: 0,
      cost: 0,
      product: '-- Select --',
      isRepair: false,
      isComplain: false,
      spareParts: '',
      sparePartSerial: '',
      sparePartDescription: '',
      sparePartRemark: '',
      billingStatus: '-- Select --',
      invoiceNumber: '',
      contractNumber: '',
      billingOfficerName: '',
      billingOfficerPhone: '',
      statusWork: ''
    });
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleInputChange = (field: keyof ServiceJob, val: any) => {
    setFormData(prev => {
      const next = { ...prev, [field]: val };
      if (field === 'jobType' && !editingJob) {
        if (val === 'PM') {
          next.processDescription = 'PM, Performance test, Cleaning.';
        } else if (val === 'CM') {
          next.processDescription = 'Check System.';
        }
      }
      if (field === 'statusWork' && (!prev.jobStatus || prev.jobStatus === '-- Select --')) {
        if (val === 'ดำเนินการแล้วเสร็จ / Finished') {
          next.jobStatus = 'Done';
        } else if (val === 'รอเสนอราคา / Quotation' || val === 'รออะไหล่ / Waiting For Spae Part') {
          next.jobStatus = 'Pending';
        }
      }
      return next;
    });
  };

  const handleTimeChange = (field: keyof ServiceJob, val: string) => {
    let clean = val.replace(/[^\d:]/g, '');
    if (clean.length > 5) clean = clean.slice(0, 5);

    // If typing 3rd digit without colon, auto-insert colon (e.g. "13" + "3" -> "13:3")
    if (clean.length === 3 && !clean.includes(':')) {
      clean = clean.slice(0, 2) + ':' + clean.slice(2);
    }
    handleInputChange(field, clean);
  };

  const handleTimeBlur = (field: keyof ServiceJob, val: string) => {
    if (!val) return;
    const formatted = normalize24hTime(val);
    handleInputChange(field, formatted);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    // Form Validations
    if (editingJob && !formData.jobNumber) {
      setErrorMsg("Job Number is required for editing an existing record.");
      return;
    }
    if (!formData.jobType || formData.jobType === '-- Select --') {
      setErrorMsg("กรุณาเลือกประเภทงาน (Job Type: PM / CM / IB / FCO / Ortho)");
      return;
    }
    if (!formData.jobStatus || formData.jobStatus === '-- Select --') {
      setErrorMsg("กรุณาเลือกสถานะงาน (Job Status)");
      return;
    }
    if (!formData.hospitalName || formData.hospitalName === '-- Select --') {
      setErrorMsg("กรุณาเลือกหรือระบุชื่อโรงพยาบาล (Hospital Name)");
      return;
    }
    if (!formData.equipmentName || formData.equipmentName === '-- Select --') {
      setErrorMsg("กรุณาเลือกหรือระบุรุ่นเครื่อง (Equipment Name)");
      return;
    }
    if (!formData.engineerName || formData.engineerName === '-- Select --') {
      setErrorMsg("กรุณาเลือกช่างหลัก (Engineer 1)");
      return;
    }
    if (!formData.warrantyStatus || formData.warrantyStatus === '-- Select --') {
      setErrorMsg("กรุณาเลือกสถานะประกัน (Warranty Status)");
      return;
    }

    isSubmittingRef.current = true;
    setIsSaving(true);
    try {
      const isInvoiceEligible =
        (formData.jobType === 'PM' && formData.warrantyStatus === 'Contract') ||
        (formData.jobType === 'CM' && formData.warrantyStatus === 'Paid Repair');

      const jobDataToSave: ServiceJob = {
        ...(formData as ServiceJob),
        jobNumber: editingJob ? (formData.jobNumber || '') : '',
        invoiceNumber: isInvoiceEligible ? (formData.invoiceNumber || '').trim() : '',
        contractNumber: isInvoiceEligible ? (formData.contractNumber || '').trim() : '',
        billingOfficerName: isInvoiceEligible ? (formData.billingOfficerName || '').trim() : '',
        billingOfficerPhone: isInvoiceEligible ? (formData.billingOfficerPhone || '').trim() : '',
        travelTimeStart: normalize24hTime(formData.travelTimeStart),
        travelTimeStop: normalize24hTime(formData.travelTimeStop),
        processTimeStart: normalize24hTime(formData.processTimeStart),
        processTimeStop: normalize24hTime(formData.processTimeStop),
      };

      const savedJob = await onSaveJob(jobDataToSave);
      const assignedNum = savedJob?.jobNumber || formData.jobNumber;
      setSuccessMsg(editingJob 
        ? `Service job #${assignedNum} successfully updated!` 
        : `Service job successfully recorded and synced to Google Sheets as Job #${assignedNum}!`
      );
      if (!editingJob) {
        resetForm();
      }
    } catch (err: any) {
      setErrorMsg(`Failed to save job record: ${err.message || err}`);
    } finally {
      isSubmittingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <div className="w-full bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden font-sans" id="job-form-view">
      
      {/* COMPACT HIGH-DENSITY FORM HEADER */}
      <div className="bg-slate-50 border-b border-slate-200 px-4 py-2.5 flex items-center justify-between select-none">
        <h2 className="font-bold text-slate-700 flex items-center gap-2 text-xs uppercase tracking-wider">
          <Wrench className="w-4 h-4 text-blue-600" />
          {editingJob ? `Modify Job Record: #${formData.jobNumber}` : "New Service Record"}
        </h2>
        <span className="text-[10px] bg-blue-100 text-blue-800 font-mono font-bold px-2 py-0.5 rounded uppercase tracking-wider">
          {editingJob ? "Edit Active" : "Intake Module"}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="p-4 space-y-4">
        
        {/* Messages */}
        {errorMsg && (
          <div className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 text-rose-800 p-3 rounded text-xs animate-in slide-in-from-top-1">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Validation Notice</span>
              <p className="text-slate-600 mt-0.5">{errorMsg}</p>
            </div>
          </div>
        )}

        {successMsg && (
          <div className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded text-xs animate-in slide-in-from-top-1">
            <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">System Status: OK</span>
              <p className="text-slate-600 mt-0.5">{successMsg}</p>
            </div>
          </div>
        )}

        {/* SECTION 1: Core Identifiers */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">1. Core Identifiers</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            
            {/* Call Date */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Call Date (วันที่แจ้ง)</label>
              <div className="relative">
                <Calendar className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="date"
                  required
                  value={formData.callDate}
                  onChange={(e) => handleCallDateChange(e.target.value)}
                  className="w-full pl-8 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>

            {/* Service Date */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Service Date (วันที่เข้าทำ)</label>
              <div className="relative">
                <Calendar className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="date"
                  required
                  value={formData.serviceDate}
                  onChange={(e) => handleInputChange('serviceDate', e.target.value)}
                  className="w-full pl-8 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>

            {/* Job Number (Assigned Atomically at Save Time) */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Job Number (เลขที่ใบงาน)</label>
              <div className="relative">
                <input
                  type="text"
                  readOnly
                  disabled
                  value={editingJob ? (formData.jobNumber || '') : ''}
                  placeholder={editingJob ? '' : 'กำหนดอัตโนมัติเมื่อกด Save'}
                  className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-slate-100 border border-slate-300 rounded font-mono font-bold text-slate-600 cursor-not-allowed placeholder:font-sans placeholder:font-medium placeholder:text-slate-500"
                />
                {isSaving && !editingJob && (
                  <RefreshCw className="absolute right-2.5 top-2 w-3.5 h-3.5 text-blue-500 animate-spin" />
                )}
              </div>
              {!editingJob && (
                <p className="text-[10px] text-slate-500 mt-1">
                  ไม่จองเลขล่วงหน้า · ออกเลขและล็อกลำดับไม่ซ้ำตอนกด Save to Google Sheet
                </p>
              )}
            </div>

          </div>
        </div>

        {/* SECTION 2: Work Parameters */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">2. Work Parameters</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            
            {/* Job Status */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Job Status</label>
              <select
                value={formData.jobStatus}
                onChange={(e) => handleInputChange('jobStatus', e.target.value)}
                className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="-- Select --">-- Select --</option>
                <option value="Inprogress">In Progress</option>
                <option value="Done">Done</option>
                <option value="Pending">Pending</option>
                
                <option value="Cancelled">Cancelled</option>
                <option value="Sale Support">Sale Support</option>
              </select>
            </div>

            {/* Job Type */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Job Type</label>
              <select
                value={formData.jobType}
                onChange={(e) => handleInputChange('jobType', e.target.value)}
                className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="-- Select --">-- Select --</option>
                <option value="PM">PM (Preventive)</option>
                <option value="CM">CM (Corrective)</option>
                <option value="IB">IB (Installation)</option>
                <option value="FCO">FCO (Upgrade)</option>
                <option value="other">Orther (Orther)</option>
              </select>
            </div>

            {/* PM Cycle - only visible for PM jobs */}
            <div className={`transition-all duration-200 ${formData.jobType === 'PM' ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                PM Cycle <span className="text-[9px] text-slate-400 font-mono">(PM Only)</span>
              </label>
              <input
                type="text"
                placeholder="e.g. 01/2026"
                disabled={formData.jobType !== 'PM'}
                value={formData.pmCycle || ''}
                onChange={(e) => handleInputChange('pmCycle', e.target.value)}
                className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {/* PM Times/Total - only visible for PM jobs */}
            <div className={`transition-all duration-200 ${formData.jobType === 'PM' ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                PM Times <span className="text-[9px] text-slate-400 font-mono">(Current / Total)</span>
              </label>
              <div className="flex items-center gap-2">
                <select
                  disabled={formData.jobType !== 'PM'}
                  value={formData.pmTimesTotal?.split('/')[0] || ''}
                  onChange={(e) => {
                    const current = e.target.value;
                    const total = formData.pmTimesTotal?.split('/')[1] || '1';
                    if (current) {
                      handleInputChange('pmTimesTotal', `${current}/${total}`);
                    } else {
                      handleInputChange('pmTimesTotal', '');
                    }
                  }}
                  className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="">-</option>
                  {Array.from({ length: 32 }, (_, i) => i + 1).map(num => (
                    <option key={`curr-${num}`} value={num}>{num}</option>
                  ))}
                </select>
                <span className="text-slate-500 font-bold">/</span>
                <select
                  disabled={formData.jobType !== 'PM'}
                  value={formData.pmTimesTotal?.split('/')[1] || ''}
                  onChange={(e) => {
                    const total = e.target.value;
                    const current = formData.pmTimesTotal?.split('/')[0] || '1';
                    if (total) {
                      handleInputChange('pmTimesTotal', `${current}/${total}`);
                    } else {
                      handleInputChange('pmTimesTotal', '');
                    }
                  }}
                  className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="">-</option>
                  {Array.from({ length: 32 }, (_, i) => i + 1).map(num => (
                    <option key={`total-${num}`} value={num}>{num}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Warranty Status */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Warranty Status</label>
              <select
                value={formData.warrantyStatus}
                onChange={(e) => handleInputChange('warrantyStatus', e.target.value)}
                className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="-- Select --">-- Select --</option>
                <option value="Guarantee">Guarantee</option>
                <option value="Contract">Contract</option>
                <option value="SaleSupport">SaleSupport</option>
                <option value="Paid Repair">Paid Repair</option>
              </select>
            </div>

          </div>
        </div>

        {/* SECTION 3: Device & Site Location */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">3. Device & Location</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            
            {/* Hospital Name */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Hospital Name (โรงพยาบาล)</label>
              <input
                type="text"
                list="hospital-list"
                placeholder="Select or enter new hospital..."
                value={formData.hospitalName}
                onChange={(e) => handleInputChange('hospitalName', e.target.value)}
                className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <datalist id="hospital-list">
                {settings.hospitals.map((hospital) => (
                  <option key={hospital} value={hospital} />
                ))}
              </datalist>
            </div>

            {/* Department */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Department (แผนกที่ตั้งเครื่อง)</label>
              <input
                type="text"
                placeholder="e.g. OR, ER, X-RAY"
                value={formData.department || ''}
                onChange={(e) => handleInputChange('department', e.target.value)}
                className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {/* Product */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Product (ชนิดสินค้า)</label>
              <select
                value={formData.product || ''}
                onChange={(e) => handleInputChange('product', e.target.value)}
                className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="">-- Select --</option>
                {settings.products?.map((prod) => (
                  <option key={prod} value={prod}>{prod}</option>
                ))}
              </select>
            </div>

            {/* Equipment Name */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Equipment Name (รุ่น/ชื่อเครื่อง)</label>
              <select
                value={formData.equipmentName}
                onChange={(e) => handleInputChange('equipmentName', e.target.value)}
                className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="">-- Select --</option>
                {settings.equipments.map((eq) => (
                  <option key={eq} value={eq}>{eq}</option>
                ))}
                {formData.equipmentName && !settings.equipments.includes(formData.equipmentName) && (
                  <option key="custom" value={formData.equipmentName}>{formData.equipmentName}</option>
                )}
              </select>
            </div>

            {/* Serial Number & Equipment Type */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Serial Number (S/N)</label>
                <input
                  type="text"
                  placeholder="e.g. 01J0PM123/1234"
                  value={formData.serialNumber || ''}
                  onChange={(e) => handleInputChange('serialNumber', e.target.value)}
                  className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Equipment Type</label>
                <input
                  type="text"
                  placeholder="e.g. 718 095, 718 096, 718 033"
                  value={formData.equipmentType || ''}
                  onChange={(e) => handleInputChange('equipmentType', e.target.value)}
                  className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>


            {/* Travel Time (24h) */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[10px] font-bold text-slate-500 uppercase">
                  Time Travel (Start - Stop) <span className="text-blue-600 font-semibold normal-case">(24 ชม.)</span>
                </label>
              </div>
              <div className="flex gap-2">
                <div className="relative w-1/2">
                  <Clock className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    list="time-24h-presets"
                    placeholder="08:30"
                    maxLength={5}
                    value={formData.travelTimeStart || ''}
                    onChange={(e) => handleTimeChange('travelTimeStart', e.target.value)}
                    onBlur={(e) => handleTimeBlur('travelTimeStart', e.target.value)}
                    className="w-full pl-8 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                  />
                </div>
                <div className="relative w-1/2">
                  <Clock className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    list="time-24h-presets"
                    placeholder="10:00"
                    maxLength={5}
                    value={formData.travelTimeStop || ''}
                    onChange={(e) => handleTimeChange('travelTimeStop', e.target.value)}
                    onBlur={(e) => handleTimeBlur('travelTimeStop', e.target.value)}
                    className="w-full pl-8 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Process Time (24h) */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[10px] font-bold text-slate-500 uppercase">
                  Time Process (Start - Stop) <span className="text-blue-600 font-semibold normal-case">(24 ชม.)</span>
                </label>
              </div>
              <div className="flex gap-2">
                <div className="relative w-1/2">
                  <Clock className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    list="time-24h-presets"
                    placeholder="10:00"
                    maxLength={5}
                    value={formData.processTimeStart || ''}
                    onChange={(e) => handleTimeChange('processTimeStart', e.target.value)}
                    onBlur={(e) => handleTimeBlur('processTimeStart', e.target.value)}
                    className="w-full pl-8 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                  />
                </div>
                <div className="relative w-1/2">
                  <Clock className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    list="time-24h-presets"
                    placeholder="12:00"
                    maxLength={5}
                    value={formData.processTimeStop || ''}
                    onChange={(e) => handleTimeChange('processTimeStop', e.target.value)}
                    onBlur={(e) => handleTimeBlur('processTimeStop', e.target.value)}
                    className="w-full pl-8 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Datalist for 24-Hour Time Presets */}
            <datalist id="time-24h-presets">
              {[
                "07:00", "07:30", "08:00", "08:30", "09:00", "09:30",
                "10:00", "10:30", "11:00", "11:30", "12:00", "12:30",
                "13:00", "13:30", "14:00", "14:30", "15:00", "15:30",
                "16:00", "16:30", "17:00", "17:30", "18:00", "18:30",
                "19:00", "19:30", "20:00", "20:30", "21:00", "22:00", "23:00", "00:00"
              ].map(t => (
                <option key={t} value={t} />
              ))}
            </datalist>

            {/* Process Description */}
            <div className="md:col-span-2">
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Process</label>
              <input
                type="text"
                list="process-list"
                placeholder="Select or enter process..."
                value={formData.processDescription || ''}
                onChange={(e) => handleInputChange('processDescription', e.target.value)}
                className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <datalist id="process-list">
                <option value="System Install." />
                <option value="System Install and Dicom Configuration." />
                <option value="Check System." />
                <option value="System all calibration." />
                <option value="Replace Spare part and Adjustment." />
                <option value="Replace Spare part." />
                <option value="PM, Performance test, Cleaning." />
              </datalist>
            </div>
          </div>
        </div>

        {/* SECTION 4: Customer Details & Safety Questions */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">4. Customer & Safety Questions</span>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Customer Name */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Customer Name (ผู้ติดต่อ)</label>
              <div className="relative">
                <User className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Customer Representative"
                  value={formData.customerName || ''}
                  onChange={(e) => handleInputChange('customerName', e.target.value)}
                  className="w-full pl-8 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>

            {/* Customer Phone */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Customer Phone (เบอร์โทร)</label>
              <div className="relative">
                <Phone className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Phone number"
                  value={formData.customerPhone || ''}
                  onChange={(e) => handleInputChange('customerPhone', e.target.value)}
                  className="w-full pl-8 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>

            {/* Building Floor */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Building & Floor (อาคาร/ชั้น)</label>
              <input
                type="text"
                placeholder="e.g. Building A, Floor 3"
                value={formData.buildingFloor || ''}
                onChange={(e) => handleInputChange('buildingFloor', e.target.value)}
                className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-3 bg-slate-50 rounded border border-slate-200">
            {/* Safety Q1 */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Safety Q1: Electrical & Grounding Check?
              </label>
              <div className="flex gap-1.5">
                {(['No', 'Yes', 'N/A'] as const).map(option => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => handleInputChange('safetyQ1', option)}
                    className={`flex-1 py-1 text-xs font-bold rounded cursor-pointer transition-all border ${
                      formData.safetyQ1 === option
                        ? option === 'Yes' ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : option === 'No' ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                        : 'bg-slate-700 text-white border-slate-700 shadow-sm'
                        : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-300'
                    }`}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>

            {/* Safety Q2 */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Safety Q2: Mechanical & Radiation Integrity?
              </label>
              <div className="flex gap-1.5">
                {(['No', 'Yes', 'N/A'] as const).map(option => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => handleInputChange('safetyQ2', option)}
                    className={`flex-1 py-1 text-xs font-bold rounded cursor-pointer transition-all border ${
                      formData.safetyQ2 === option
                        ? option === 'Yes' ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : option === 'No' ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                        : 'bg-slate-700 text-white border-slate-700 shadow-sm'
                        : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-300'
                    }`}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 5: Technical Findings & Profit Logging */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">5. Work Details & Financials</span>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Problem Description */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Problem Description & Error Codes อาการเสีย</label>
              <textarea
                rows={2}
                placeholder="Describe fault reported or error codes..."
                value={formData.problemDescription || ''}
                onChange={(e) => handleInputChange('problemDescription', e.target.value)}
                className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {/* Remarks / Fix Action */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Correction Details & Spare Parts Replaced การแก้ไข</label>
              <textarea
                rows={2}
                placeholder="Describe actions taken or parts replaced..."
                value={formData.remark || ''}
                onChange={(e) => handleInputChange('remark', e.target.value)}
                className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Job Options: Repair & Complain */}
          <div className="flex items-center gap-4 pt-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input 
                type="checkbox"
                checked={formData.isRepair || false}
                onChange={(e) => handleInputChange('isRepair', e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
              />
              <span className="text-xs font-medium text-slate-700">Repair</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input 
                type="checkbox"
                checked={formData.isComplain || false}
                onChange={(e) => handleInputChange('isComplain', e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
              />
              <span className="text-xs font-medium text-slate-700">Complain</span>
            </label>
          </div>

          {/* Spare Parts Information (Up to 3 parts) */}
          <div className="space-y-4 pt-2">
            {[ 
              { prefix: '', label: '1' }, 
              { prefix: '2', label: '2' }, 
              { prefix: '3', label: '3' } 
            ].map(({ prefix, label }) => (
              <div key={label} className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <h5 className="text-[11px] font-bold text-slate-600 mb-2 uppercase border-b border-slate-200 pb-1">Spare Part {label}</h5>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">SPAREPARTS / อะไหล่</label>
                    <input
                      type="text"
                      placeholder="e.g. Part Name"
                      value={(formData as any)[`spareParts${prefix}`] || ''}
                      onChange={(e) => handleInputChange(`spareParts${prefix}` as keyof ServiceJob, e.target.value)}
                      className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Serial No. / 12 NC.</label>
                    <input
                      type="text"
                      placeholder="e.g. 12NC or S/N"
                      value={(formData as any)[`sparePartSerial${prefix}`] || ''}
                      onChange={(e) => handleInputChange(`sparePartSerial${prefix}` as keyof ServiceJob, e.target.value)}
                      className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">DESCRIPTION</label>
                    <input
                      type="text"
                      placeholder="e.g. Description"
                      value={(formData as any)[`sparePartDescription${prefix}`] || ''}
                      onChange={(e) => handleInputChange(`sparePartDescription${prefix}` as keyof ServiceJob, e.target.value)}
                      className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">REMARK / หมายเหตุ</label>
                    <input
                      type="text"
                      placeholder="e.g. Remark"
                      value={(formData as any)[`sparePartRemark${prefix}`] || ''}
                      onChange={(e) => handleInputChange(`sparePartRemark${prefix}` as keyof ServiceJob, e.target.value)}
                      className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            {/* Engineer Assignment (1-4) */}
            <div className="md:col-span-3 grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Engineer 1 (ช่างหลัก)</label>
                <select
                  value={formData.engineerName}
                  onChange={(e) => handleInputChange('engineerName', e.target.value)}
                  className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="">-- Select --</option>
                  {(defaultEngineerName && defaultEngineerName.trim() && !settings.engineers.includes(defaultEngineerName.trim())
                    ? [defaultEngineerName.trim(), ...settings.engineers]
                    : settings.engineers
                  ).map((eng) => (
                    <option key={eng} value={eng}>{eng}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Engineer 2</label>
                <select
                  value={formData.engineer2}
                  onChange={(e) => handleInputChange('engineer2', e.target.value)}
                  className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="">-- Select --</option>
                  {settings.engineers.map((eng) => (
                    <option key={eng} value={eng}>{eng}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Engineer 3</label>
                <select
                  value={formData.engineer3}
                  onChange={(e) => handleInputChange('engineer3', e.target.value)}
                  className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="">-- Select --</option>
                  {settings.engineers.map((eng) => (
                    <option key={eng} value={eng}>{eng}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Engineer 4</label>
                <select
                  value={formData.engineer4}
                  onChange={(e) => handleInputChange('engineer4', e.target.value)}
                  className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="">-- Select --</option>
                  {settings.engineers.map((eng) => (
                    <option key={eng} value={eng}>{eng}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Document Status */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Document Status</label>
              <select
                value={formData.documentStatus}
                onChange={(e) => handleInputChange('documentStatus', e.target.value)}
                className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="Job Sheet">Job Sheet</option>
                <option value="Job Sheet PA Tool">Job Sheet PA Tool</option>
              </select>
            </div>

            {/* Billing Status, Invoice & Optional Contract/Billing Contact (PM + Contract and CM + Paid Repair) */}
            {((formData.jobType === 'PM' && formData.warrantyStatus === 'Contract') || (formData.jobType === 'CM' && formData.warrantyStatus === 'Paid Repair')) && (
              <>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Billing Status (พัสดุ)</label>
                  <select
                    value={formData.billingStatus || '-- Select --'}
                    onChange={(e) => handleInputChange('billingStatus', e.target.value)}
                    className="w-full px-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="-- Select --">-- Select --</option>
                    <option value="ยังไม่ได้วางบิล">ยังไม่ได้วางบิล</option>
                    <option value="วางบิลเรียบร้อยแล้ว">วางบิลเรียบร้อยแล้ว</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Invoice (เลขที่ Invoice)</label>
                  <input
                    type="text"
                    placeholder="กรอกเลขที่ Invoice (เช่น IV...)"
                    value={formData.invoiceNumber || ''}
                    onChange={(e) => handleInputChange('invoiceNumber', e.target.value)}
                    className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-slate-800 font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">เลขที่สัญญา</label>
                  <input
                    type="text"
                    placeholder="กรอกเลขที่สัญญา (ไม่บังคับ)"
                    value={formData.contractNumber || ''}
                    onChange={(e) => handleInputChange('contractNumber', e.target.value)}
                    className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-slate-800 font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">ชื่อเจ้าหน้าที่วางบิล</label>
                  <input
                    type="text"
                    placeholder="ชื่อเจ้าหน้าที่วางบิล (ไม่บังคับ)"
                    value={formData.billingOfficerName || ''}
                    onChange={(e) => handleInputChange('billingOfficerName', e.target.value)}
                    className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">เบอร์โทรเจ้าหน้าที่วางบิล</label>
                  <input
                    type="text"
                    placeholder="เบอร์โทรติดต่อ (ไม่บังคับ)"
                    value={formData.billingOfficerPhone || ''}
                    onChange={(e) => handleInputChange('billingOfficerPhone', e.target.value)}
                    className="w-full px-2.5 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-slate-800 font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </>
            )}

            {/* Financial Revenue & Cost */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">ยอดเงินสุทธิ (฿)</label>
                <div className="relative">
                  <div className="absolute left-2.5 top-1.5 text-[10px] font-bold text-slate-400">฿</div>
                  <input
                    type="number"
                    min="0"
                    placeholder="0.00"
                    value={formData.revenue || ''}
                    onChange={(e) => handleInputChange('revenue', Number(e.target.value))}
                    className="w-full pl-6 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">ต้นทุน (฿)</label>
                <div className="relative">
                  <div className="absolute left-2.5 top-1.5 text-[10px] font-bold text-slate-400">฿</div>
                  <input
                    type="number"
                    min="0"
                    placeholder="0.00"
                    value={formData.cost || ''}
                    onChange={(e) => handleInputChange('cost', Number(e.target.value))}
                    className="w-full pl-6 pr-2 min-h-[44px] md:min-h-0 py-2 md:py-1.5 text-sm md:text-xs bg-white border border-slate-300 rounded text-xs text-slate-800 font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* STATUS WORK TOGGLE (Column AZ) */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <CheckSquare className="w-4 h-4 text-blue-600" />
              <span>Status Work / สถานะผลการดำเนินงาน</span>
            </label>
            {formData.statusWork && (
              <button
                type="button"
                onClick={() => handleInputChange('statusWork', '')}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline cursor-pointer"
              >
                ล้างการเลือก
              </button>
            )}
          </div>

          <div
            role="radiogroup"
            aria-label="Status Work"
            className="grid grid-cols-1 md:grid-cols-3 gap-2"
          >
            {(
              [
                {
                  value: 'ดำเนินการแล้วเสร็จ / Finished' as StatusWork,
                  label: 'ดำเนินการแล้วเสร็จ / Finished',
                  icon: CheckCircle2,
                  activeClass: 'bg-emerald-600 border-emerald-600 text-white shadow-sm ring-2 ring-emerald-200',
                  inactiveClass: 'bg-white border-slate-300 text-slate-700 hover:border-emerald-400 hover:bg-emerald-50/50',
                  iconActiveClass: 'text-white',
                  iconInactiveClass: 'text-emerald-600'
                },
                {
                  value: 'รอเสนอราคา / Quotation' as StatusWork,
                  label: 'รอเสนอราคา / Quotation',
                  icon: FileText,
                  activeClass: 'bg-amber-500 border-amber-500 text-white shadow-sm ring-2 ring-amber-200',
                  inactiveClass: 'bg-white border-slate-300 text-slate-700 hover:border-amber-400 hover:bg-amber-50/50',
                  iconActiveClass: 'text-white',
                  iconInactiveClass: 'text-amber-600'
                },
                {
                  value: 'รออะไหล่ / Waiting For Spae Part' as StatusWork,
                  label: 'รออะไหล่ / Waiting For Spae Part',
                  icon: Package,
                  activeClass: 'bg-rose-600 border-rose-600 text-white shadow-sm ring-2 ring-rose-200',
                  inactiveClass: 'bg-white border-slate-300 text-slate-700 hover:border-rose-400 hover:bg-rose-50/50',
                  iconActiveClass: 'text-white',
                  iconInactiveClass: 'text-rose-600'
                }
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const isSelected = formData.statusWork === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleInputChange('statusWork', isSelected ? '' : opt.value)}
                  className={`min-h-[46px] px-3 py-2.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.99] ${
                    isSelected ? opt.activeClass : opt.inactiveClass
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isSelected ? opt.iconActiveClass : opt.iconInactiveClass}`} />
                  <span className="leading-snug text-center">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {formData.statusWork === 'ดำเนินการแล้วเสร็จ / Finished' && (
            <div className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2.5 text-emerald-900 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{STATUS_WORK_FINISHED_CONFIRM_TEXT}</span>
            </div>
          )}
        </div>

        {/* FOOTER: Buttons */}
        <div className="flex flex-col md:flex-row gap-3 border-t border-slate-200 pt-4 mt-4">
          <div className="flex gap-3">
            <button
              type="button"
              onClick={resetForm}
              className="flex-1 md:flex-none px-4 min-h-[44px] md:min-h-0 py-2 md:py-1.5 border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-sm md:text-xs rounded cursor-pointer transition-colors"
            >
              Reset Form
            </button>
            
            {editingJob && (
              <button
                type="button"
                onClick={onCancelEdit}
                className="flex-1 md:flex-none px-4 min-h-[44px] md:min-h-0 py-2 md:py-1.5 border border-rose-300 hover:bg-rose-50 text-rose-600 font-bold text-sm md:text-xs rounded cursor-pointer transition-colors"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold min-h-[44px] md:min-h-0 py-2.5 md:py-1.5 px-4 rounded cursor-pointer transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 text-sm md:text-xs"
            id="btn-save-job"
          >
            {isSaving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>SAVING TO GOOGLE SHEET...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>{editingJob ? "SAVE MODIFIED RECORD" : "SAVE TO GOOGLE SHEET"}</span>
              </>
            )}
          </button>
        </div>

      </form>
    </div>
  );
}
