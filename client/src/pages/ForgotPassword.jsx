import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Mail,
  Lock,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  KeyRound,
  Eye,
  EyeOff,
  Edit3
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCompany } from '../context/SettingsContext';
import AuthShell from '../components/AuthShell';

export default function ForgotPassword() {
  const { sendResetOtp, verifyResetOtp } = useAuth();
  const { company } = useCompany();
  const brandName = company?.brand_name || 'Demo Infotech';
  const navigate = useNavigate();

  const [step, setStep] = useState(1); // 1: Email Form, 2: OTP + New Password
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const otpInputRefs = useRef([]);

  // Cooldown countdown effect
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [resendCooldown]);

  const handleSendOtp = async (e) => {
    e.preventDefault();
    if (!email) return;
    setSubmitting(true);
    setError('');

    const res = await sendResetOtp(email.trim().toLowerCase());
    setSubmitting(false);

    if (res.success) {
      setStep(2);
      setResendCooldown(60);
      setOtp(['', '', '', '', '', '']);
      setTimeout(() => otpInputRefs.current[0]?.focus(), 100);
    } else {
      setError(res.message || 'Failed to dispatch reset code.');
    }
  };

  const handleOtpChange = (index, value) => {
    const cleanVal = value.replace(/\D/g, '');
    if (!cleanVal && value !== '') return;

    const newOtp = [...otp];
    newOtp[index] = cleanVal.slice(-1);
    setOtp(newOtp);
    if (error) setError('');

    if (cleanVal && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pastedData) return;
    const newOtp = [...otp];
    for (let i = 0; i < 6; i++) {
      newOtp[i] = pastedData[i] || '';
    }
    setOtp(newOtp);
    if (error) setError('');
    const focusIndex = Math.min(pastedData.length, 5);
    otpInputRefs.current[focusIndex]?.focus();
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || resending) return;
    setResending(true);
    setError('');

    const res = await sendResetOtp(email.trim().toLowerCase());
    setResending(false);

    if (res.success) {
      setResendCooldown(60);
      setOtp(['', '', '', '', '', '']);
      otpInputRefs.current[0]?.focus();
    } else {
      setError(res.message || 'Failed to resend code.');
    }
  };

  const handleVerifyAndReset = async (e) => {
    e.preventDefault();
    const otpCode = otp.join('');
    if (otpCode.length !== 6) {
      setError('Please enter the complete verification code.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    setError('');

    const res = await verifyResetOtp({
      email: email.trim().toLowerCase(),
      otp: otpCode,
      newPassword
    });
    setSubmitting(false);

    if (res.success) {
      setSuccess(true);
      setTimeout(() => {
        navigate('/login');
      }, 2500);
    } else {
      setError(res.message || 'Failed to update password. Please check the code.');
    }
  };

  return (
    <AuthShell pageTitle={`Reset Password | ${brandName}`} maxWidthClass={step === 1 && !success ? 'max-w-lg' : 'max-w-xl'}>
      {success ? (
        <div className="text-center space-y-3 py-3">
          <div className="w-12 h-12 rounded-full bg-[#FAF7F2] text-[#0D3B2A] flex items-center justify-center mx-auto border border-[#D4A24C]/50">
            <CheckCircle2 className="w-6 h-6 text-[#D4A24C]" />
          </div>
          <div>
            <h1 className="text-xl font-bold font-serif text-[#0D3B2A]">Password Updated</h1>
            <p className="text-xs text-[#5A6B63] mt-1">
              Your password has been updated. Redirecting to sign in...
            </p>
          </div>
          <Link
            to="/login"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white text-xs font-bold transition shadow border border-[#D4A24C]/40"
          >
            <span>Sign In Now</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#D4A24C]" />
          </Link>
        </div>
      ) : step === 1 ? (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold font-serif text-[#0D3B2A] tracking-tight">
              Reset Password
            </h1>
            <p className="text-xs text-[#5A6B63] mt-1">
              Enter your registered email address to receive a verification code.
            </p>
          </div>

          <form onSubmit={handleSendOtp} className="space-y-3.5 text-xs">
            {error && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                {error}
              </div>
            )}

            <div>
              <label className="block font-semibold text-[#0D3B2A] mb-1">
                Registered Email <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#D4A24C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  autoFocus
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError('');
                  }}
                  className="w-full pl-10 pr-4 min-h-10.5 py-2.5 bg-[#FAF7F2] border border-[#D4A24C]/30 text-[#0D3B2A] rounded-xl focus:outline-none focus:border-[#0D3B2A] focus:ring-1 focus:ring-[#0D3B2A] transition text-base sm:text-xs font-sans placeholder:text-slate-400"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-10.5 py-3 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md transition active:scale-[0.99] disabled:opacity-50 cursor-pointer border border-[#D4A24C]/40 group"
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-[#D4A24C]" />
                  <span>Sending Code...</span>
                </>
              ) : (
                <>
                  <span>Send Reset Code</span>
                  <ArrowRight className="w-4 h-4 text-[#D4A24C] group-hover:translate-x-1 transition-transform" />
                </>
              )}
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-3.5">
          <div>
            <h1 className="text-xl font-bold font-serif text-[#0D3B2A] tracking-tight">
              Verify & Reset
            </h1>
            <p className="text-xs text-[#5A6B63] mt-0.5">
              Enter the verification code sent to your email and set a new password.
            </p>
          </div>

          <div className="px-3.5 py-2.5 rounded-xl bg-[#FAF7F2] border border-[#D4A24C]/40 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Mail className="w-4 h-4 text-[#D4A24C] shrink-0" />
              <div className="truncate">
                <span className="text-[#5A6B63]">Sent to </span>
                <span className="font-semibold text-[#0D3B2A]">{email}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setStep(1);
                setError('');
              }}
              className="inline-flex items-center gap-1 text-[11px] text-[#8A5E12] hover:text-[#0D3B2A] font-semibold underline shrink-0 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              <span>Change</span>
            </button>
          </div>

          <form onSubmit={handleVerifyAndReset} className="space-y-3 text-xs" autoComplete="off">
            {error && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                {error}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="font-semibold text-[#0D3B2A] flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#D4A24C]" />
                  <span>Verification Code</span>
                </label>
                <span className="text-[10.5px] text-[#5A6B63] font-mono">Valid 10 mins</span>
              </div>
              <div className="grid grid-cols-6 gap-2" onPaste={handleOtpPaste}>
                {otp.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => (otpInputRefs.current[idx] = el)}
                    type="text"
                    name={`otp-code-${idx}`}
                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleOtpChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    className={`w-full h-11 text-center font-mono text-lg font-bold rounded-xl border transition bg-[#FAF7F2] text-[#0D3B2A] focus:outline-none focus:bg-white focus:border-[#0D3B2A] focus:ring-1 focus:ring-[#0D3B2A] ${
                      digit
                        ? 'border-[#0D3B2A] bg-white ring-1 ring-[#0D3B2A]'
                        : 'border-[#D4A24C]/55 hover:border-[#0D3B2A]/60'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#0D3B2A] mb-1">New Password *</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#D4A24C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="new-password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    placeholder="At least 6 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full pl-9 pr-9 min-h-10.5 py-2.5 bg-[#FAF7F2] border border-[#D4A24C]/45 text-[#0D3B2A] rounded-xl focus:outline-none focus:bg-white focus:border-[#0D3B2A] transition text-base sm:text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0D3B2A] p-1 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#0D3B2A] mb-1">Confirm Password *</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#D4A24C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="confirm-new-password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full pl-9 pr-3 min-h-10.5 py-2.5 bg-[#FAF7F2] border border-[#D4A24C]/45 text-[#0D3B2A] rounded-xl focus:outline-none focus:bg-white focus:border-[#0D3B2A] transition text-base sm:text-xs"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-10.5 py-3 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white font-bold text-xs uppercase tracking-wider transition shadow-md flex items-center justify-center gap-2 border border-[#D4A24C]/40 cursor-pointer disabled:opacity-50 group"
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-[#D4A24C]" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <>
                  <span>Update Password</span>
                  <ArrowRight className="w-4 h-4 text-[#D4A24C] group-hover:translate-x-1 transition-transform" />
                </>
              )}
            </button>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[#5A6B63]">Didn't receive the code?</span>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={resendCooldown > 0 || resending}
                className="inline-flex items-center gap-1 font-semibold text-[#8A5E12] hover:text-[#0D3B2A] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                <span>
                  {resending
                    ? 'Sending...'
                    : resendCooldown > 0
                    ? `Resend in ${resendCooldown}s`
                    : 'Resend Code'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </AuthShell>
  );
}
