import React, { useState, useEffect } from 'react';
import { Link, NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  Layers,
  FileText,
  ShoppingBag,
  Repeat,
  Users,
  Recycle,
  MapPin,
  Settings,
  ShieldAlert,
  LogOut,
  ExternalLink,
  Sparkles,
  Menu,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCompany } from '../context/SettingsContext';
import BrandLogo from '../components/BrandLogo';

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const { company } = useCompany();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [prevPath, setPrevPath] = useState(location.pathname);

  // Close sidebar drawer cleanly when route changes without setState-in-effect warnings
  if (location.pathname !== prevPath) {
    setPrevPath(location.pathname);
    if (sidebarOpen) {
      setSidebarOpen(false);
    }
  }

  // Close sidebar on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const brandTitle = company?.brand_name?.toUpperCase() || 'DEMO INFOTECH';

  const navItems = [
    { label: 'Overview', path: '/admin', icon: LayoutDashboard },
    { label: 'Products', path: '/admin/products', icon: Package },
    { label: 'Categories', path: '/admin/categories', icon: Layers },
    { label: 'Inquiries & RFQs', path: '/admin/inquiries', icon: FileText },
    { label: 'Demand Radar', path: '/admin/demand', icon: Sparkles },
    { label: 'Orders & Invoices', path: '/admin/orders', icon: ShoppingBag },
    { label: 'Rental Fleets', path: '/admin/rentals', icon: Repeat },
    { label: 'Customer Directory', path: '/admin/customers', icon: Users },
    { label: 'Asset Buyback', path: '/admin/buyback', icon: Recycle },
    { label: 'Delivery Zones', path: '/admin/delivery-zones', icon: MapPin },
    { label: 'Security & Audit Logs', path: '/admin/logs', icon: ShieldAlert },
    { label: 'Site Settings', path: '/admin/settings', icon: Settings }
  ];

  return (
    <div className="min-h-screen flex bg-[#FAF7F2] text-[#111827] relative">
      {/* Mobile/Tablet Backdrop Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar: Responsive Off-Canvas Drawer on <lg, Sticky Full-Height Column on lg+ */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-[#072117] text-[#90b09a] flex flex-col shrink-0 border-r border-[#D4A24C]/20 transition-transform duration-300 ease-in-out lg:sticky lg:top-0 lg:bottom-auto lg:h-screen lg:self-start lg:translate-x-0 lg:w-64 pb-[max(1rem,env(safe-area-inset-bottom))] lg:pb-0 ${
          sidebarOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-4 border-b border-[#FAF7F2]/10 flex items-center justify-between shrink-0">
          <BrandLogo theme="dark" size="sm" showSubtitle={false} />
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden min-h-10 min-w-10 flex items-center justify-center p-2 text-[#90b09a] hover:text-white rounded-lg cursor-pointer"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 min-h-0 px-3 py-2 space-y-1 overflow-y-auto text-xs font-semibold">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/admin'}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 min-h-11 py-2 lg:min-h-8 lg:py-1.5 rounded-xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A24C]/70 ${
                    isActive
                      ? 'bg-[#0D3B2A] text-[#FAF7F2] border-l-4 border-[#D4A24C] shadow-md'
                      : 'text-[#90b09a] hover:text-[#FAF7F2] hover:bg-white/5'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#D4A24C]' : 'text-[#90b09a]'}`} />
                    <span className="tracking-wide truncate">{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#FAF7F2]/10 text-xs shrink-0 bg-[#051811]/60">
          <div className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl bg-white/[0.04] border border-[#D4A24C]/20">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#0D3B2A] border border-[#D4A24C]/50 flex items-center justify-center text-[#D4A24C] font-bold text-xs shrink-0 shadow-xs select-none">
                {(user?.name || 'A').trim().charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-[#FAF7F2] text-xs truncate leading-tight">
                  {user?.name || 'Administrator'}
                </p>
                <p className="text-[10px] text-[#90b09a] truncate font-mono mt-0.5 leading-tight">
                  {user?.email}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-red-500/15 border border-white/10 hover:border-red-400/40 flex items-center justify-center text-[#90b09a] hover:text-red-300 transition cursor-pointer shrink-0"
              title="Logout"
              aria-label="Logout"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-[#D4A24C]/20 px-4 sm:px-6 lg:px-8 flex items-center justify-between shrink-0 shadow-sm gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden min-h-11 min-w-11 flex items-center justify-center p-2 rounded-xl text-[#0D3B2A] hover:bg-slate-100 border border-slate-200 cursor-pointer shrink-0"
              aria-label="Open sidebar menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-[10px] sm:text-[11px] font-sans uppercase tracking-[0.12em] sm:tracking-[0.2em] text-[#8A5E12] font-bold truncate">
              {brandTitle} ENTERPRISE SUITE
            </span>
          </div>
          <div className="flex items-center space-x-3 text-xs shrink-0">
            <Link
              to="/products"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open live public storefront"
              className="min-h-10 px-3.5 sm:px-4 py-1.5 rounded-full bg-[#FAF7F2] border border-[#D4A24C]/45 text-[#0D3B2A] hover:bg-[#D4A24C]/15 font-bold flex items-center gap-1.5 transition shadow-xs whitespace-nowrap"
            >
              <span className="sm:hidden">Storefront</span>
              <span className="hidden sm:inline">View Storefront</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#8A5E12] shrink-0" />
            </Link>
          </div>
        </header>

        <main className="p-4 sm:p-6 lg:p-8 flex-1 bg-[#FAF7F2] min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
