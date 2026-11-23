import React, { useState, useEffect, useMemo, useRef } from 'react';
import QRCode from 'qrcode';
import {
  PackageCheck,
  QrCode,
  Plus,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  Camera,
  Download,
  Printer,
  Copy,
  Check,
  X,
  ArrowLeftRight,
  AlertCircle,
  Loader2,
  ExternalLink
} from 'lucide-react';
import { IRRSRecord, SystemSettings } from '../types';
import {
  fetchIRRSRecords,
  appendIRRSRecord,
  markIRRSRecordReturned,
  generateNextIRRSId,
  formatLocalDateYMD,
  formatLocalTimeHMS
} from '../sheetsService';

interface IRRSViewProps {
  settings: SystemSettings;
  accessToken: string | null;
  initialScanId?: string | null;
  standaloneScanMode?: boolean;
  onExitStandalone?: (nextTab?: 'irrs' | 'dashboard') => void;
  onClearInitialScanId?: () => void;
}

const PUBLIC_APP_ORIGIN = 'https://iiscallcenter.vercel.app';

function getQrBaseOrigin(): string {
  if (typeof window === 'undefined') return PUBLIC_APP_ORIGIN;
  const { hostname, origin } = window.location;
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname.endsWith('.run.app')
  ) {
    return PUBLIC_APP_ORIGIN;
  }
  return origin;
}

function getCanonicalQrUrl(record: IRRSRecord): string {
  const base = getQrBaseOrigin();
  const raw = (record.qr || '').trim();
  if (!raw) return `${base}/?irrsId=${encodeURIComponent(record.irrsId)}`;
  try {
    const parsed = new URL(raw);
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname.endsWith('.run.app')
    ) {
      return `${base}/?irrsId=${encodeURIComponent(record.irrsId)}`;
    }
    return raw;
  } catch {
    return `${base}/?irrsId=${encodeURIComponent(record.irrsId)}`;
  }
}

const PRODUCT_OPTIONS = ['C-ARM', 'Ultrasound'] as const;

const EQUIPMENT_BY_PRODUCT: Record<string, string[]> = {
  'C-ARM': [
    'BV Vectra-9',
    'BV Endura-9',
    'BV Endura-12',
    'BV Pulsera-9',
    'BV Pulsera-12',
    'Veradius Neo',
    'Veradius Unity',
    'Zenition 50-9',
    'Zenition 50-12',
    'Zenition 70FD12',
    'Zenition 70FD15',
    'Zenition 70FD17',
    'Zenition 90',
    'Zenition 10',
    'Zenition 30'
  ],
  'Ultrasound': [
    'Affiniti30',
    'Affiniti50',
    'Affiniti70',
    'Affiniti CVx',
    'CX50',
    'ClearVue',
    '3300',
    'EPIQElite',
    'EPIQ7',
    'EPIQ5',
    '5500',
    '5100',
    '5300'
  ]
};

const IRRS_ENGINEERS = [
  'รวิ สวัสดี',
  'พลวัฒน์ โพธิ์ผลัด',
  'ศราวุฒิ ศรีเรือง',
  'ปริญญา บุญแก้วอมร',
  'ณกัญจน์ กลมทุกสิ่ง',
  'สวัสดิพงษ์ เมฆเคลื่อน',
  'วรวุฒิ หมู่โสภณ',
  'อับดุลอารีฟ อาแว',
  'กรกฎ แก้วมุงคุณ',
  'ภาณุวัฒน์ วงษ์ศิริ',
  'จตุรวิทย์ ต้นสวรรค์',
  'รัชพล จัทรศุข'
];

function extractIrrsIdFromScan(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const param = url.searchParams.get('irrsId');
      if (param) return param.trim();
    }
  } catch {
    // ignore URL parse failure and inspect raw text
  }
  const match = trimmed.match(/IRRS\d+/i);
  return match ? match[0].toUpperCase() : trimmed.toUpperCase();
}

