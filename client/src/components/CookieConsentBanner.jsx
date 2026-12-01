import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ShieldCheck, X } from 'lucide-react';
import { useCompany } from '../context/SettingsContext';
import { useReducedMotionSafe } from '../animations';

const COOKIE_STORAGE_KEY = 'demo_cookie_consent';

function PreferenceSwitch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#D4A24C]/50 ${
        checked
          ? 'bg-[#0D3B2A] border-[#0D3B2A]'
          : 'bg-slate-200 border-slate-300'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-4.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

export default function CookieConsentBanner() {
  const { company } = useCompany();
  const brandName = company?.brand_name || 'Demo Infotech';

  const [visible, setVisible] = useState(false);
  const [showManage, setShowManage] = useState(false);
  const [preferences, setPreferences] = useState({
    necessary: true, // Always required
    analytics: false,
    marketing: false
  });

  useEffect(() => {
    const saved = localStorage.getItem(COOKIE_STORAGE_KEY);
    if (!saved) {
      const timer = setTimeout(() => {
        setVisible(true);
        window.dispatchEvent(new CustomEvent('cookieBannerChange', { detail: { visible: true } }));
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, []);

  const saveConsent = (choice, customPrefs = null) => {
    const payload = {
      status: choice, // 'accepted' | 'rejected' | 'custom'
      preferences: customPrefs || (choice === 'accepted'
        ? { necessary: true, analytics: true, marketing: true }
        : { necessary: true, analytics: false, marketing: false }),
      timestamp: new Date().toISOString()
    };
    localStorage.setItem(COOKIE_STORAGE_KEY, JSON.stringify(payload));
    setVisible(false);
    window.dispatchEvent(new CustomEvent('cookieBannerChange', { detail: { visible: false } }));
  };

  const shouldReduce = useReducedMotionSafe();

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.98 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-x-0 bottom-3 sm:bottom-5 z-[45] pointer-events-none px-3 sm:px-20 flex justify-center"
        >
          <div
            className={`pointer-events-auto w-full ${
              showManage ? 'max-w-lg' : 'max-w-3xl'
            } bg-white/95 backdrop-blur-md border border-[#D4A24C]/40 rounded-2xl shadow-[0_14px_45px_rgba(13,59,42,0.16)] px-4 py-3.5 sm:px-5 sm:py-4 text-[#0D3B2A]`}
          >
            {!showManage ? (
              /* Compact Editorial Horizontal Bar */
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 md:gap-5">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[#FAF7F2] border border-[#D4A24C]/40 flex items-center justify-center text-[#0D3B2A] shrink-0 mt-0.5">
                    <ShieldCheck className="w-4 h-4 text-[#D4A24C]" />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-serif font-bold text-[#0D3B2A] tracking-tight">
                        Your Privacy & Cookies
                      </h4>
                      <button
                        type="button"
                        onClick={() => saveConsent('rejected')}
                        className="md:hidden text-slate-400 hover:text-[#0D3B2A] transition p-1 cursor-pointer"
                        aria-label="Close cookie preferences"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#5A6B63]">
                      {brandName} uses essential cookies for account security and your cart. With your permission, optional cookies help improve site performance and recommendations.{' '}
                      <Link to="/cookie-policy" className="text-[#8A5E12] font-semibold underline hover:text-[#0D3B2A] whitespace-nowrap">
                        Cookie Policy
                      </Link>
                    </p>
                  </div>
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowManage(true)}
                    className="px-3 py-2 text-[11px] font-semibold text-[#5A6B63] hover:text-[#0D3B2A] underline transition cursor-pointer whitespace-nowrap"
                  >
                    Manage
                  </button>
                  <button
                    type="button"
                    onClick={() => saveConsent('rejected')}
                    className="flex-1 sm:flex-initial min-h-9 px-3.5 py-2 rounded-xl bg-[#FAF7F2] hover:bg-[#f2ece0] text-[#0D3B2A] border border-[#D4A24C]/35 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                  >
                    Essential Only
                  </button>
                  <button
                    type="button"
                    onClick={() => saveConsent('accepted')}
                    className="flex-1 sm:flex-initial min-h-9 px-4 py-2 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white border border-[#D4A24C]/40 text-[11px] font-bold transition shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    Accept All
                  </button>
                </div>
              </div>
            ) : (
              /* Clean Preferences Modal Card */
              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#FAF7F2] border border-[#D4A24C]/40 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4 text-[#D4A24C]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-serif font-bold text-[#0D3B2A]">
                        Privacy & Cookie Settings
                      </h4>
                      <p className="text-[11px] text-[#5A6B63]">
                        Choose how {brandName} may use optional cookies during your visit.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => saveConsent('rejected')}
                    className="text-slate-400 hover:text-[#0D3B2A] transition p-1 cursor-pointer"
                    aria-label="Close privacy settings"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="bg-[#FAF7F2] border border-[#D4A24C]/30 rounded-xl divide-y divide-[#D4A24C]/20 text-xs">
                  <div className="flex items-center justify-between gap-3 p-3">
                    <div>
                      <span className="font-semibold text-[#0D3B2A] block">Essential Cookies</span>
                      <span className="text-[11px] text-[#5A6B63]">
                        Required for account sign-in, security, and shopping cart.
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-[#8A5E12] bg-white px-2.5 py-1 rounded-full border border-[#D4A24C]/35 uppercase font-bold shrink-0">
                      Always Active
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 p-3">
                    <div>
                      <span className="font-semibold text-[#0D3B2A] block">Performance & Insights</span>
                      <span className="text-[11px] text-[#5A6B63]">
                        Helps us understand page speed and improve product search.
                      </span>
                    </div>
                    <PreferenceSwitch
                      checked={preferences.analytics}
                      label="Toggle Performance & Insights cookies"
                      onChange={(val) => setPreferences({ ...preferences, analytics: val })}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 p-3">
                    <div>
                      <span className="font-semibold text-[#0D3B2A] block">Tailored Suggestions</span>
                      <span className="text-[11px] text-[#5A6B63]">
                        Helps highlight relevant hardware and rental plans for you.
                      </span>
                    </div>
                    <PreferenceSwitch
                      checked={preferences.marketing}
                      label="Toggle Tailored Suggestions cookies"
                      onChange={(val) => setPreferences({ ...preferences, marketing: val })}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowManage(false)}
                    className="px-3 py-2 text-[11px] font-semibold text-[#5A6B63] hover:text-[#0D3B2A] transition cursor-pointer"
                  >
                    ← Back
                  </button>
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => saveConsent('rejected')}
                      className="min-h-9 px-3.5 py-2 rounded-xl bg-[#FAF7F2] hover:bg-[#f2ece0] text-[#0D3B2A] border border-[#D4A24C]/35 text-[11px] font-bold transition cursor-pointer"
                    >
                      Essential Only
                    </button>
                    <button
                      type="button"
                      onClick={() => saveConsent('custom', preferences)}
                      className="min-h-9 px-4 py-2 rounded-xl bg-[#0D3B2A] hover:bg-[#153423] text-white border border-[#D4A24C]/40 text-[11px] font-bold transition shadow-sm cursor-pointer"
                    >
                      Save Preferences
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
