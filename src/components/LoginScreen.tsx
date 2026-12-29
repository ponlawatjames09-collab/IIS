import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Lock,
  ShieldCheck,
  KeyRound,
  UserCheck,
  RefreshCw,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Delete,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Mail
} from 'lucide-react';
import { AuthenticatedEngineer } from '../types';

interface LoginScreenProps {
  onLoginSuccess: (user: AuthenticatedEngineer, sessionToken: string) => void;
}

const PIN_LENGTH = 6;

export default function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
  const [engineers, setEngineers] = useState<AuthenticatedEngineer[]>([]);
  const [isLoadingEngineers, setIsLoadingEngineers] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedName, setSelectedName] = useState<string>('');

  // Login step state
  const [digits, setDigits] = useState<string[]>(Array(PIN_LENGTH).fill(''));
  const [showPin, setShowPin] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [isShaking, setIsShaking] = useState(false);

  // Forced first-time PIN change step state
  const [changeMode, setChangeMode] = useState(false);
  const [changeToken, setChangeToken] = useState<string>('');
  const [pendingUser, setPendingUser] = useState<AuthenticatedEngineer | null>(null);
  const [changeStage, setChangeStage] = useState<'new' | 'confirm'>('new');
  const [newPinDigits, setNewPinDigits] = useState<string[]>(Array(PIN_LENGTH).fill(''));
  const [confirmPinDigits, setConfirmPinDigits] = useState<string[]>(Array(PIN_LENGTH).fill(''));
  const [changeSuccessMsg, setChangeSuccessMsg] = useState<string | null>(null);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const isSubmittingRef = useRef(false);

  const selectedEngineer = engineers.find((e) => e.engineerName === selectedName) || null;

  const loadEngineers = useCallback(async () => {
    setIsLoadingEngineers(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/auth/engineers');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'ไม่สามารถโหลดรายชื่อผู้ใช้งานได้');
      }
      const list: AuthenticatedEngineer[] = Array.isArray(data.engineers) ? data.engineers : [];
      setEngineers(list);
      setSelectedName((prev) => (prev && list.some((e) => e.engineerName === prev) ? prev : ''));
    } catch (err: any) {
      setLoadError(err?.message || 'เชื่อมต่อเซิร์ฟเวอร์เพื่อดึงรายชื่อผู้ใช้งานไม่สำเร็จ');
    } finally {
      setIsLoadingEngineers(false);
    }
  }, []);

  useEffect(() => {
    void loadEngineers();
  }, [loadEngineers]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          setError(null);
          window.setTimeout(() => inputRefs.current[0]?.focus(), 50);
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

  const focusFirstInput = () => {
    window.setTimeout(() => inputRefs.current[0]?.focus(), 60);
  };

  const activeDigits = changeMode ? (changeStage === 'new' ? newPinDigits : confirmPinDigits) : digits;
  const setActiveDigits = (updater: string[] | ((prev: string[]) => string[])) => {
    if (changeMode) {
      if (changeStage === 'new') {
        setNewPinDigits(updater);
      } else {
        setConfirmPinDigits(updater);
      }
    } else {
      setDigits(updater);
    }
  };

  const resetActiveDigits = useCallback(() => {
    if (changeMode) {
      if (changeStage === 'new') {
        setNewPinDigits(Array(PIN_LENGTH).fill(''));
      } else {
        setConfirmPinDigits(Array(PIN_LENGTH).fill(''));
      }
    } else {
      setDigits(Array(PIN_LENGTH).fill(''));
    }
    focusFirstInput();
  }, [changeMode, changeStage]);

  const submitLogin = useCallback(async (pin: string) => {
    if (isSubmittingRef.current || lockoutSeconds > 0 || pin.length !== PIN_LENGTH) return;
    if (!selectedName) {
      setError('กรุณาเลือกผู้เข้าใช้งานก่อนกรอกรหัส PIN');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engineerName: selectedName, pin })
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data?.ok) {
        if (data.requiresPinChange && data.changeToken && data.user) {
          setPendingUser(data.user);
          setChangeToken(data.changeToken);
          setChangeMode(true);
          setChangeStage('new');
          setNewPinDigits(Array(PIN_LENGTH).fill(''));
          setConfirmPinDigits(Array(PIN_LENGTH).fill(''));
          setDigits(Array(PIN_LENGTH).fill(''));
          setError(null);
          focusFirstInput();
          return;
        }
        if (data.token && data.user) {
          onLoginSuccess(data.user, data.token);
          return;
        }
      }

      if (res.status === 429 && Number(data?.retryAfterSeconds) > 0) {
        setLockoutSeconds(Number(data.retryAfterSeconds));
      }

      setError(data?.error || 'รหัส PIN ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
      triggerShake();
      setDigits(Array(PIN_LENGTH).fill(''));
      focusFirstInput();
    } catch {
      setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อตรวจสอบรหัส PIN ได้ กรุณาลองใหม่อีกครั้ง');
      triggerShake();
      setDigits(Array(PIN_LENGTH).fill(''));
      focusFirstInput();
    } finally {
      setIsSubmitting(false);
      isSubmittingRef.current = false;
    }
  }, [lockoutSeconds, onLoginSuccess, selectedName]);

  const submitPinChange = useCallback(async (newPin: string, confirmPin: string) => {
    if (isSubmittingRef.current) return;
    if (newPin === '123456') {
      setError('ไม่สามารถใช้รหัสเริ่มต้น 123456 ได้ กรุณาตั้งรหัส PIN ส่วนตัวใหม่ 6 หลัก');
      setChangeStage('new');
      setNewPinDigits(Array(PIN_LENGTH).fill(''));
      setConfirmPinDigits(Array(PIN_LENGTH).fill(''));
      triggerShake();
      focusFirstInput();
      return;
    }
    if (newPin !== confirmPin) {
      setError('รหัส PIN ทั้ง 2 ครั้งไม่ตรงกัน กรุณากรอกยืนยันใหม่อีกครั้ง');
      setConfirmPinDigits(Array(PIN_LENGTH).fill(''));
      triggerShake();
      focusFirstInput();
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/change-pin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${changeToken}`
        },
        body: JSON.stringify({ newPin, confirmPin })
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data?.ok && data.token && data.user) {
        setChangeSuccessMsg('บันทึกรหัส PIN ใหม่ลงระบบสำเร็จ กำลังเข้าสู่ระบบ...');
        window.setTimeout(() => {
          onLoginSuccess(data.user, data.token);
        }, 700);
        return;
      }

      setError(data?.error || 'ไม่สามารถบันทึกรหัส PIN ใหม่ได้ กรุณาลองใหม่อีกครั้ง');
      triggerShake();
      if (res.status === 401 || res.status === 409) {
        // Session expired or already changed; return to login
        setChangeMode(false);
        setChangeToken('');
        setPendingUser(null);
        setDigits(Array(PIN_LENGTH).fill(''));
        void loadEngineers();
      } else {
        setConfirmPinDigits(Array(PIN_LENGTH).fill(''));
      }
      focusFirstInput();
    } catch {
      setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อบันทึกรหัส PIN ใหม่ได้ กรุณาลองใหม่อีกครั้ง');
      triggerShake();
    } finally {
      setIsSubmitting(false);
      isSubmittingRef.current = false;
    }
  }, [changeToken, loadEngineers, onLoginSuccess]);

  const handleDigitCompleted = useCallback((nextPin: string) => {
    if (!changeMode) {
      void submitLogin(nextPin);
      return;
    }

    if (changeStage === 'new') {
      if (nextPin === '123456') {
        setError('ไม่สามารถใช้รหัสเริ่มต้น 123456 ได้ กรุณาตั้งรหัส PIN ส่วนตัวใหม่ 6 หลัก');
        setNewPinDigits(Array(PIN_LENGTH).fill(''));
        triggerShake();
        focusFirstInput();
        return;
      }
      setError(null);
      setChangeStage('confirm');
      setConfirmPinDigits(Array(PIN_LENGTH).fill(''));
      focusFirstInput();
    } else {
      const firstPin = newPinDigits.join('');
      void submitPinChange(firstPin, nextPin);
    }
  }, [changeMode, changeStage, newPinDigits, submitLogin, submitPinChange]);

  const updateDigit = (index: number, value: string) => {
    if (isSubmitting || (!changeMode && lockoutSeconds > 0)) return;
    const numeric = value.replace(/\D/g, '');

    if (!numeric) {
      setActiveDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (numeric.length > 1) {
      const next = Array(PIN_LENGTH).fill('');
      for (let i = 0; i < Math.min(numeric.length, PIN_LENGTH); i++) {
        next[i] = numeric[i];
      }
      setActiveDigits(next);
      setError(null);
      const focusIdx = Math.min(numeric.length, PIN_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
      if (numeric.length >= PIN_LENGTH) {
        handleDigitCompleted(next.join(''));
      }
      return;
    }

    const next = [...activeDigits];
    next[index] = numeric;
    setActiveDigits(next);
    setError(null);

    if (index < PIN_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }

    if (next.every((d) => d !== '')) {
      handleDigitCompleted(next.join(''));
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (activeDigits[index]) {
        const next = [...activeDigits];
        next[index] = '';
        setActiveDigits(next);
      } else if (index > 0) {
        const next = [...activeDigits];
        next[index - 1] = '';
        setActiveDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < PIN_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === 'Enter' && activeDigits.every((d) => d !== '')) {
      handleDigitCompleted(activeDigits.join(''));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '');
    if (!pasted) return;
    e.preventDefault();
    updateDigit(0, pasted);
  };

  const handleKeypadPress = (num: string) => {
    if (isSubmitting || (!changeMode && lockoutSeconds > 0)) return;
    const emptyIdx = activeDigits.findIndex((d) => d === '');
    if (emptyIdx === -1) return;
    updateDigit(emptyIdx, num);
  };

  const handleKeypadBackspace = () => {
    if (isSubmitting || (!changeMode && lockoutSeconds > 0)) return;
    for (let i = PIN_LENGTH - 1; i >= 0; i--) {
      if (activeDigits[i] !== '') {
        const next = [...activeDigits];
        next[i] = '';
        setActiveDigits(next);
        inputRefs.current[i]?.focus();
        break;
      }
    }
  };

  const handleBackToLogin = () => {
    setChangeMode(false);
    setChangeToken('');
    setPendingUser(null);
    setChangeStage('new');
    setNewPinDigits(Array(PIN_LENGTH).fill(''));
    setConfirmPinDigits(Array(PIN_LENGTH).fill(''));
    setDigits(Array(PIN_LENGTH).fill(''));
    setError(null);
    setChangeSuccessMsg(null);
    focusFirstInput();
  };

  const isDisabled = isSubmitting || (!changeMode && lockoutSeconds > 0) || (!changeMode && (!selectedName || isLoadingEngineers));
  const enteredPin = activeDigits.join('');

  return (
    <div className="min-h-dvh bg-slate-950 flex items-center justify-center p-3 sm:p-6 font-sans relative overflow-hidden">
      {/* Subtle Background Accents */}
      <div className="pointer-events-none absolute -top-32 -left-32 w-96 h-96 rounded-full bg-blue-600/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-32 w-96 h-96 rounded-full bg-emerald-600/10 blur-3xl" />

      <div className="relative w-full max-w-md bg-white rounded-2xl border border-slate-200/80 shadow-2xl shadow-black/40 overflow-hidden">
        {/* Header Brand Strip */}
        <div className="bg-slate-900 px-6 py-6 text-center border-b border-slate-800">
          <div className="w-16 h-16 mx-auto rounded-full bg-white flex items-center justify-center shadow-lg shadow-amber-500/20 p-1 mb-3 overflow-hidden">
            <img
              src="/assets/aistudio/Image_1_2314e76e"
              alt="IIS Logo"
              className="w-full h-full object-contain rounded-full"
            />
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">IIS Service</h1>
          <p className="text-[11px] text-slate-400 font-mono mt-0.5">Innovative Imaging Systems</p>

          <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200">
            {changeMode ? (
              <>
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                <span>ตั้งรหัส PIN ส่วนตัวครั้งแรก</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-blue-400" />
                <span>เข้าสู่ระบบด้วยรหัส PIN 6 หลัก</span>
              </>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6">
          {!changeMode ? (
            <>
              {/* Engineer Dropdown Selector */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-engineer-select"
                    className="text-xs font-bold text-slate-700 flex items-center gap-1.5"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                    <span>ผู้ใช้งาน</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => void loadEngineers()}
                    disabled={isLoadingEngineers}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-blue-600 cursor-pointer disabled:opacity-50"
                    title="โหลดรายชื่อล่าสุดจาก Google Sheets"
                  >
                    <RefreshCw className={`w-3 h-3 ${isLoadingEngineers ? 'animate-spin' : ''}`} />
                    <span>รีเฟรช</span>
                  </button>
                </div>

                {loadError ? (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="font-semibold">{loadError}</p>
                      <button
                        type="button"
                        onClick={() => void loadEngineers()}
                        className="mt-1.5 text-[11px] font-bold underline cursor-pointer"
                      >
                        ลองโหลดใหม่อีกครั้ง
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    <select
                      id="login-engineer-select"
                      value={selectedName}
                      disabled={isLoadingEngineers || isSubmitting}
                      onChange={(e) => {
                        setSelectedName(e.target.value);
                        setDigits(Array(PIN_LENGTH).fill(''));
                        setError(null);
                        focusFirstInput();
                      }}
                      className="w-full appearance-none rounded-xl border border-slate-300 bg-slate-50 hover:bg-white focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 pl-3.5 pr-10 py-2.5 text-sm font-semibold text-slate-900 outline-none transition-all cursor-pointer disabled:opacity-60"
                    >
                      {isLoadingEngineers ? (
                        <option value="">กำลังโหลดรายชื่อจาก Google Sheets...</option>
                      ) : engineers.length === 0 ? (
                        <option value="">ไม่พบรายชื่อในแผ่นงาน Engineers</option>
                      ) : (
                        <>
                          <option value="">กรุณาเลือกผู้เข้าใช้งาน</option>
                          {engineers.map((eng) => (
                            <option key={eng.engineerName} value={eng.engineerName}>
                              {eng.engineerName}
                            </option>
                          ))}
                        </>
                      )}
                    </select>
                    <ChevronDown className="pointer-events-none w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                )}

                {selectedEngineer && (
                  <div className="mt-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1.5 text-slate-600 truncate min-w-0">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{selectedEngineer.email || 'ไม่ระบุอีเมล'}</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] shrink-0 ${
                        selectedEngineer.privilege === 'executive'
                          ? 'bg-purple-100 text-purple-700'
                          : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      {selectedEngineer.privilege}
                    </span>
                  </div>
                )}

                {selectedEngineer?.needsPinChange && (
                  <div className="mt-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800 font-medium flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>เข้าใช้ครั้งแรก: กรอก PIN เริ่มต้น <strong>123456</strong> เพื่อตั้งรหัสใหม่</span>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="mb-4">
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <div className="font-bold flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{pendingUser?.engineerName}</span>
                </div>
                <p className="text-[11px] text-amber-800 mt-1 leading-relaxed">
                  {changeStage === 'new'
                    ? 'กรุณาตั้งรหัส PIN ส่วนตัวใหม่ 6 หลัก (ห้ามใช้ 123456) เพื่อใช้เข้าสู่ระบบครั้งถัดไป'
                    : 'กรุณากรอกรหัส PIN ใหม่อีกครั้งเพื่อยืนยัน'}
                </p>
              </div>

              <div className="mt-2.5 flex items-center justify-center gap-2 text-[11px] font-bold">
                <span
                  className={`px-2.5 py-0.5 rounded-full ${
                    changeStage === 'new'
                      ? 'bg-amber-500 text-white'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  1. ตั้ง PIN ใหม่
                </span>
                <span className="text-slate-300">→</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full ${
                    changeStage === 'confirm'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  2. ยืนยัน PIN ใหม่
                </span>
              </div>
            </div>
          )}

          {/* 6-Digit PIN Boxes */}
          <div
            className={`flex items-center justify-center gap-2 sm:gap-2.5 ${
              isShaking ? 'animate-[login-shake_0.35s_ease-in-out]' : ''
            }`}
          >
            {activeDigits.map((digit, index) => (
              <input
                key={`${changeMode ? changeStage : 'login'}-${index}`}
                ref={(el) => { inputRefs.current[index] = el; }}
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="off"
                maxLength={PIN_LENGTH}
                value={digit}
                disabled={isDisabled}
                onChange={(e) => updateDigit(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                onPaste={handlePaste}
                aria-label={`PIN digit ${index + 1}`}
                className={`w-11 h-12 sm:w-12 sm:h-13 text-center text-xl font-bold rounded-xl border-2 outline-none transition-all ${
                  error && !isSubmitting
                    ? 'border-rose-400 bg-rose-50/50 text-rose-700 focus:border-rose-500 focus:ring-2 focus:ring-rose-200'
                    : digit
                    ? changeMode
                      ? 'border-amber-500 bg-amber-50/40 text-slate-900 focus:ring-2 focus:ring-amber-200'
                      : 'border-blue-500 bg-blue-50/40 text-slate-900 focus:ring-2 focus:ring-blue-200'
                    : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-200'
                } disabled:opacity-55 disabled:cursor-not-allowed`}
              />
            ))}
          </div>

          <div className="mt-2.5 flex items-center justify-center">
            <button
              type="button"
              onClick={() => setShowPin((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPin ? 'ซ่อนตัวเลข' : 'แสดงตัวเลข'}</span>
            </button>
          </div>

          {/* Feedback Message Area */}
          <div className="min-h-[38px] mt-2 flex items-center justify-center">
            {changeSuccessMsg ? (
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{changeSuccessMsg}</span>
              </div>
            ) : isSubmitting ? (
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{changeMode ? 'กำลังบันทึกรหัส PIN ใหม่...' : 'กำลังตรวจสอบรหัส PIN...'}</span>
              </div>
            ) : !changeMode && lockoutSeconds > 0 ? (
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg text-center">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>ระงับชั่วคราว กรุณารอ {lockoutSeconds} วินาที</span>
              </div>
            ) : error ? (
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg text-center">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>
                  {changeMode
                    ? 'รหัส PIN จะถูกเข้ารหัสและบันทึกลงฐานข้อมูลทันที'
                    : 'ยืนยันตัวตนจากฐานข้อมูล Engineers'}
                </span>
              </div>
            )}
          </div>

          {/* Numeric Keypad */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
              <button
                key={num}
                type="button"
                disabled={isDisabled}
                onClick={() => handleKeypadPress(num)}
                className="h-11 sm:h-12 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 active:scale-[0.97] text-lg font-bold text-slate-800 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {num}
              </button>
            ))}
            <button
              type="button"
              disabled={isDisabled || enteredPin.length === 0}
              onClick={() => { setError(null); resetActiveDigits(); }}
              className="h-11 sm:h-12 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-xs font-bold text-slate-500 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              ล้างค่า
            </button>
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => handleKeypadPress('0')}
              className="h-11 sm:h-12 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 active:scale-[0.97] text-lg font-bold text-slate-800 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              0
            </button>
            <button
              type="button"
              disabled={isDisabled || enteredPin.length === 0}
              onClick={handleKeypadBackspace}
              aria-label="ลบตัวเลขล่าสุด"
              className="h-11 sm:h-12 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 flex items-center justify-center text-slate-600 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>

          {/* Action Buttons */}
          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              disabled={isDisabled || enteredPin.length !== PIN_LENGTH}
              onClick={() => handleDigitCompleted(enteredPin)}
              className={`w-full h-11 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                changeMode
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังดำเนินการ...</span>
                </>
              ) : changeMode ? (
                changeStage === 'new' ? (
                  <>
                    <KeyRound className="w-4 h-4" />
                    <span>ถัดไป (ยืนยันรหัสใหม่)</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>บันทึกรหัส PIN และเข้าสู่ระบบ</span>
                  </>
                )
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>เข้าสู่ระบบ IIS Service</span>
                </>
              )}
            </button>

            {changeMode && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  if (changeStage === 'confirm') {
                    setChangeStage('new');
                    setConfirmPinDigits(Array(PIN_LENGTH).fill(''));
                    setError(null);
                    focusFirstInput();
                  } else {
                    handleBackToLogin();
                  }
                }}
                className="w-full h-9 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{changeStage === 'confirm' ? 'กลับไปแก้ไขรหัสใหม่' : 'เปลี่ยนผู้ใช้งาน'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <style>{`
        @keyframes login-shake {
          0%, 100% { transform: translateX(0); }
          20%, 60% { transform: translateX(-6px); }
          40%, 80% { transform: translateX(6px); }
        }
      `}</style>
    </div>
  );
}
