import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Lock, ShieldCheck, Delete, Eye, EyeOff, ArrowLeft, AlertCircle, Loader2 } from 'lucide-react';

interface ServiceReportPinGateProps {
  title?: string;
  subtitle?: string;
  onUnlock: () => void;
  onCancel: () => void;
}

const PIN_LENGTH = 6;

export default function ServiceReportPinGate({
  title = 'Service Report (สรุปงานช่าง)',
  subtitle = 'กรุณากรอกรหัส PIN 6 หลัก เพื่อเข้าดูข้อมูลรายงาน',
  onUnlock,
  onCancel
}: ServiceReportPinGateProps) {
  const [digits, setDigits] = useState<string[]>(Array(PIN_LENGTH).fill(''));
  const [showPin, setShowPin] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [isShaking, setIsShaking] = useState(false);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds(prev => {
        if (prev <= 1) {
          setError(null);
          setTimeout(() => inputRefs.current[0]?.focus(), 50);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  const triggerShake = () => {
    setIsShaking(true);
    window.setTimeout(() => setIsShaking(false), 450);
  };

  const clearDigitsAndFocus = useCallback(() => {
    setDigits(Array(PIN_LENGTH).fill(''));
    window.setTimeout(() => inputRefs.current[0]?.focus(), 40);
  }, []);

  const verifyPin = useCallback(async (pin: string) => {
    if (isSubmittingRef.current || lockoutSeconds > 0 || pin.length !== PIN_LENGTH) return;
    isSubmittingRef.current = true;
    setIsVerifying(true);
    setError(null);

    try {
      const res = await fetch('/api/service-report/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin })
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data?.ok) {
        onUnlock();
        return;
      }

      if (res.status === 429 && Number(data?.retryAfterSeconds) > 0) {
        setLockoutSeconds(Number(data.retryAfterSeconds));
      }

      setError(data?.error || 'รหัส PIN ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
      triggerShake();
      clearDigitsAndFocus();
    } catch {
      setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อตรวจสอบรหัส PIN ได้ กรุณาลองใหม่อีกครั้ง');
      triggerShake();
      clearDigitsAndFocus();
    } finally {
      setIsVerifying(false);
      isSubmittingRef.current = false;
    }
  }, [clearDigitsAndFocus, lockoutSeconds, onUnlock]);

  const updateDigit = (index: number, value: string) => {
    if (isVerifying || lockoutSeconds > 0) return;
    const numeric = value.replace(/\D/g, '');

    if (!numeric) {
      setDigits(prev => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    // Handle multi-digit paste or fast mobile autofill
    if (numeric.length > 1) {
      const next = Array(PIN_LENGTH).fill('');
      for (let i = 0; i < Math.min(numeric.length, PIN_LENGTH); i++) {
        next[i] = numeric[i];
      }
      setDigits(next);
      setError(null);
      const focusIdx = Math.min(numeric.length, PIN_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
      if (numeric.length >= PIN_LENGTH) {
        void verifyPin(next.join(''));
      }
      return;
    }

    const next = [...digits];
    next[index] = numeric;
    setDigits(next);
    setError(null);

    if (index < PIN_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }

    if (next.every(d => d !== '')) {
      void verifyPin(next.join(''));
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits];
        next[index] = '';
        setDigits(next);
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < PIN_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === 'Enter' && digits.every(d => d !== '')) {
      void verifyPin(digits.join(''));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '');
    if (!pasted) return;
    e.preventDefault();
    updateDigit(0, pasted);
  };

  const handleKeypadPress = (num: string) => {
    if (isVerifying || lockoutSeconds > 0) return;
    const emptyIdx = digits.findIndex(d => d === '');
    if (emptyIdx === -1) return;
    updateDigit(emptyIdx, num);
  };

  const handleKeypadBackspace = () => {
    if (isVerifying || lockoutSeconds > 0) return;
    for (let i = PIN_LENGTH - 1; i >= 0; i--) {
      if (digits[i] !== '') {
        const next = [...digits];
        next[i] = '';
        setDigits(next);
        inputRefs.current[i]?.focus();
        break;
      }
    }
  };

  const handleKeypadClear = () => {
    if (isVerifying || lockoutSeconds > 0) return;
    setError(null);
    clearDigitsAndFocus();
  };

  const isDisabled = isVerifying || lockoutSeconds > 0;
  const enteredPin = digits.join('');

  return (
    <div className="min-h-[calc(100dvh-10rem)] flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl shadow-slate-900/5 overflow-hidden">
        {/* Top Accent Header */}
        <div className="bg-slate-900 px-6 py-6 text-center relative">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center mb-3 shadow-inner">
            <Lock className="w-7 h-7 text-emerald-400" />
          </div>
          <h2 className="text-lg font-bold text-white tracking-tight">
            {title}
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            {subtitle}
          </p>
        </div>

        {/* Body */}
        <div className="p-6">
          {/* 6-Digit PIN Inputs */}
          <div
            className={`flex items-center justify-center gap-2 sm:gap-2.5 transition-transform ${
              isShaking ? 'animate-[pin-shake_0.35s_ease-in-out]' : ''
            }`}
          >
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={el => { inputRefs.current[index] = el; }}
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={PIN_LENGTH}
                value={digit}
                disabled={isDisabled}
                onChange={e => updateDigit(index, e.target.value)}
                onKeyDown={e => handleKeyDown(index, e)}
                onPaste={handlePaste}
                aria-label={`PIN digit ${index + 1}`}
                className={`w-11 h-13 sm:w-12 sm:h-14 text-center text-xl font-bold rounded-xl border-2 outline-none transition-all ${
                  error && !isVerifying
                    ? 'border-rose-400 bg-rose-50/50 text-rose-700 focus:border-rose-500 focus:ring-2 focus:ring-rose-200'
                    : digit
                    ? 'border-emerald-500 bg-emerald-50/40 text-slate-900 focus:ring-2 focus:ring-emerald-200'
                    : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-200'
                } disabled:opacity-60 disabled:cursor-not-allowed`}
              />
            ))}
          </div>

          {/* Toggle Show/Hide PIN */}
          <div className="mt-3 flex items-center justify-center">
            <button
              type="button"
              onClick={() => setShowPin(prev => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-700 cursor-pointer transition-colors"
            >
              {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPin ? 'ซ่อนตัวเลข' : 'แสดงตัวเลข'}</span>
            </button>
          </div>

          {/* Feedback Area */}
          <div className="min-h-[40px] mt-3 flex items-center justify-center">
            {isVerifying ? (
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>กำลังตรวจสอบรหัส PIN...</span>
              </div>
            ) : lockoutSeconds > 0 ? (
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg text-center">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>ระงับชั่วคราว กรุณารอ {lockoutSeconds} วินาที</span>
              </div>
            ) : error ? (
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg text-center">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>ข้อมูลนี้ถูกป้องกันด้วยรหัสผ่าน 6 หลัก</span>
              </div>
            )}
          </div>

          {/* Touch-Friendly Numeric Keypad */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(num => (
              <button
                key={num}
                type="button"
                disabled={isDisabled}
                onClick={() => handleKeypadPress(num)}
                className="h-12 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 active:scale-[0.97] text-lg font-bold text-slate-800 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {num}
              </button>
            ))}
            <button
              type="button"
              disabled={isDisabled || enteredPin.length === 0}
              onClick={handleKeypadClear}
              className="h-12 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-xs font-bold text-slate-500 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              ล้างค่า
            </button>
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => handleKeypadPress('0')}
              className="h-12 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 active:scale-[0.97] text-lg font-bold text-slate-800 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              0
            </button>
            <button
              type="button"
              disabled={isDisabled || enteredPin.length === 0}
              onClick={handleKeypadBackspace}
              aria-label="ลบตัวเลขล่าสุด"
              className="h-12 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 flex items-center justify-center text-slate-600 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>

          {/* Primary Confirm + Back Actions */}
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              disabled={isDisabled || enteredPin.length !== PIN_LENGTH}
              onClick={() => void verifyPin(enteredPin)}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isVerifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังตรวจสอบ...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>ยืนยันเข้าดูรายงาน</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onCancel}
              className="w-full h-10 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>กลับหน้า Dashboard Overview</span>
            </button>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes pin-shake {
          0%, 100% { transform: translateX(0); }
          20%, 60% { transform: translateX(-6px); }
          40%, 80% { transform: translateX(6px); }
        }
      `}</style>
    </div>
  );
}
