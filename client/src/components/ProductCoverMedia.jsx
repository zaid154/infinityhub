import React from 'react';
import { Play } from 'lucide-react';
import { getPrimaryCoverMedia } from '../utils/imageHelper';

/**
 * Renders a product's #1 Cover asset inside card pedestals:
 * plays looping muted cinema video with blurred poster glow when Position #1 is a video,
 * or renders an optimized WebP/responsive image when Position #1 is a photo.
 */
export default function ProductCoverMedia({
  product,
  alt,
  width = 600,
  loading = 'lazy',
  className = '',
  showVideoBadge = true
}) {
  const cover = getPrimaryCoverMedia(product, { width });

  if (cover.type === 'video') {
    return (
      <div className="absolute inset-0 z-10 bg-[#071D14] flex items-center justify-center overflow-hidden">
        {cover.poster && (
          <img
            src={cover.poster}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-35 pointer-events-none"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/20 pointer-events-none" />
        <video
          src={cover.url}
          poster={cover.poster || undefined}
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          aria-label={alt || product?.title || 'Product preview video'}
          className="relative z-10 w-full h-full object-contain group-hover:scale-105 transition-transform duration-300 ease-out"
        />
        {showVideoBadge && (
          <span className="absolute bottom-2 right-2 z-20 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0D3B2A]/90 border border-[#D4A24C]/55 text-[#FAF7F2] text-[9px] font-bold uppercase tracking-wider shadow-md pointer-events-none">
            <Play className="w-2.5 h-2.5 fill-[#D4A24C] text-[#D4A24C]" />
            <span className="text-[#D4A24C]">Video</span>
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={cover.url}
      alt={alt || product?.title || 'Enterprise Hardware'}
      loading={loading}
      className={className}
    />
  );
}
