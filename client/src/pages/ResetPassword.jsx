import React, { useState } from 'react';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import { Lock, ArrowRight, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import api from '../services/api';
import toast from 'react-hot-toast';
import AuthShell from '../components/AuthShell';
import { useCompany } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';

export default function ResetPassword() {
  const { token: routeToken } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { company } = useCompany();
  const { verifyResetOtp } = useAuth();
  const brandName = company?.brand_name || 'Demo Infotech';

  const resetEmail = searchParams.get('reset_email') || searchParams.get('email') || '';
  const magicToken = searchParams.get('reset_token') || searchParams.get('token') || '';
  const token = routeToken || magicToken;

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      toast.error('Passwords do not match.');
      return;
    }
    if (password.length < 6) {
      toast.error('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      // 1. Dual-Channel 1-Click Magic Link Password Reset
      if (resetEmail && magicToken) {
        const res = await verifyResetOtp({
          email: resetEmail,
          magicToken,
          newPassword: password
        });

        if (res.success) {
          setSuccess(true);
          setTimeout(() => navigate('/login'), 2000);
        }
        return;
      }

      // 2. Legacy Token in URL route
      if (token) {
        const res = await api.post(`/auth/reset-password/${token}`, { password });
        if (res.data?.success) {
          toast.success('Password updated successfully! Please sign in.');
          setSuccess(true);
          setTimeout(() => navigate('/login'), 2000);
        } else {
          toast.error(res.data?.message || 'Failed to reset password.');
        }
        return;
      }

      toast.error('No reset token provided. Please request a new password reset link.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      pageTitle={`Reset Password | ${brandName}`}
      sideLabel="Account Security"
      sideHeading="Set a New Password."
      sideDescription="Choose a strong password you don't use elsewhere to protect your orders and account."
      sideBullets={[
        'Instant Password Update',
        'Protected Corporate Sessions'
      ]}
    >
      <div>
        <h1 className="text-2xl font-bold font-serif text-[#0D3B2A] tracking-tight">
          Create New Password
        </h1>
        <p className="text-xs text-[#5A6B63] mt-1 leading-relaxed">
          {resetEmail
            ? `Set a new password for ${resetEmail}.`
            : `Set a new password for your ${brandName} account.`}
        </p>
      </div>

      {success ? (
        <div className="space-y-4 py-2">
          <div className="w-14 h-14 rounded-full bg-[#FAF7F2] text-[#0D3B2A] flex items-center justify-center border border-[#D4A24C]/50">
            <CheckCircle2 className="w-7 h-7 text-[#D4A24C]" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold font-serif text-[#0D3B2A]">Password Updated</h2>
            <p className="text-xs text-[#5A6B63]">Redirecting you to sign in...</p>
          </div>
          <Link
            to="/login"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white text-xs font-bold transition shadow border border-[#D4A24C]/40"
          >
            <span>Sign In Now</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#D4A24C]" />
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-semibold text-[#0D3B2A] mb-1">New Password *</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#D4A24C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                placeholder="At least 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-10 pr-10 min-h-11 py-2.5 bg-[#FAF7F2] border border-[#D4A24C]/30 text-[#0D3B2A] rounded-xl focus:outline-none focus:border-[#0D3B2A] focus:ring-1 focus:ring-[#0D3B2A] transition text-base sm:text-xs"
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
            <label className="block font-semibold text-[#0D3B2A] mb-1">Confirm Password *</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#D4A24C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full pl-10 pr-10 min-h-11 py-2.5 bg-[#FAF7F2] border border-[#D4A24C]/30 text-[#0D3B2A] rounded-xl focus:outline-none focus:border-[#0D3B2A] focus:ring-1 focus:ring-[#0D3B2A] transition text-base sm:text-xs"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-11 py-3 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg transition active:scale-98 disabled:opacity-50 cursor-pointer border border-[#D4A24C]/40 group"
          >
            <span>{submitting ? 'Updating...' : 'Save New Password'}</span>
            <ArrowRight className="w-4 h-4 text-[#D4A24C] group-hover:translate-x-1 transition-transform" />
          </button>

          <div className="pt-2 border-t border-slate-100 text-center">
            <Link to="/login" className="text-[#8A5E12] font-bold hover:text-[#0D3B2A] hover:underline transition">
              Back to Sign In
            </Link>
          </div>
        </form>
      )}
    </AuthShell>
  );
}
