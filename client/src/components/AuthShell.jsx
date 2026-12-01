import React from 'react';
import { Helmet } from 'react-helmet-async';
import { ShieldCheck, Check } from 'lucide-react';
import BrandLogo from './BrandLogo';

/**
 * Shared compact split-screen layout for authentication and account recovery views.
 */
export default function AuthShell({
  pageTitle,
  sideLabel,
  sideHeading,
  sideDescription,
  sideBullets = [],
  sideFooterLeft = 'Enterprise Helpdesk',
  sideFooterRight = 'Encrypted Access',
  children
}) {
  return (
    <div className="min-h-[calc(100dvh-5rem)] py-6 sm:py-8 px-4 sm:px-6 flex items-center justify-center relative overflow-hidden bg-[#FAF7F2]">
      <Helmet>
        <title>{pageTitle}</title>
      </Helmet>

      {/* Subtle ambient glows */}
      <div className="hidden md:block absolute top-0 right-1/4 w-[440px] h-[440px] bg-[#D4A24C]/8 rounded-full blur-3xl pointer-events-none" />
      <div className="hidden md:block absolute bottom-0 left-1/4 w-[440px] h-[440px] bg-[#0D3B2A]/8 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-4xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden border border-[#D4A24C]/35 shadow-2xl bg-white relative z-10">
        {/* Left Showcase Panel */}
        <div className="order-2 lg:order-1 lg:col-span-5 bg-gradient-to-br from-[#0D3B2A] via-[#0D3B2A] to-[#07241A] text-[#FAF7F2] p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute top-0 right-0 w-56 h-56 bg-[#D4A24C]/15 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 space-y-5">
            {sideLabel && (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-[#D4A24C]/40 text-[#D4A24C] text-[10.5px] font-semibold uppercase tracking-wider w-fit">
                <ShieldCheck className="w-3.5 h-3.5 text-[#D4A24C]" />
                <span>{sideLabel}</span>
              </div>
            )}

            <div>
              <h2 className="text-xl sm:text-2xl font-bold font-serif text-[#FAF7F2] tracking-tight leading-snug">
                {sideHeading}
              </h2>
              {sideDescription && (
                <p className="text-xs text-[#FAF7F2]/80 leading-relaxed mt-2 font-sans">
                  {sideDescription}
                </p>
              )}
            </div>

            {sideBullets.length > 0 && (
              <div className="space-y-2 text-xs text-[#FAF7F2]/90">
                {sideBullets.map((item) => (
                  <div key={item} className="flex items-center gap-2.5">
                    <div className="w-4 h-4 rounded-full bg-[#D4A24C]/20 border border-[#D4A24C]/50 flex items-center justify-center text-[#D4A24C] shrink-0">
                      <Check className="w-2.5 h-2.5" />
                    </div>
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="relative z-10 pt-4 mt-6 border-t border-white/15 flex items-center justify-between text-xs text-[#FAF7F2]/75">
            <span>{sideFooterLeft}</span>
            <span className="font-mono text-[11px] text-[#D4A24C] font-semibold">{sideFooterRight}</span>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="order-1 lg:order-2 lg:col-span-7 bg-white p-6 sm:p-8 flex flex-col justify-center">
          <div className="max-w-sm w-full mx-auto space-y-5">
            <BrandLogo theme="light" size="md" showSubtitle={false} />
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
