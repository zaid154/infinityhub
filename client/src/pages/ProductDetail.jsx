import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useParams, Link, useOutletContext } from 'react-router-dom';
import {
  ShieldCheck,
  Award,
  Truck,
  Lock,
  ChevronDown,
  ShoppingBag,
  Zap,
  ArrowRight,
  Minus,
  Plus,
  Repeat,
  CheckCircle2,
  SlidersHorizontal,
  Play,
  Image as ImageIcon
} from 'lucide-react';
import api from '../services/api';
import { useCart } from '../context/CartContext';
import { APPLE_EASE } from '../animations';
import { getGalleryMedia } from '../utils/imageHelper';
import ProductCoverMedia from '../components/ProductCoverMedia';
import toast from 'react-hot-toast';

export default function ProductDetail() {
  const { slug } = useParams();
  const { openRFQ } = useOutletContext();
  const { addToBuyCart, addToRentalCart, buyCart, rentalCart } = useCart();

  const [product, setProduct] = useState(null);
  const [related, setRelated] = useState([]);
  const [selectedImage, setSelectedImage] = useState(0);
  const [qty, setQty] = useState(1);
  const [readMore, setReadMore] = useState(false);
  const [showAllSpecs, setShowAllSpecs] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    } catch {
      window.scrollTo(0, 0);
    }
    const fetchProduct = async () => {
      setLoading(true);
      try {
        const res = await api.get(`/products/${slug}`);
        if (res.data.success) {
          setProduct(res.data.product);
          setRelated(res.data.related || []);
          setSelectedImage(0);
          setQty(1);
          setReadMore(false);
          setShowAllSpecs(false);
        }
      } catch (err) {
        console.error('[Product Detail Error]', err);
      } finally {
        setLoading(false);
      }
    };
    fetchProduct();
  }, [slug]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-10 space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="w-full h-[380px] bg-slate-200/70 rounded-3xl animate-pulse" />
            <div className="flex gap-2">
              <div className="w-16 h-16 bg-slate-200/70 rounded-xl animate-pulse" />
              <div className="w-16 h-16 bg-slate-200/70 rounded-xl animate-pulse" />
              <div className="w-16 h-16 bg-slate-200/70 rounded-xl animate-pulse" />
            </div>
          </div>
          <div className="lg:col-span-5 space-y-4">
            <div className="h-4 bg-slate-200/70 rounded-md w-32 animate-pulse" />
            <div className="h-8 bg-slate-200/70 rounded-md w-full animate-pulse" />
            <div className="h-6 bg-slate-200/70 rounded-md w-48 animate-pulse" />
            <div className="h-20 bg-slate-200/70 rounded-md w-full animate-pulse" />
            <div className="h-12 bg-slate-200/70 rounded-full w-full animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-20 text-center space-y-4">
        <h2 className="text-xl font-bold font-serif text-[#0D3B2A]">Product Not Found</h2>
        <Link
          to="/products"
          className="inline-block px-6 py-2.5 rounded-full bg-[#0D3B2A] text-white text-xs font-bold uppercase tracking-wider hover:bg-[#153423] transition"
        >
          Return to Inventory
        </Link>
      </div>
    );
  }

  // 100% Dynamic Gallery Media (Images & Videos) directly from MongoDB Cloudinary records
  const galleryMedia = getGalleryMedia(product);
  const currentMedia = galleryMedia[selectedImage] || galleryMedia[0];
  const originalPrice = Math.round(product.sale_price * 1.25);
  const discountPercent = 20;

  const maxSale = product.sale_stock !== undefined ? product.sale_stock : product.stock_quantity || 10;
  const maxRental = product.rental_stock !== undefined ? product.rental_stock : 5;

  const inRentalItem = rentalCart?.find((item) => item.product._id === product._id);
  const inBuyItem = buyCart?.find((item) => item.product._id === product._id);

  const handleAddToCart = () => {
    addToBuyCart(product, qty);
  };

  const handleAddRental = () => {
    addToRentalCart(product, qty, '6_months');
  };

  const handleInstantBuy = () => {
    addToBuyCart(product, qty);
    openRFQ(`Instant 1-Click Order: ${qty}x ${product.title} (Est. ₹${(product.sale_price * qty).toLocaleString('en-IN')})`);
  };

  // Concise title formatting like Al-Tooba
  const categoryKicker = product.category === 'laptop'
    ? 'CORPORATE LAPTOPS'
    : product.category === 'monitor'
    ? 'DISPLAYS & MONITORS'
    : product.category === 'gpu'
    ? 'WORKSTATION GRAPHICS'
    : product.category === 'ram'
    ? 'CERTIFIED MEMORY'
    : product.category?.toUpperCase() || 'ENTERPRISE HARDWARE';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 pt-3 sm:pt-4 pb-14">
      
      {/* Al-Tooba Exact 1:1 Product Section Grid (Compact Above-The-Fold Architecture) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
        
        {/* Left Column: Vertical Thumbnails + Main Rounded Stage (Al-Tooba 1:1 Anatomy) */}
        <div className="lg:col-span-7 flex flex-col-reverse sm:flex-row gap-3 items-start">
          
          {/* Vertical Thumbnails Stack (Desktop: vertical flex-col, Mobile: horizontal flex-row) */}
          <div className="flex sm:flex-col gap-2 w-full sm:w-18 md:w-20 shrink-0 overflow-x-auto sm:overflow-visible pb-1 sm:pb-0">
            {galleryMedia.map((m, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setSelectedImage(idx)}
                className={`w-16 h-16 sm:w-18 sm:h-18 md:w-20 md:h-20 rounded-xl bg-white p-1.5 flex items-center justify-center transition-all cursor-pointer border-2 shrink-0 relative overflow-hidden ${
                  selectedImage === idx
                    ? 'border-[#0D3B2A] shadow-md ring-2 ring-[#0D3B2A]/20'
                    : 'border-gray-200 hover:border-gray-400 opacity-75 hover:opacity-100'
                }`}
                title={m.type === 'video' ? `Video Clip #${idx + 1}` : `Photo Angle #${idx + 1}`}
              >
                {m.type === 'video' ? (
                  <div className="w-full h-full flex items-center justify-center bg-[#071D14] rounded-lg relative overflow-hidden">
                    {m.poster && (
                      <img
                        src={m.poster}
                        alt={`Video clip ${idx + 1}`}
                        className="absolute inset-0 w-full h-full object-cover opacity-80"
                      />
                    )}
                    <div className="absolute inset-0 bg-black/25" />
                    <div className="relative z-10 w-6 h-6 rounded-full bg-[#D4A24C] text-[#0D3B2A] flex items-center justify-center shadow-md pl-0.5">
                      <Play className="w-3 h-3 fill-current" />
                    </div>
                    <span className="absolute bottom-1 left-1/2 -translate-x-1/2 z-10 bg-[#0D3B2A]/90 text-[#FAF7F2] border border-[#D4A24C]/40 text-[7px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded-full">
                      Video
                    </span>
                  </div>
                ) : (
                  <img
                    src={m.url}
                    alt={`Angle ${idx + 1}`}
                    className="w-full h-full object-contain filter drop-shadow-sm"
                  />
                )}
              </button>
            ))}
          </div>

          {/* Main Large Image / Cinema Video Stage Container */}
          <div
            className={`w-full sm:flex-1 rounded-[24px] sm:rounded-[28px] flex items-center justify-center relative overflow-hidden transition-colors shrink-0 ${
              currentMedia?.type === 'video'
                ? 'h-[280px] sm:h-[380px] lg:h-[420px] bg-[#071D14] p-0 border border-[#D4A24C]/30 shadow-lg'
                : 'h-[260px] sm:h-[380px] lg:h-[410px] bg-[#F4EFE6] p-4 sm:p-6 border border-[#D4A24C]/25 shadow-inner'
            }`}
          >
            {/* Top-Right Media Count Pill: Video/Photo 1/2 */}
            <div className="absolute top-3.5 right-3.5 bg-[#0D3B2A]/90 backdrop-blur-md text-[#FAF7F2] text-[10px] font-mono font-bold px-3 py-1 rounded-full z-20 shadow-md flex items-center gap-1.5 border border-[#D4A24C]/45">
              {currentMedia?.type === 'video' ? (
                <span className="text-[#D4A24C] font-sans font-bold flex items-center gap-1.5">
                  <Play className="w-3 h-3 fill-[#D4A24C] text-[#D4A24C]" />
                  <span>Video</span>
                </span>
              ) : (
                <span className="font-sans font-bold flex items-center gap-1.5 text-[#FAF7F2]">
                  <ImageIcon className="w-3 h-3 text-[#D4A24C]" />
                  <span>Photo</span>
                </span>
              )}
              <span className="text-[#D4A24C]/70">•</span>
              <span>{selectedImage + 1}/{galleryMedia.length}</span>
            </div>

            {/* Central Hardware Media Item (Full-Bleed Ambient Video Stage OR Hardware Image) */}
            {currentMedia?.type === 'video' ? (
              <>
                {currentMedia.poster && (
                  <img
                    src={currentMedia.poster}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-35 pointer-events-none"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-black/30 pointer-events-none" />
                <video
                  key={currentMedia.url}
                  src={currentMedia.url}
                  poster={currentMedia.poster || undefined}
                  preload="none"
                  controls
                  controlsList="nodownload"
                  playsInline
                  className="relative z-10 w-full h-full object-contain"
                />
              </>
            ) : (
              <AnimatePresence mode="wait">
                <motion.img
                  key={currentMedia?.url || selectedImage}
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.32, ease: APPLE_EASE }}
                  src={currentMedia?.url}
                  alt={product.title}
                  className="max-h-full max-w-full object-contain filter drop-shadow-[0_15px_20px_rgba(0,0,0,0.12)] hover:scale-105 transition-transform"
                />
              </AnimatePresence>
            )}
          </div>

        </div>

        {/* Right Column: Title, Pricing, Trust Grid, Stepper & 1-Click Buy Now */}
        <div className="lg:col-span-5 space-y-3.5 sm:space-y-4">
          
          {/* Category Kicker & Availability Badge */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[10px] sm:text-[11px] font-sans font-bold uppercase tracking-[0.2em] text-[#8A5E12]">
                — {categoryKicker}
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {product.condition === 'brand_new' && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 tracking-wider uppercase shadow-xs">
                    ★ Brand New Sealed Box
                  </span>
                )}
                {product.available_for === 'both' ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FAF7F2] text-[#0D3B2A] border border-[#D4A24C]/40 tracking-wider uppercase flex items-center gap-1 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D4A24C]" />
                    Buy & Rent Available
                  </span>
                ) : product.available_for === 'rent' ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FAF7F2] text-[#8A5E12] border border-[#D4A24C]/40 tracking-wider uppercase flex items-center gap-1 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0D3B2A]" />
                    Rental Hardware
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FAF7F2] text-[#0D3B2A] tracking-wider uppercase border border-[#D4A24C]/40 shadow-xs">
                    Direct Sale Only
                  </span>
                )}
              </div>
            </div>
            
            {/* Product Title */}
            <h1 className="text-xl sm:text-2xl lg:text-[26px] font-serif text-[#0D3B2A] font-bold tracking-tight leading-snug">
              {product.title}
            </h1>
          </div>

          {/* Price Row: Context-Aware for Rent vs Buy vs Both */}
          <div className="flex items-baseline gap-2.5 flex-wrap">
            {product.available_for === 'rent' ? (
              <>
                <span className="text-2xl sm:text-3xl font-bold font-serif text-[#0D3B2A]">
                  ₹{product.rental_price_monthly.toLocaleString('en-IN')}<span className="text-sm font-sans text-[#5A6B63]">/month</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-md bg-[#FAF7F2] text-[#0D3B2A] text-[11px] font-bold uppercase tracking-wider border border-[#D4A24C]/40">
                  Zero CAPEX Rental
                </span>
              </>
            ) : (
              <>
                <span className="text-2xl sm:text-3xl font-bold font-serif text-[#0D3B2A]">
                  ₹{product.sale_price.toLocaleString('en-IN')}
                </span>
                {originalPrice > product.sale_price && (
                  <>
                    <span className="text-sm sm:text-base font-sans text-gray-400 line-through">
                      ₹{originalPrice.toLocaleString('en-IN')}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#FFEAEA] text-[#D9383A] text-[11px] font-bold uppercase tracking-wider">
                      SAVE {discountPercent}%
                    </span>
                  </>
                )}
                {product.available_for === 'both' && product.rental_price_monthly > 0 && (
                  <span className="text-[11px] font-semibold text-[#8A5E12] bg-[#F2E8D5] px-2.5 py-0.5 rounded-full ml-auto">
                    or Rent ₹{product.rental_price_monthly.toLocaleString('en-IN')}/mo
                  </span>
                )}
              </>
            )}
          </div>

          {/* 2x2 Trust Guarantees Grid */}
          <div className="grid grid-cols-2 gap-y-2.5 gap-x-3 py-2.5 border-y border-[#D4A24C]/25 text-[11px] sm:text-xs text-[#0D3B2A] font-medium">
            {product.condition === 'brand_new' ? (
              <>
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>100% Brand New Sealed</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>1-Year Official OEM Warranty</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>24–48h Insured Dispatch</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>Original GST Tax Invoice (18% ITC)</span>
                </div>
              </>
            ) : product.available_for === 'rent' ? (
              <>
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>Corporate Grade A+ Hardware</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>Free On-Site AMC & Diagnostics</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>24h Standby Replacement SLA</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>100% Tax Deductible OPEX</span>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>100% Grade A+ Certified</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>6–12 Months Warranty</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>24–48h SLA Dispatch</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                  <span>100% Tax Invoiced (GST)</span>
                </div>
              </>
            )}
          </div>

          {/* Description Excerpt with "READ MORE ∨" Toggle */}
          <div className="space-y-1">
            <p className={`text-xs text-[#5A6B63] leading-relaxed font-sans ${!readMore ? 'line-clamp-2' : ''}`}>
              {product.description || 'Enterprise Grade A+ certified machine sourced from top tier corporate refresh cycles. 30-point diagnostics tested with zero component degradation.'}
            </p>
            <button
              type="button"
              onClick={() => setReadMore(!readMore)}
              className="text-[10px] font-bold uppercase tracking-wider text-[#0D3B2A] hover:text-[#8A5E12] flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span>{readMore ? 'READ LESS' : 'READ MORE'}</span>
              <ChevronDown className={`w-3 h-3 transform transition-transform ${readMore ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {/* Live Segregated Stock Transparency */}
          <div className="flex items-center gap-3 text-xs bg-[#FAF7F2] p-2.5 rounded-xl border border-[#D4A24C]/25 font-mono">
            <span className="text-[#0D3B2A] font-bold">
              Direct Buy Stock: <strong>{maxSale} Units</strong>
            </span>
            {product.rental_price_monthly > 0 && (
              <>
                <span className="text-[#D4A24C]">•</span>
                <span className="text-[#8A5E12] font-bold">
                  Rental Stock: <strong>{maxRental} Units</strong>
                </span>
              </>
            )}
          </div>

          {/* Action Buttons: Context-Aware for Rent vs Buy vs Both */}
          {product.available_for === 'rent' ? (
            <div className="space-y-3 pt-1">
              {inRentalItem ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => handleAddRental(e)}
                    className="flex-1 h-12 px-3 rounded-full bg-[#0D3B2A] hover:bg-[#153423] text-white font-sans font-bold text-[11px] sm:text-xs uppercase tracking-wider shadow-md flex items-center justify-center gap-1.5 cursor-pointer transition-all hover:brightness-105 active:scale-95 whitespace-nowrap group"
                  >
                    <Repeat className="w-3.5 h-3.5 text-[#D4A24C] shrink-0" />
                    <span>RENT THIS MODEL</span>
                  </button>

                  <Link
                    to="/cart"
                    className="flex-1 h-12 px-3 rounded-full bg-[#FAF7F2] hover:bg-[#F4ECE1] text-[#0D3B2A] border-2 border-[#D4A24C] font-sans font-bold text-[11px] sm:text-xs uppercase tracking-wider shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95 whitespace-nowrap group"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
                    <span>{inRentalItem.quantity} in Cart</span>
                    <span className="text-[#D4A24C]">•</span>
                    <span className="text-[11px] font-semibold text-[#8A5E12] group-hover:underline">
                      View Cart &rarr;
                    </span>
                  </Link>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={(e) => handleAddRental(e)}
                  className="w-full py-3 sm:py-3.5 rounded-full bg-[#0D3B2A] hover:bg-[#153423] text-white font-sans font-bold text-xs sm:text-sm uppercase tracking-[0.2em] shadow-lg flex items-center justify-center gap-2 cursor-pointer transition-all hover:brightness-105 active:scale-95 group"
                >
                  <Repeat className="w-4 h-4 text-[#D4A24C]" />
                  <span>RENT THIS MODEL (ADD TO RENTAL CART)</span>
                  <ArrowRight className="w-4 h-4 text-[#D4A24C] group-hover:translate-x-1 transition-transform" />
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap sm:flex-nowrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#0D3B2A] shrink-0 font-sans">
                  QUANTITY:
                </span>
                
                {/* Stepper Pill [ -  1  + ] clamped to maxSale */}
                <div className="inline-flex items-center justify-between rounded-full border border-gray-300 bg-white px-2.5 py-1 text-xs font-mono font-bold text-[#0D3B2A] w-28 sm:w-24 min-h-11 sm:h-9 shadow-sm shrink-0">
                  <button
                    type="button"
                    onClick={() => setQty(Math.max(1, qty - 1))}
                    className="min-h-9 min-w-9 sm:min-h-7 sm:min-w-7 flex items-center justify-center text-gray-500 hover:text-[#0D3B2A] hover:bg-gray-100 rounded-full transition cursor-pointer"
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                  </button>
                  <span className="text-center font-bold flex-1">{qty}</span>
                  <button
                    type="button"
                    disabled={qty >= maxSale}
                    onClick={() => {
                      if (qty < maxSale) {
                        setQty(qty + 1);
                      } else {
                        toast.error(`Maximum available direct stock is ${maxSale} units.`);
                      }
                    }}
                    className="min-h-9 min-w-9 sm:min-h-7 sm:min-w-7 flex items-center justify-center text-gray-500 hover:text-[#0D3B2A] hover:bg-gray-100 disabled:opacity-30 rounded-full transition cursor-pointer"
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                  </button>
                </div>

                {/* ADD TO CART (BUY) Pill Button */}
                <button
                  type="button"
                  disabled={maxSale <= 0}
                  onClick={(e) => handleAddToCart(e)}
                  className="flex-1 min-h-11 py-2 sm:py-2.5 px-4 sm:px-5 rounded-full border-2 border-[#0D3B2A] bg-transparent text-[#0D3B2A] hover:bg-[#0D3B2A] hover:text-[#FAF7F2] disabled:opacity-40 disabled:cursor-not-allowed font-sans font-bold text-[11px] sm:text-xs uppercase tracking-widest transition-all duration-300 flex items-center justify-center gap-1.5 cursor-pointer shadow-sm active:scale-95 whitespace-nowrap"
                >
                  <span>
                    {maxSale > 0
                      ? inBuyItem
                        ? `ADD MORE (${inBuyItem.quantity} IN CART)`
                        : 'ADD TO CART (BUY)'
                      : 'SALE STOCK OUT'}
                  </span>
                  <ShoppingBag className="w-3.5 h-3.5" />
                </button>

                {inBuyItem && (
                  <Link
                    to="/cart"
                    className="min-h-11 px-3.5 py-2 sm:py-2.5 rounded-full bg-[#FAF7F2] hover:bg-[#F4ECE1] text-[#0D3B2A] border border-[#D4A24C] font-sans font-bold text-xs uppercase tracking-wider shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95 whitespace-nowrap shrink-0 group"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#8A5E12]" />
                    <span>View Cart &rarr;</span>
                  </Link>
                )}
              </div>

              {/* If product has rental option (both), show RENT THIS MODEL button */}
              {product.available_for === 'both' && product.rental_price_monthly > 0 && (
                <div className="flex flex-col sm:flex-row items-center gap-2">
                  <button
                    type="button"
                    disabled={maxRental <= 0}
                    onClick={(e) => handleAddRental(e)}
                    className="flex-1 w-full min-h-11 py-2.5 sm:py-3 rounded-full bg-[#FAF7F2] hover:bg-[#F3E8D2] text-[#0D3B2A] border border-[#D4A24C]/40 disabled:opacity-50 disabled:cursor-not-allowed font-sans font-bold text-xs uppercase tracking-[0.15em] shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-95"
                  >
                    <Repeat className="w-4 h-4 text-[#D4A24C]" />
                    <span>
                      {maxRental > 0
                        ? `RENT THIS MODEL (₹${product.rental_price_monthly.toLocaleString('en-IN')}/mo)`
                        : 'RENTAL POOL CURRENTLY OUT OF STOCK'}
                    </span>
                  </button>
                  {inRentalItem && (
                    <Link
                      to="/cart"
                      className="w-full sm:w-auto min-h-11 px-4 py-2.5 sm:py-3 rounded-full bg-[#FAF7F2] hover:bg-[#F4ECE1] text-[#0D3B2A] border border-[#D4A24C] font-sans font-bold text-xs uppercase tracking-wider shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95 whitespace-nowrap shrink-0 group"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#8A5E12]" />
                      <span>{inRentalItem.quantity} in Cart • View &rarr;</span>
                    </Link>
                  )}
                </div>
              )}

              {/* Main Full-Width Instant 1-Click Buy Now Pill Button */}
              <button
                type="button"
                disabled={maxSale <= 0}
                onClick={(e) => handleInstantBuy(e)}
                className="w-full py-3 sm:py-3.5 rounded-full bg-[#0D3B2A] hover:bg-[#153423] text-white disabled:opacity-40 disabled:cursor-not-allowed font-sans font-bold text-xs sm:text-sm uppercase tracking-[0.2em] shadow-lg flex items-center justify-center gap-2 cursor-pointer transition-all hover:brightness-105 active:scale-95 group"
              >
                <Zap className="w-4 h-4 text-[#D4A24C] fill-[#D4A24C]" />
                <span>{maxSale > 0 ? 'INSTANT 1-CLICK BUY NOW' : 'OUT OF PURCHASE STOCK'}</span>
                <ArrowRight className="w-4 h-4 text-[#D4A24C] group-hover:translate-x-1 transition-transform" />
              </button>
            </div>
          )}

          {/* Technical Specifications Section (Luxury Theme Styled with Top Specs & Read More Toggle) */}
          {product.specs && Object.keys(product.specs).length > 0 && (() => {
            const validSpecs = Object.entries(product.specs).filter(([, v]) => Boolean(v));
            if (validSpecs.length === 0) return null;
            const visibleSpecs = showAllSpecs ? validSpecs : validSpecs.slice(0, 3);

            return (
              <div className="pt-2 border-t border-[#D4A24C]/25 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#8A5E12]" />
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#0D3B2A] font-sans">
                      KEY TECHNICAL SPECIFICATIONS
                    </h3>
                  </div>
                  <span className="text-[9.5px] font-mono text-[#8A5E12] font-semibold bg-[#FAF7F2] px-2 py-0.5 rounded-full border border-[#D4A24C]/35">
                    100% Certified OEM
                  </span>
                </div>

                <div className="bg-[#FAF7F2] rounded-2xl border border-[#D4A24C]/35 p-3.5 text-xs shadow-xs space-y-2">
                  {visibleSpecs.map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between border-b border-[#D4A24C]/15 pb-1.5 last:border-none last:pb-0"
                    >
                      <span className="text-[#5A6B63] font-sans font-medium capitalize text-[11px] flex items-center gap-1.5">
                        <span className="w-1 h-1 rounded-full bg-[#D4A24C]" />
                        {k.replace(/_/g, ' ')}
                      </span>
                      <span className="font-bold text-[#0D3B2A] text-right font-mono text-xs">
                        {v}
                      </span>
                    </div>
                  ))}

                  {/* READ MORE / VIEW ALL SPECIFICATIONS TOGGLE */}
                  {validSpecs.length > 3 && (
                    <div className="pt-1.5 border-t border-[#D4A24C]/20 text-center">
                      <button
                        type="button"
                        onClick={() => setShowAllSpecs(!showAllSpecs)}
                        className="inline-flex items-center gap-1 text-[11px] font-sans font-bold uppercase tracking-wider text-[#8A5E12] hover:text-[#0D3B2A] transition-colors cursor-pointer"
                      >
                        <span>
                          {showAllSpecs
                            ? 'SHOW LESS SPECS ∧'
                            : `+ READ MORE SPECIFICATIONS (${validSpecs.length - 3} MORE) ∨`}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

        </div>

      </div>

      {/* Similar Recommended Hardware (Matching Al-Tooba 5-card layout) */}
      {related.length > 0 && (
        <div className="space-y-6 pt-12 border-t border-[#D4A24C]/20">
          <div className="text-center">
            <h2 className="text-2xl sm:text-3xl font-serif text-[#0D3B2A] font-bold">
              Similar Recommended Hardware
            </h2>
            <p className="text-[#8A5E12] font-sans font-bold tracking-[0.2em] uppercase text-xs mt-1">
              EXPLORE CERTIFIED HARDWARE CATALOG
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {related.map((item) => (
              <div
                key={item._id}
                className="bg-[#FAF7F2] rounded-2xl p-3 border border-[#D4A24C]/20 hover:border-[#D4A24C]/50 shadow-sm transition flex flex-col justify-between group"
              >
                <div>
                  <Link to={`/products/${item.slug}`} className="block">
                    <div className="relative h-36 bg-white rounded-xl p-3 mb-3 flex items-center justify-center border border-gray-100 overflow-hidden">
                      <ProductCoverMedia
                        product={item}
                        alt={item.title}
                        className="h-full object-contain group-hover:scale-105 transition duration-500"
                      />
                    </div>
                  </Link>

                  <div className="px-1">
                    <span className="text-[10px] font-sans font-bold uppercase tracking-widest text-gray-500 block mb-1">
                      {item.brand || 'ENTERPRISE'}
                    </span>
                    <Link to={`/products/${item.slug}`} className="hover:text-[#8A5E12] transition block">
                      <h4 className="text-xs font-bold text-[#0D3B2A] line-clamp-1 font-serif">{item.title}</h4>
                    </Link>
                    <p className="text-sm font-bold text-[#8A5E12] mt-1 font-serif">
                      ₹{item.sale_price.toLocaleString('en-IN')}
                    </p>
                  </div>
                </div>

                <Link
                  to={`/products/${item.slug}`}
                  className="mt-3 w-full py-2 rounded-xl bg-[#0D3B2A] text-white hover:bg-[#153423] text-xs font-bold transition text-center uppercase tracking-wider block"
                >
                  View Machine
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
