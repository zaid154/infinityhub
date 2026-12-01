import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import BrandLogo from './BrandLogo';

/**
 * Shared compact centered card layout for auth recovery and verification screens.
 */
export default function AuthShell({
  pageTitle,
  maxWidthClass = 'max-w-xl',
  showBackToLogin = true,
  children
}) {
  return (
    <div className="min-h-[calc(100dvh-5rem)] py-6 px-4 flex items-center justify-center bg-[#FAF7F2]">
      <Helmet>
        <title>{pageTitle}</title>
      </Helmet>

      <div className={`w-full ${maxWidthClass} bg-white rounded-2xl border border-[#D4A24C]/35 shadow-xl overflow-hidden`}>
        <div className="h-1 bg-gradient-to-r from-[#0D3B2A] via-[#D4A24C] to-[#0D3B2A]" />

        <div className="p-5 sm:p-7 space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <BrandLogo theme="light" size="sm" showSubtitle={false} />
            {showBackToLogin && (
              <Link
                to="/login"
                className="text-xs font-semibold text-[#8A5E12] hover:text-[#0D3B2A] hover:underline transition shrink-0"
              >
                Back to Sign In
              </Link>
            )}
          </div>

          {children}
        </div>
      </div>
    </div>
  );
}
