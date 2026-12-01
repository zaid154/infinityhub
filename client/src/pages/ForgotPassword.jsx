import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  Mail,
  Lock,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  KeyRound,
  Eye,
  EyeOff,
  Edit3,
  ShieldCheck,
  Check
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCompany } from '../context/SettingsContext';
import BrandLogo from '../components/BrandLogo';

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
    <div className="min-h-[85dvh] py-6 sm:py-14 px-4 sm:px-6 flex items-start sm:items-center justify-center relative overflow-hidden bg-[#FAF7F2]">
      <Helmet>
        <title>Reset Password | {brandName}</title>
      </Helmet>

      {/* Atmospheric Luxury Ambient Glows (matching Login & Signup) */}
      <div className="hidden md:block absolute top-0 right-1/4 w-[500px] h-[500px] bg-[#D4A24C]/8 rounded-full blur-3xl pointer-events-none" />
      <div className="hidden md:block absolute bottom-0 left-1/4 w-[500px] h-[500px] bg-[#0D3B2A]/8 rounded-full blur-3xl pointer-events-none" />

      {/* Executive Split-Screen Card */}
      <div className="max-w-4xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden border border-[#D4A24C]/35 shadow-2xl bg-white relative z-10">
        {/* Left Showcase Panel (Forest Emerald & Gold) */}
        <div className="order-2 lg:order-1 lg:col-span-5 bg-gradient-to-br from-[#0D3B2A] via-[#0D3B2A] to-[#07241A] text-[#FAF7F2] p-6 sm:p-10 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4A24C]/15 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-[#D4A24C]/40 text-[#D4A24C] text-[10.5px] font-semibold uppercase tracking-wider backdrop-blur-xs w-fit">
              <ShieldCheck className="w-3.5 h-3.5 text-[#D4A24C]" />
              <span>Account Recovery</span>
            </div>

            <div>
              <h2 className="text-xl sm:text-3xl font-bold font-serif text-[#FAF7F2] tracking-tight leading-snug">
                Restore Access to Your Account.
              </h2>
              <p className="text-xs sm:text-sm text-[#FAF7F2]/80 leading-relaxed mt-2 sm:mt-3 font-sans">
                Quickly verify your email identity and set a fresh password for uninterrupted procurement and fleet management.
              </p>
            </div>

            <div className="space-y-2.5 sm:space-y-3 pt-1 sm:pt-2 text-xs text-[#FAF7F2]/90">
              <div className="flex items-center gap-2.5">
                <div className="w-4 h-4 rounded-full bg-[#D4A24C]/20 border border-[#D4A24C]/50 flex items-center justify-center text-[#D4A24C] shrink-0">
                  <Check className="w-2.5 h-2.5" />
                </div>
                <span>Instant Email Verification</span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-4 h-4 rounded-full bg-[#D4A24C]/20 border border-[#D4A24C]/50 flex items-center justify-center text-[#D4A24C] shrink-0">
                  <Check className="w-2.5 h-2.5" />
                </div>
                <span>Time-Limited One-Time Security Code</span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-4 h-4 rounded-full bg-[#D4A24C]/20 border border-[#D4A24C]/50 flex items-center justify-center text-[#D4A24C] shrink-0">
                  <Check className="w-2.5 h-2.5" />
                </div>
                <span>Protected Corporate Account Sessions</span>
              </div>
            </div>
          </div>

          <div className="relative z-10 pt-4 sm:pt-6 mt-6 sm:mt-8 border-t border-white/15 flex items-center justify-between text-xs text-[#FAF7F2]/75">
            <span>Enterprise Helpdesk</span>
            <span className="font-mono text-[11px] text-[#D4A24C] font-semibold">Encrypted Access</span>
          </div>
        </div>

        {/* Right Recovery Panel */}
        <div className="order-1 lg:order-2 lg:col-span-7 bg-white p-6 sm:p-10 lg:p-12 flex flex-col justify-center">
          <div className="max-w-md w-full mx-auto space-y-6">
            <div>
              <div className="mb-4">
                <BrandLogo theme="light" size="md" showSubtitle={false} />
              </div>

              <h1 className="text-2xl sm:text-[26px] font-bold font-serif text-[#0D3B2A] tracking-tight">
                {step === 1 ? 'Reset Password' : 'Verify Your Code'}
              </h1>
              <p className="text-xs text-[#5A6B63] mt-1 leading-relaxed">
                {step === 1
                  ? 'Enter your registered email address and we will send a verification code to reset your password.'
                  : `We sent a verification code to ${email}. Enter it below along with your new password.`}
              </p>
            </div>

            {success ? (
              <div className="text-center space-y-4 py-4">
                <div className="w-16 h-16 rounded-full bg-[#FAF7F2] text-[#0D3B2A] flex items-center justify-center mx-auto border border-[#D4A24C]/50 shadow-sm">
                  <CheckCircle2 className="w-8 h-8 text-[#D4A24C]" />
                </div>
                <div>
                  <h2 className="text-lg font-bold font-serif text-[#0D3B2A]">Password Updated</h2>
                  <p className="text-xs text-[#5A6B63] mt-1">
                    Your password has been updated successfully. Redirecting to sign in...
                  </p>
                </div>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white text-xs font-bold transition shadow border border-[#D4A24C]/40"
                >
                  <span>Sign In Now</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#D4A24C]" />
                </Link>
              </div>
            ) : step === 1 ? (
              <form onSubmit={handleSendOtp} className="space-y-4 text-xs">
                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-[#0D3B2A] mb-1.5">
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
                      className="w-full pl-10 pr-4 min-h-11 py-3 bg-[#FAF7F2] border border-[#D4A24C]/30 text-[#0D3B2A] rounded-xl focus:outline-none focus:border-[#0D3B2A] focus:ring-1 focus:ring-[#0D3B2A] transition text-base sm:text-xs font-sans placeholder:text-slate-400"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-11 py-3.5 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg transition active:scale-[0.99] disabled:opacity-50 cursor-pointer border border-[#D4A24C]/40 group"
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

                <div className="pt-2 border-t border-slate-100 text-center text-xs text-[#5A6B63]">
                  Remembered your password?{' '}
                  <Link to="/login" className="text-[#8A5E12] font-bold hover:text-[#0D3B2A] hover:underline transition">
                    Back to Sign In →
                  </Link>
                </div>
              </form>
            ) : (
              <form onSubmit={handleVerifyAndReset} className="space-y-4 text-xs">
                <div className="p-3 rounded-xl bg-[#FAF7F2] border border-[#D4A24C]/30 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Mail className="w-4 h-4 text-[#D4A24C] shrink-0" />
                    <span className="font-mono text-xs font-semibold text-[#0D3B2A] truncate">{email}</span>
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

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                    {error}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="font-semibold text-[#0D3B2A] flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-[#D4A24C]" />
                      <span>Verification Code</span>
                    </label>
                    <span className="text-[10px] text-[#5A6B63] font-mono">Valid 10 mins</span>
                  </div>
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2" onPaste={handleOtpPaste}>
                    {otp.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => (otpInputRefs.current[idx] = el)}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={1}
                        value={digit}
                        onChange={(e) => handleOtpChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className={`w-10 sm:w-11 h-11 sm:h-12 text-center font-mono text-lg sm:text-xl font-bold rounded-xl border transition bg-[#FAF7F2] text-[#0D3B2A] focus:outline-none ${
                          digit
                            ? 'border-[#0D3B2A] bg-white ring-1 ring-[#0D3B2A]'
                            : 'border-[#D4A24C]/35 hover:border-[#D4A24C]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#0D3B2A] mb-1">New Password (Min 6 Characters) *</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#D4A24C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      placeholder="••••••••"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full pl-10 pr-10 min-h-11 py-2.5 bg-[#FAF7F2] border border-[#D4A24C]/30 text-[#0D3B2A] rounded-xl focus:outline-none focus:border-[#0D3B2A] transition text-base sm:text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0D3B2A] p-1 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#0D3B2A] mb-1">Confirm New Password *</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#D4A24C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      placeholder="••••••••"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full pl-10 pr-10 min-h-11 py-2.5 bg-[#FAF7F2] border border-[#D4A24C]/30 text-[#0D3B2A] rounded-xl focus:outline-none focus:border-[#0D3B2A] transition text-base sm:text-xs"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-[#FAF7F2] border border-[#D4A24C]/30 text-xs space-y-0.5">
                  <div className="font-bold flex items-center gap-1.5 text-[#0D3B2A]">
                    <Mail className="w-3.5 h-3.5 text-[#D4A24C]" />
                    <span>Or use the email link</span>
                  </div>
                  <p className="text-[11px] text-[#5A6B63] leading-relaxed">
                    You can also open the reset button inside the email we sent to update your password directly.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-11 py-3.5 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2 border border-[#D4A24C]/40 cursor-pointer disabled:opacity-50 group"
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

                <div className="text-center pt-2 border-t border-slate-100">
                  <Link to="/login" className="text-[#8A5E12] font-bold hover:text-[#0D3B2A] hover:underline text-xs transition">
                    Back to Sign In
                  </Link>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
