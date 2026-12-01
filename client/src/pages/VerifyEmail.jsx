import React, { useState, useEffect } from 'react';
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, XCircle, Loader2, ArrowRight } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useCompany } from '../context/SettingsContext';
import AuthShell from '../components/AuthShell';

export default function VerifyEmail() {
  const { token: routeToken } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { magicVerify } = useAuth();
  const { company } = useCompany();
  const brandName = company?.brand_name || 'Demo Infotech';

  const [status, setStatus] = useState('verifying'); // 'verifying', 'success', 'error'
  const [message, setMessage] = useState('');

  useEffect(() => {
    let isMounted = true;

    const runVerification = async () => {
      const email = searchParams.get('verify_email') || searchParams.get('email');
      const magicToken = searchParams.get('verify_token') || searchParams.get('token');

      // 1. Direct Email Link Verification
      if (email && magicToken) {
        const res = await magicVerify(email, magicToken);
        if (!isMounted) return;

        if (res.success) {
          setStatus('success');
          setMessage(res.message || 'Your email address has been verified successfully.');
          // Auto redirect to dashboard after 2.5s
          setTimeout(() => {
            if (isMounted) navigate('/dashboard');
          }, 2500);
        } else {
          setStatus('error');
          setMessage(res.message || 'This verification link is invalid or has expired. Please request a new code.');
        }
        return;
      }

      // 2. Legacy Token in URL route (:token)
      const token = routeToken || magicToken;
      if (token) {
        try {
          const res = await api.get(`/auth/verify-email/${token}`);
          if (!isMounted) return;

          if (res.data?.success) {
            setStatus('success');
            setMessage(res.data.message || 'Email verified successfully!');
          } else {
            setStatus('error');
            setMessage(res.data?.message || 'Verification failed.');
          }
        } catch (err) {
          if (!isMounted) return;
          setStatus('error');
          setMessage(err.response?.data?.message || 'Verification link is invalid or has expired.');
        }
        return;
      }

      // 3. Neither present
      setStatus('error');
      setMessage('No verification token detected in the URL. Please check your email link or request a new OTP.');
    };

    runVerification();

    return () => {
      isMounted = false;
    };
  }, [routeToken, searchParams, magicVerify, navigate]);

  return (
    <AuthShell pageTitle={`Verify Email | ${brandName}`} maxWidthClass="max-w-md" showBackToLogin={status !== 'verifying'}>
      {status === 'verifying' && (
        <div className="flex items-center gap-3 py-2">
          <Loader2 className="w-8 h-8 text-[#D4A24C] animate-spin shrink-0" />
          <div>
            <h1 className="text-lg font-bold font-serif text-[#0D3B2A]">Verifying Your Email...</h1>
            <p className="text-xs text-[#5A6B63]">Please wait while we confirm your email address.</p>
          </div>
        </div>
      )}

      {status === 'success' && (
        <div className="space-y-3 py-1">
          <div className="w-12 h-12 rounded-full bg-[#FAF7F2] text-[#0D3B2A] flex items-center justify-center border border-[#D4A24C]/50">
            <CheckCircle2 className="w-6 h-6 text-[#D4A24C]" />
          </div>
          <div>
            <h1 className="text-xl font-bold font-serif text-[#0D3B2A]">Account Activated</h1>
            <p className="text-xs text-[#5A6B63] mt-1">{message}</p>
          </div>
          <Link
            to="/dashboard"
            className="w-full py-2.5 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white text-xs font-bold shadow-md transition flex items-center justify-center gap-2 border border-[#D4A24C]/40 group"
          >
            <span>Go to Dashboard</span>
            <ArrowRight className="w-4 h-4 text-[#D4A24C] group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>
      )}

      {status === 'error' && (
        <div className="space-y-3 py-1">
          <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center border border-red-200">
            <XCircle className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold font-serif text-[#0D3B2A]">Verification Failed</h1>
            <p className="text-xs text-[#5A6B63] mt-1">{message}</p>
          </div>
          <Link
            to="/signup"
            className="w-full py-2.5 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white text-xs font-bold shadow-md transition flex items-center justify-center gap-2 border border-[#D4A24C]/40"
          >
            Request a New Code →
          </Link>
        </div>
      )}
    </AuthShell>
  );
}