export default function IRRSView({
  settings,
  accessToken,
  initialScanId,
  standaloneScanMode = false,
  onExitStandalone,
  onClearInitialScanId
}: IRRSViewProps) {
  const effectiveToken = accessToken || 'BRIDGE_MODE';
  const targetSpreadsheetId = settings.pmSpreadsheetId || '1wBbN1127iViI_0pXZU2RUoVeuSxQfZsI0qoIgxaaO4s';

  const [records, setRecords] = useState<IRRSRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReturning, setIsReturning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'borrowed' | 'returned'>('all');
  const [engineerFilter, setEngineerFilter] = useState<string>('All');

  // Form Drawer/Panel state (open by default on desktop if desired or toggleable cleanly)
  const [showWithdrawForm, setShowWithdrawForm] = useState(false);
  const [nowClock, setNowClock] = useState(() => new Date());

  const [formData, setFormData] = useState({
    sparepart: '',
    hospital: '',
    product: 'C-ARM' as 'C-ARM' | 'Ultrasound',
    equipment: '',
    serial: '',
    waybill: '',
    engineer: ''
  });

  // QR Viewing / Sticker Modal
  const [qrModalRecord, setQrModalRecord] = useState<IRRSRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrThumbnails, setQrThumbnails] = useState<Record<string, string>>({});
  const [copiedLink, setCopiedLink] = useState(false);

  // Scan / Return Modal
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanInput, setScanInput] = useState('');
  const [scannedRecord, setScannedRecord] = useState<IRRSRecord | null>(null);
  const [scanNotFoundId, setScanNotFoundId] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const handledInitialScanRef = useRef<string | null>(null);

  // Live clock tick for withdraw preview
  useEffect(() => {
    const timer = window.setInterval(() => setNowClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadRecords = async () => {
    if (!targetSpreadsheetId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchIRRSRecords(targetSpreadsheetId, effectiveToken);
      setRecords(data);
    } catch (err: any) {
      setError(err?.message || 'ไม่สามารถโหลดข้อมูล IRRS ได้');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRecords();
  }, [targetSpreadsheetId, effectiveToken]);

  // Pre-generate crisp small QR thumbnails for visible list items
  useEffect(() => {
    let cancelled = false;
    const generateThumbs = async () => {
      const updates: Record<string, string> = {};
      for (const rec of records.slice(0, 60)) {
        if (qrThumbnails[rec.irrsId]) continue;
        const qrUrl = getCanonicalQrUrl(rec);
        try {
          updates[rec.irrsId] = await QRCode.toDataURL(qrUrl, {
            width: 140,
            margin: 1,
            color: { dark: '#0f172a', light: '#ffffff' }
          });
        } catch {
          // skip
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setQrThumbnails((prev) => ({ ...prev, ...updates }));
      }
    };
    if (records.length > 0 && !standaloneScanMode) {
      generateThumbs();
    }
    return () => {
      cancelled = true;
    };
  }, [records, standaloneScanMode]);

  // Generate high-res QR code whenever QR Sticker modal opens
  useEffect(() => {
    if (!qrModalRecord) {
      setQrDataUrl('');
      return;
    }
    const targetUrl = getCanonicalQrUrl(qrModalRecord);
    QRCode.toDataURL(targetUrl, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' }
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [qrModalRecord]);

  // Handle incoming ?irrsId= scan URL automatically
  useEffect(() => {
    if (!initialScanId || isLoading) return;
    if (handledInitialScanRef.current === initialScanId) return;

    const cleanId = extractIrrsIdFromScan(initialScanId);
    const match = records.find((r) => r.irrsId.toUpperCase() === cleanId.toUpperCase());
    handledInitialScanRef.current = initialScanId;
    setScanInput(cleanId);
    if (match) {
      setScannedRecord(match);
      setScanNotFoundId(null);
    } else {
      setScannedRecord(null);
      setScanNotFoundId(cleanId);
    }
    setScanModalOpen(true);
  }, [initialScanId, isLoading, records]);

  // Keep scannedRecord synchronized when records refresh
  useEffect(() => {
    if (scannedRecord) {
      const updated = records.find((r) => r.irrsId === scannedRecord.irrsId);
      if (updated) setScannedRecord(updated);
    }
  }, [records]);

  const stopCamera = () => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!scanModalOpen) {
      stopCamera();
    }
    return () => stopCamera();
  }, [scanModalOpen]);

  const startCameraScanner = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง กรุณาใช้กล้องมือถือปกติสแกน QR หรือพิมพ์รหัส IRRS-ID ด้านล่าง');
      return;
    }
    const BarcodeDetectorCtor = (window as any).BarcodeDetector;
    if (!BarcodeDetectorCtor) {
      setCameraError('อุปกรณ์/เบราว์เซอร์นี้ไม่รองรับการถอดรหัส QR ในเว็บโดยตรง สามารถใช้แอปกล้องมือถือหรือ LINE สแกน QR แล้วลิงก์จะเปิดหน้านี้ให้อัตโนมัติ หรือพิมพ์รหัส IRRS-ID ด้านล่าง');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      streamRef.current = stream;
      setCameraActive(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);

      const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
      scanTimerRef.current = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const barcodes = await detector.detect(videoRef.current);
          if (barcodes && barcodes.length > 0) {
            const raw = barcodes[0].rawValue || '';
            const extractedId = extractIrrsIdFromScan(raw);
            if (extractedId) {
              stopCamera();
              handleLookupIrrsId(extractedId);
            }
          }
        } catch {
          // ignore transient frame error
        }
      }, 350);
    } catch (err: any) {
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'ไม่ได้รับอนุญาตให้เข้าถึงกล้อง กรุณาอนุญาตสิทธิ์กล้อง หรือพิมพ์รหัส IRRS-ID ด้านล่าง'
          : 'ไม่สามารถเปิดกล้องได้ กรุณาพิมพ์รหัส IRRS-ID ด้านล่างเพื่อค้นหา'
      );
      stopCamera();
    }
  };

  const handleLookupIrrsId = (rawVal: string) => {
    const cleanId = extractIrrsIdFromScan(rawVal);
    setScanInput(cleanId);
    if (!cleanId) {
      setScannedRecord(null);
      setScanNotFoundId(null);
      return;
    }
    const found = records.find((r) => r.irrsId.toUpperCase() === cleanId.toUpperCase());
    if (found) {
      setScannedRecord(found);
      setScanNotFoundId(null);
    } else {
      setScannedRecord(null);
      setScanNotFoundId(cleanId);
    }
  };

  const nextPreviewId = useMemo(() => generateNextIRRSId(records, nowClock), [records, nowClock]);

  const equipmentOptions = useMemo(
    () => EQUIPMENT_BY_PRODUCT[formData.product] || [],
    [formData.product]
  );

  const stats = useMemo(() => {
    const total = records.length;
    const returned = records.filter((r) => Boolean(r.dayreturn && r.dayreturn.trim())).length;
    const borrowed = total - returned;
    return { total, borrowed, returned };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...records]
      .sort((a, b) => (b.rowIndex || 0) - (a.rowIndex || 0))
      .filter((r) => {
        const isReturned = Boolean(r.dayreturn && r.dayreturn.trim());
        if (statusFilter === 'borrowed' && isReturned) return false;
        if (statusFilter === 'returned' && !isReturned) return false;
        if (engineerFilter !== 'All' && r.engineer !== engineerFilter) return false;
        if (q) {
          const hay = [
            r.irrsId,
            r.sparepart,
            r.hospital,
            r.product,
            r.equipment,
            r.serial,
            r.waybill,
            r.engineer,
            r.day
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [records, statusFilter, engineerFilter, searchQuery]);

  const handleSubmitWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetSpreadsheetId || !accessToken) return;
    if (!formData.sparepart.trim() || !formData.hospital.trim() || !formData.equipment.trim() || !formData.engineer.trim()) {
      setError('กรุณากรอกชื่ออะไหล่ โรงพยาบาล รุ่นเครื่อง และช่างผู้เบิกให้ครบถ้วน');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const saved = await appendIRRSRecord(
        targetSpreadsheetId,
        effectiveToken,
        formData,
        getQrBaseOrigin()
      );
      setRecords((prev) => [...prev, saved]);
      setFormData({
        sparepart: '',
        hospital: '',
        product: formData.product,
        equipment: '',
        serial: '',
        waybill: '',
        engineer: ''
      });
      setShowWithdrawForm(false);
      setSuccessMsg(`บันทึกการเบิกสินค้า ${saved.irrsId} เรียบร้อยแล้ว`);
      setQrModalRecord(saved);
    } catch (err: any) {
      setError(err?.message || 'บันทึกข้อมูลไม่สำเร็จ');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmReturn = async (record: IRRSRecord) => {
    if (!targetSpreadsheetId) return;
    setIsReturning(true);
    setError(null);
    try {
      const today = formatLocalDateYMD(new Date());
      await markIRRSRecordReturned(targetSpreadsheetId, effectiveToken, record, today);
      setRecords((prev) =>
        prev.map((r) => (r.irrsId === record.irrsId ? { ...r, dayreturn: today } : r))
      );
      setScannedRecord((prev) =>
        prev && prev.irrsId === record.irrsId ? { ...prev, dayreturn: today } : prev
      );
      setSuccessMsg(`บันทึกการคืนสินค้า ${record.irrsId} วันที่ ${today} ลงใน Google Sheet เรียบร้อยแล้ว`);
    } catch (err: any) {
      setError(err?.message || 'บันทึกวันที่คืนสินค้าไม่สำเร็จ');
    } finally {
      setIsReturning(false);
    }
  };

  const handleDownloadStickerPng = async (record: IRRSRecord) => {
    if (!qrDataUrl) return;
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 580;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);

    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 70, 32, 340, 340);
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.font = 'bold 26px monospace';
      ctx.fillText(record.irrsId, canvas.width / 2, 412);

      ctx.font = 'bold 18px sans-serif';
      ctx.fillStyle = '#1e293b';
      ctx.fillText(record.sparepart.slice(0, 36), canvas.width / 2, 448);

      ctx.font = '15px sans-serif';
      ctx.fillStyle = '#475569';
      ctx.fillText(`${record.hospital.slice(0, 38)}`, canvas.width / 2, 480);
      ctx.fillText(
        `${record.product} · ${record.equipment} · S/N: ${record.serial || '-'}`,
        canvas.width / 2,
        508
      );
      ctx.fillText(
        `Waybill: ${record.waybill || '-'} · ช่าง: ${record.engineer}`,
        canvas.width / 2,
        536
      );

      const link = document.createElement('a');
      link.download = `${record.irrsId}-QR.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.src = qrDataUrl;
  };

  const handlePrintSticker = (record: IRRSRecord) => {
    if (!qrDataUrl) return;
    const printWin = window.open('', '_blank', 'width=480,height=640');
    if (!printWin) return;
    printWin.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${record.irrsId} QR Sticker</title>
          <style>
            body { font-family: sans-serif; margin: 0; padding: 24px; text-align: center; color: #0f172a; }
            .card { border: 1.5px solid #cbd5e1; border-radius: 10px; padding: 20px; max-width: 340px; margin: 0 auto; }
            img { width: 240px; height: 240px; display: block; margin: 0 auto 12px; }
            .id { font-family: monospace; font-size: 22px; font-weight: 700; margin-bottom: 6px; }
            .part { font-size: 15px; font-weight: 700; margin-bottom: 6px; }
            .meta { font-size: 12px; color: #475569; line-height: 1.5; }
            @media print { body { padding: 0; } .no-print { display: none; } }
          </style>
        </head>
        <body>
          <div class="card">
            <img src="${qrDataUrl}" alt="${record.irrsId}" />
            <div class="id">${record.irrsId}</div>
            <div class="part">${record.sparepart}</div>
            <div class="meta">
              <div>${record.hospital}</div>
              <div>${record.product} · ${record.equipment}</div>
              <div>Serial: ${record.serial || '-'} · Waybill: ${record.waybill || '-'}</div>
              <div>ผู้เบิก: ${record.engineer} (${record.day} ${record.time})</div>
            </div>
          </div>
          <script>window.onload = function(){ window.print(); };</script>
        </body>
      </html>
    `);
    printWin.document.close();
  };

  const handleCopyQrLink = (record: IRRSRecord) => {
    const url = getCanonicalQrUrl(record);
    navigator.clipboard.writeText(url).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    });
  };

  const closeScanModal = () => {
    stopCamera();
    setScanModalOpen(false);
    setScannedRecord(null);
    setScanNotFoundId(null);
    setCameraError(null);
    if (onClearInitialScanId) {
      onClearInitialScanId();
    }
    // Clean URL query param if present without reload
    if (window.location.search.includes('irrsId=')) {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('irrsId');
      window.history.replaceState({}, '', nextUrl.pathname + nextUrl.search);
    }
  };

  // Dedicated zero-login standalone Scan-to-Return screen when user scans QR URL (?irrsId=...)
  if (standaloneScanMode && initialScanId) {
    const cleanScanId = extractIrrsIdFromScan(initialScanId);
    const activeRec =
      scannedRecord ||
      records.find((r) => r.irrsId.toUpperCase() === cleanScanId.toUpperCase()) ||
      null;

    return (
      <div className="min-h-dvh bg-slate-100 flex flex-col items-center justify-center p-4 pb-safe">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-lg overflow-hidden">
          <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
                <PackageCheck className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-sm font-bold leading-tight">IRRS - คืนสินค้า / อะไหล่</h1>
                <p className="text-[11px] text-slate-300 font-mono tabular-nums">{cleanScanId}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadRecords}
              disabled={isLoading}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer disabled:opacity-50"
              title="รีเฟรชข้อมูล"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="p-5 space-y-4">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-start gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {isLoading ? (
              <div className="py-10 text-center space-y-3">
                <Loader2 className="w-8 h-8 animate-spin text-blue-600 mx-auto" />
                <p className="text-xs text-slate-500 font-medium">
                  กำลังดึงข้อมูลรายการ {cleanScanId} จาก Google Sheet...
                </p>
              </div>
            ) : !activeRec ? (
              <div className="p-5 bg-amber-50 border border-amber-200 rounded-xl text-center space-y-2">
                <AlertCircle className="w-8 h-8 text-amber-600 mx-auto" />
                <h2 className="text-sm font-bold text-slate-900">ไม่พบรายการ {cleanScanId}</h2>
                <p className="text-xs text-slate-600">
                  กรุณาตรวจสอบว่ารหัส IRRS-ID นี้ถูกบันทึกลงใน Google Sheet PM All (แผ่นงาน IRRS) แล้ว
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                  <div>
                    <div className="text-[11px] text-slate-500">รหัสใบเบิกสินค้า</div>
                    <div className="text-xl font-bold font-mono text-slate-900 tabular-nums">
                      {activeRec.irrsId}
                    </div>
                  </div>
                  {activeRec.dayreturn ? (
                    <div className="text-right">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        คืนสินค้าแล้ว
                      </span>
                      <div className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
                        {activeRec.dayreturn}
                      </div>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700">
                      <Clock className="w-4 h-4" />
                      ยังไม่คืนสินค้า
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-4">
                  <div>
                    <div className="text-slate-400">วันที่เบิก (day)</div>
                    <div className="font-mono font-semibold text-slate-800 tabular-nums">{activeRec.day}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">เวลาเบิก (time)</div>
                    <div className="font-mono font-semibold text-slate-800 tabular-nums">{activeRec.time}</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-400">ชื่ออะไหล่ (sparepart)</div>
                    <div className="font-bold text-slate-900 text-sm mt-0.5">{activeRec.sparepart}</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-400">โรงพยาบาล (hospital)</div>
                    <div className="font-semibold text-slate-800 mt-0.5">{activeRec.hospital}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">ประเภท (product)</div>
                    <div className="font-semibold text-slate-800">{activeRec.product}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">รุ่นเครื่อง (equipment)</div>
                    <div className="font-semibold text-slate-800">{activeRec.equipment}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">หมายเลขเครื่อง (serial)</div>
                    <div className="font-mono font-semibold text-slate-800 tabular-nums">
                      {activeRec.serial || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Waybill</div>
                    <div className="font-mono font-semibold text-slate-800 tabular-nums">
                      {activeRec.waybill || '-'}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-400">ช่างผู้เบิก (engineer)</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{activeRec.engineer}</div>
                  </div>
                </div>

                {activeRec.dayreturn ? (
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2 font-bold">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    <span>บันทึกวันที่คืนสินค้า ({activeRec.dayreturn}) เรียบร้อยแล้ว</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isReturning}
                    onClick={() => handleConfirmReturn(activeRec)}
                    className="w-full min-h-[52px] px-4 py-3.5 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 shadow-sm"
                  >
                    {isReturning ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5" />
                    )}
                    <span>
                      {isReturning
                        ? 'กำลังบันทึกวันที่คืน...'
                        : `กดยืนยันคืนสินค้า (${formatLocalDateYMD(new Date())})`}
                    </span>
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => onExitStandalone && onExitStandalone('irrs')}
                className="min-h-[44px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold cursor-pointer"
              >
                ดูรายการ IRRS ทั้งหมด
              </button>
              <button
                type="button"
                onClick={() => onExitStandalone && onExitStandalone('dashboard')}
                className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                เข้าหน้าหลักระบบ
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Top Action Header */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-slate-900">IRRS - เบิก/คืน สินค้า</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            บันทึกเบิกอะไหล่พร้อมสร้าง QR Code สำหรับสแกนยืนยันคืนสินค้า · Google Sheet: PM All / IRRS
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadRecords}
            disabled={isLoading}
            className="min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            title="รีเฟรชข้อมูล"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">รีเฟรช</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setScanInput('');
              setScannedRecord(null);
              setScanNotFoundId(null);
              setScanModalOpen(true);
            }}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            <span>สแกน QR / คืนสินค้า</span>
          </button>

          <button
            type="button"
            onClick={() => setShowWithdrawForm((v) => !v)}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showWithdrawForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showWithdrawForm ? 'ปิดฟอร์มเบิก' : 'เบิกสินค้าใหม่'}</span>
          </button>
        </div>
      </div>

      {/* Feedback Alerts */}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-red-500 hover:text-red-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg(null)} className="text-emerald-600 hover:text-emerald-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">รายการเบิกทั้งหมด</p>
          <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">{stats.total}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3">
          <p className="text-[11px] font-medium text-amber-700">ค้างคืน (ยังไม่คืน)</p>
          <p className="text-2xl font-bold text-amber-600 font-mono tabular-nums mt-0.5">{stats.borrowed}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3">
          <p className="text-[11px] font-medium text-emerald-700">คืนสินค้าแล้ว</p>
          <p className="text-2xl font-bold text-emerald-600 font-mono tabular-nums mt-0.5">{stats.returned}</p>
        </div>
      </div>

      {/* Withdrawal Form Panel */}
      {showWithdrawForm && (
        <form
          onSubmit={handleSubmitWithdraw}
          className="bg-white border border-slate-200 rounded-lg p-4 md:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-sm font-bold text-slate-900">ฟอร์มเบิกอะไหล่ / สินค้า (IRRS)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                รหัส IRRS-ID วันที่ และเวลา จะบันทึกอัตโนมัติตามเวลาจริงเมื่อกดบันทึก
              </p>
            </div>
            <div className="text-xs text-slate-600 font-mono tabular-nums">
              <span>รหัสถัดไป: </span>
              <strong className="text-blue-700">{nextPreviewId}</strong>
              <span className="mx-1.5 text-slate-300">·</span>
              <span>{formatLocalDateYMD(nowClock)}</span>
              <span className="mx-1.5 text-slate-300">·</span>
              <span>{formatLocalTimeHMS(nowClock)}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* 1.4 sparepart */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ชื่ออะไหล่ (Sparepart) <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.sparepart}
                onChange={(e) => setFormData({ ...formData, sparepart: e.target.value })}
                placeholder="เช่น High Voltage Cable, Probe S5-1"
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              />
            </div>

            {/* 1.5 hospital */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ชื่อโรงพยาบาล (Hospital) <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                list="irrs-hospital-suggestions"
                value={formData.hospital}
                onChange={(e) => setFormData({ ...formData, hospital: e.target.value })}
                placeholder="พิมพ์ชื่อโรงพยาบาล"
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              />
              <datalist id="irrs-hospital-suggestions">
                {(settings.hospitals || []).map((h) => (
                  <option key={h} value={h} />
                ))}
              </datalist>
            </div>

            {/* 1.6 product */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ประเภทเครื่อง (Product) <span className="text-red-500">*</span>
              </label>
              <select
                value={formData.product}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    product: e.target.value as 'C-ARM' | 'Ultrasound',
                    equipment: ''
                  })
                }
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              >
                {PRODUCT_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* 1.7 equipment */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                รุ่นเครื่อง (Equipment) <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={formData.equipment}
                onChange={(e) => setFormData({ ...formData, equipment: e.target.value })}
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              >
                <option value="">-- เลือกรุ่น ({formData.product}) --</option>
                {equipmentOptions.map((eq) => (
                  <option key={eq} value={eq}>
                    {eq}
                  </option>
                ))}
              </select>
            </div>

            {/* 1.8 serial */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                หมายเลขเครื่อง (Serial Number)
              </label>
              <input
                type="text"
                value={formData.serial}
                onChange={(e) => setFormData({ ...formData, serial: e.target.value })}
                placeholder="กรอก Serial Number"
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm sm:text-xs text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              />
            </div>

            {/* 1.9 waybill */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                เลขที่ Waybill (Waybill)
              </label>
              <input
                type="text"
                value={formData.waybill}
                onChange={(e) => setFormData({ ...formData, waybill: e.target.value })}
                placeholder="กรอกเลขที่อะไหล่ / Waybill"
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm sm:text-xs text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              />
            </div>

            {/* 1.10 engineer */}
            <div className="md:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ช่างผู้เบิกสินค้า (Engineer) <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={formData.engineer}
                onChange={(e) => setFormData({ ...formData, engineer: e.target.value })}
                className="w-full md:max-w-sm min-h-[44px] sm:min-h-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              >
                <option value="">-- เลือกช่างผู้เบิก --</option>
                {IRRS_ENGINEERS.map((eng) => (
                  <option key={eng} value={eng}>
                    {eng}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowWithdrawForm(false)}
              className="min-h-[44px] sm:min-h-0 px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] sm:min-h-0 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
              <span>{isSubmitting ? 'กำลังบันทึก...' : 'บันทึกเบิกสินค้า & สร้าง QR Code'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Search & Segmented Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ค้นหา IRRS-ID, อะไหล่, โรงพยาบาล, รุ่น, S/N, Waybill, ช่าง..."
            className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm sm:text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: `ทั้งหมด (${stats.total})` },
              { id: 'borrowed', label: `ค้างคืน (${stats.borrowed})` },
              { id: 'returned', label: `คืนแล้ว (${stats.returned})` }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id as any)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={engineerFilter}
            onChange={(e) => setEngineerFilter(e.target.value)}
            className="min-h-[38px] px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="All">ช่างทุกคน</option>
            {IRRS_ENGINEERS.map((eng) => (
              <option key={eng} value={eng}>
                {eng}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Records List: Loading / Empty / Desktop Table / Mobile Cards */}
      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-11 bg-slate-100 rounded animate-pulse" />
          ))}
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
          <PackageCheck className="w-10 h-10 text-slate-300 mx-auto" />
          <div>
            <h3 className="text-sm font-bold text-slate-800">
              {records.length === 0 ? 'ยังไม่มีรายการเบิกสินค้าในระบบ IRRS' : 'ไม่พบรายการที่ตรงกับเงื่อนไข'}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {records.length === 0
                ? 'เริ่มต้นด้วยการกดปุ่มเบิกสินค้าใหม่ เพื่อสร้างรหัส IRRS-ID และ QR Code'
                : 'ลองเปลี่ยนคำค้นหาหรือตัวกรองสถานะ'}
            </p>
          </div>
          {records.length === 0 && (
            <button
              type="button"
              onClick={() => setShowWithdrawForm(true)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>เบิกสินค้าใหม่</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                    <th className="py-2.5 px-3 whitespace-nowrap">IRRS-ID</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">วันที่ / เวลาเบิก</th>
                    <th className="py-2.5 px-3">อะไหล่ (Sparepart)</th>
                    <th className="py-2.5 px-3">โรงพยาบาล</th>
                    <th className="py-2.5 px-3">เครื่อง / รุ่น / S/N</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Waybill</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">ผู้เบิก</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">สถานะ / วันที่คืน</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">QR & จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredRecords.map((rec) => {
                    const isReturned = Boolean(rec.dayreturn && rec.dayreturn.trim());
                    return (
                      <tr key={rec.irrsId} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {rec.irrsId}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          <div>{rec.day}</div>
                          <div className="text-[11px] text-slate-400">{rec.time}</div>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 max-w-[200px]">
                          <div className="truncate" title={rec.sparepart}>
                            {rec.sparepart}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 max-w-[180px]">
                          <div className="truncate" title={rec.hospital}>
                            {rec.hospital}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          <div className="font-medium">
                            {rec.product} · {rec.equipment}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                            S/N: {rec.serial || '-'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {rec.waybill || '-'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {rec.engineer}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {isReturned ? (
                            <div className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span className="font-mono tabular-nums">คืนแล้ว {rec.dayreturn}</span>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 text-amber-700 font-semibold">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>ยังไม่คืน</span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setQrModalRecord(rec)}
                              className="p-1 border border-slate-200 rounded bg-white hover:border-blue-400 transition-colors cursor-pointer"
                              title="ดู / พิมพ์ QR Code"
                            >
                              {qrThumbnails[rec.irrsId] ? (
                                <img
                                  src={qrThumbnails[rec.irrsId]}
                                  alt={`QR ${rec.irrsId}`}
                                  className="w-7 h-7 block"
                                />
                              ) : (
                                <QrCode className="w-6 h-6 text-slate-700 p-0.5" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setScannedRecord(rec);
                                setScanInput(rec.irrsId);
                                setScanNotFoundId(null);
                                setScanModalOpen(true);
                              }}
                              className={`px-2.5 py-1.5 rounded text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                                isReturned
                                  ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
                              }`}
                            >
                              {isReturned ? 'รายละเอียด' : 'คืนสินค้า'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Touch Card List */}
          <div className="md:hidden space-y-3">
            {filteredRecords.map((rec) => {
              const isReturned = Boolean(rec.dayreturn && rec.dayreturn.trim());
              return (
                <div
                  key={rec.irrsId}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                        <span className="font-bold text-slate-900">{rec.irrsId}</span>
                        <span aria-hidden="true">·</span>
                        <span>{rec.day}</span>
                        <span aria-hidden="true">·</span>
                        <span>{rec.time}</span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 mt-1">{rec.sparepart}</h3>
                      <p className="text-xs text-slate-600 mt-0.5">{rec.hospital}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setQrModalRecord(rec)}
                      className="p-1.5 border border-slate-200 rounded-lg bg-slate-50 shrink-0 cursor-pointer"
                      aria-label={`ดู QR ${rec.irrsId}`}
                    >
                      {qrThumbnails[rec.irrsId] ? (
                        <img
                          src={qrThumbnails[rec.irrsId]}
                          alt={`QR ${rec.irrsId}`}
                          className="w-11 h-11 block"
                        />
                      ) : (
                        <QrCode className="w-10 h-10 text-slate-700" />
                      )}
                    </button>
                  </div>

                  <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 space-y-1">
                    <div>
                      <span className="text-slate-400">เครื่อง: </span>
                      <span className="font-medium text-slate-800">
                        {rec.product} · {rec.equipment}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums">
                      <span>S/N: {rec.serial || '-'}</span>
                      <span>Waybill: {rec.waybill || '-'}</span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span>ผู้เบิก: {rec.engineer}</span>
                      {isReturned ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold font-mono tabular-nums">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          คืนแล้ว {rec.dayreturn}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                          <Clock className="w-3.5 h-3.5" />
                          ยังไม่คืน
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setQrModalRecord(rec)}
                      className="min-h-[44px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>ดู / พิมพ์ QR</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setScannedRecord(rec);
                        setScanInput(rec.irrsId);
                        setScanNotFoundId(null);
                        setScanModalOpen(true);
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        isReturned
                          ? 'bg-slate-900 text-white'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                      <span>{isReturned ? 'ดูใบเบิก/คืน' : 'กดคืนสินค้า'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* QR Code Sticker Modal */}
      {qrModalRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setQrModalRecord(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">QR Code สำหรับสแกนคืนสินค้า</h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">{qrModalRecord.irrsId}</p>
              </div>
              <button
                type="button"
                onClick={() => setQrModalRecord(null)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center space-y-2">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR ${qrModalRecord.irrsId}`}
                  className="w-52 h-52 mx-auto rounded bg-white p-2 border border-slate-200"
                />
              ) : (
                <div className="w-52 h-52 mx-auto flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
                </div>
              )}
              <div className="font-mono font-bold text-base text-slate-900 tabular-nums">
                {qrModalRecord.irrsId}
              </div>
              <div className="text-xs font-semibold text-slate-800">{qrModalRecord.sparepart}</div>
              <div className="text-[11px] text-slate-500 space-y-0.5">
                <div>{qrModalRecord.hospital}</div>
                <div>
                  {qrModalRecord.product} · {qrModalRecord.equipment} · S/N: {qrModalRecord.serial || '-'}
                </div>
                <div>
                  Waybill: {qrModalRecord.waybill || '-'} · ช่าง: {qrModalRecord.engineer}
                </div>
                <div className="pt-1 font-mono text-[10px] text-blue-700 break-all">
                  {getCanonicalQrUrl(qrModalRecord)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleDownloadStickerPng(qrModalRecord)}
                className="min-h-[44px] px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>ดาวน์โหลด QR PNG</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrintSticker(qrModalRecord)}
                className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>พิมพ์สติกเกอร์</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopyQrLink(qrModalRecord)}
                className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์ QR'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const rec = qrModalRecord;
                  setQrModalRecord(null);
                  setScannedRecord(rec);
                  setScanInput(rec.irrsId);
                  setScanNotFoundId(null);
                  setScanModalOpen(true);
                }}
                className="min-h-[44px] px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>เปิดหน้าคืนสินค้า</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR Scan & Return Confirmation Modal */}
      {scanModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={closeScanModal}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">สแกน QR / ยืนยันคืนสินค้า (IRRS)</h3>
                <p className="text-xs text-slate-500">ตรวจสอบข้อมูลใบเบิกและกดยืนยันวันที่คืนสินค้า</p>
              </div>
              <button
                type="button"
                onClick={closeScanModal}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scanner Controls & Manual Lookup */}
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleLookupIrrsId(scanInput);
                    }
                  }}
                  placeholder="กรอกรหัส IRRS-ID เช่น IRRS0011126"
                  className="flex-1 min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => handleLookupIrrsId(scanInput)}
                  className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  ค้นหา
                </button>
                <button
                  type="button"
                  onClick={cameraActive ? stopCamera : startCameraScanner}
                  className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    cameraActive
                      ? 'bg-red-600 text-white'
                      : 'bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100'
                  }`}
                >
                  <Camera className="w-4 h-4" />
                  <span>{cameraActive ? 'ปิดกล้อง' : 'เปิดกล้องสแกน'}</span>
                </button>
              </div>

              {cameraActive && (
                <div className="rounded-xl overflow-hidden border border-slate-300 bg-black aspect-video relative">
                  <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
                  <div className="absolute bottom-2 inset-x-0 text-center">
                    <span className="px-3 py-1 bg-black/70 text-white text-[11px] rounded">
                      ส่องกล้องไปที่ QR Code ของรายการ IRRS
                    </span>
                  </div>
                </div>
              )}

              {cameraError && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                  {cameraError}
                </p>
              )}
            </div>

            {/* Scanned Record Detail Sheet */}
            {scanNotFoundId && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>ไม่พบข้อมูลรหัส <strong>{scanNotFoundId}</strong> ในแผ่นงาน IRRS</span>
              </div>
            )}

            {scannedRecord && (
              <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/70">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                  <div>
                    <span className="text-[11px] text-slate-500">รหัสรายการเบิก</span>
                    <div className="text-lg font-bold font-mono text-slate-900 tabular-nums">
                      {scannedRecord.irrsId}
                    </div>
                  </div>
                  {scannedRecord.dayreturn ? (
                    <div className="text-right">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        คืนสินค้าแล้ว
                      </span>
                      <div className="text-xs font-mono text-emerald-700 tabular-nums">
                        {scannedRecord.dayreturn}
                      </div>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700">
                      <Clock className="w-4 h-4" />
                      รอคืนสินค้า
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                  <div>
                    <div className="text-slate-400">วันที่เบิก (day)</div>
                    <div className="font-mono font-semibold text-slate-800 tabular-nums">{scannedRecord.day}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">เวลาเบิก (time)</div>
                    <div className="font-mono font-semibold text-slate-800 tabular-nums">{scannedRecord.time}</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-400">อะไหล่ (sparepart)</div>
                    <div className="font-bold text-slate-900 text-sm">{scannedRecord.sparepart}</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-400">โรงพยาบาล (hospital)</div>
                    <div className="font-semibold text-slate-800">{scannedRecord.hospital}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">ประเภท (product)</div>
                    <div className="font-semibold text-slate-800">{scannedRecord.product}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">รุ่นเครื่อง (equipment)</div>
                    <div className="font-semibold text-slate-800">{scannedRecord.equipment}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">หมายเลขเครื่อง (serial)</div>
                    <div className="font-mono font-semibold text-slate-800 tabular-nums">
                      {scannedRecord.serial || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Waybill</div>
                    <div className="font-mono font-semibold text-slate-800 tabular-nums">
                      {scannedRecord.waybill || '-'}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-400">ช่างผู้เบิก (engineer)</div>
                    <div className="font-semibold text-slate-900">{scannedRecord.engineer}</div>
                  </div>
                </div>

                {scannedRecord.dayreturn ? (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      บันทึกการคืนสินค้าลงช่อง dayreturn เรียบร้อยแล้ว ({scannedRecord.dayreturn})
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isReturning}
                    onClick={() => handleConfirmReturn(scannedRecord)}
                    className="w-full min-h-[48px] px-4 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 shadow-sm"
                  >
                    {isReturning ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5" />
                    )}
                    <span>
                      {isReturning
                        ? 'กำลังบันทึกวันที่คืน...'
                        : `กดยืนยันคืนสินค้า (บันทึกวันที่ ${formatLocalDateYMD(new Date())})`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
