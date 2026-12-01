import React, { useEffect, useState, useCallback } from 'react';
import {
  ShieldAlert,
  KeyRound,
  CreditCard,
  Mail,
  UserCog,
  Search,
  Download,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HardDrive,
  Film,
  Trash2
} from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import ThemeSelect from '../../components/ThemeSelect';
import { formatFileSize } from '../../utils/mediaOptimizer';

const TABS = [
  { id: 'auth', label: 'Auth & Account', icon: KeyRound },
  { id: 'payment', label: 'Payment & Security', icon: CreditCard },
  { id: 'email', label: 'Email & OTP Delivery', icon: Mail },
  { id: 'admin', label: 'Admin Activity', icon: UserCog },
  { id: 'media', label: 'Media & Storage', icon: HardDrive }
];

const AUTH_EVENTS = [
  { value: 'all', label: 'All Auth Events' },
  { value: 'LOGIN_SUCCESS', label: 'Login Success' },
  { value: 'LOGIN_FAILED', label: 'Login Failed' },
  { value: 'LOGIN_BLOCKED', label: 'Login Blocked' },
  { value: 'LOGIN_UNVERIFIED', label: 'Login Unverified' },
  { value: 'LOGOUT', label: 'Logout' },
  { value: 'PASSWORD_RESET_REQUESTED', label: 'Reset Requested' },
  { value: 'PASSWORD_RESET_COMPLETED', label: 'Reset Completed' },
  { value: 'PASSWORD_RESET_FAILED', label: 'Reset Failed' },
  { value: 'OTP_FAILED', label: 'OTP Failed' },
  { value: 'REGISTER_OTP_SENT', label: 'Register OTP Sent' },
  { value: 'REGISTER_VERIFIED', label: 'Account Verified (OTP)' },
  { value: 'EMAIL_VERIFIED', label: 'Email Verified (Link)' }
];

const PAYMENT_EVENTS = [
  { value: 'all', label: 'All Payment Events' },
  { value: 'payment_verified', label: 'Payment Verified' },
  { value: 'payment_failed', label: 'Payment Failed' },
  { value: 'webhook_processed', label: 'Webhook Processed' },
  { value: 'signature_mismatch', label: 'Signature Mismatch' },
  { value: 'amount_tampering_detected', label: 'Amount Tampering' },
  { value: 'order_id_substitution', label: 'Order Substitution' },
  { value: 'status_changed', label: 'Status Changed' },
  { value: 'refund_marked', label: 'Refund Marked' }
];

const EMAIL_TEMPLATES = [
  { value: 'all', label: 'All Templates' },
  { value: 'reset_otp', label: 'Reset OTP' },
  { value: 'register_otp', label: 'Register OTP' },
  { value: 'welcome', label: 'Welcome Mail' },
  { value: 'verification', label: 'Verification' },
  { value: 'rfq_alert', label: 'RFQ Alert' },
  { value: 'security_alert', label: 'Security Alert' },
  { value: 'test_diagnostic', label: 'SMTP Diagnostic' }
];

const ADMIN_ACTIONS = [
  { value: 'all', label: 'All Admin Actions' },
  { value: 'PRODUCT_CREATED', label: 'Product Created' },
  { value: 'PRODUCT_UPDATED', label: 'Product Updated' },
  { value: 'PRODUCT_DELETED', label: 'Product Deleted' },
  { value: 'CATEGORY_CREATED', label: 'Category Created' },
  { value: 'CATEGORY_UPDATED', label: 'Category Updated' },
  { value: 'CATEGORY_DELETED', label: 'Category Deleted' },
  { value: 'ORDER_STATUS_UPDATED', label: 'Order Updated' },
  { value: 'RENTAL_STATUS_UPDATED', label: 'Rental Updated' },
  { value: 'CUSTOMER_BLOCKED', label: 'Customer Blocked' },
  { value: 'CUSTOMER_UNBLOCKED', label: 'Customer Unblocked' },
  { value: 'SETTINGS_UPDATED', label: 'Settings Updated' }
];

const formatIstTime = (iso) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  } catch {
    return String(iso);
  }
};

const summarizeDevice = (ua) => {
  if (!ua || typeof ua !== 'string') return 'Unknown';
  const browser = ua.includes('Edg/')
    ? 'Edge'
    : ua.includes('Chrome/')
    ? 'Chrome'
    : ua.includes('Firefox/')
    ? 'Firefox'
    : ua.includes('Safari/')
    ? 'Safari'
    : ua.includes('Razorpay')
    ? 'Razorpay Hook'
    : 'Client';
  const os = ua.includes('Windows')
    ? 'Windows'
    : ua.includes('Android')
    ? 'Android'
    : ua.includes('iPhone') || ua.includes('iPad')
    ? 'iOS'
    : ua.includes('Mac OS')
    ? 'macOS'
    : ua.includes('Linux')
    ? 'Linux'
    : '';
  return os ? `${browser} / ${os}` : browser;
};

const escapeCsvCell = (raw) => {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
};

const StatusBadge = ({ status, tampering }) => {
  if (tampering) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 border border-red-300">
        <AlertTriangle className="w-3 h-3" /> FLAGGED
      </span>
    );
  }
  const norm = String(status || '').toLowerCase();
  if (norm === 'success' || norm === 'delivered') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 uppercase">
        <CheckCircle2 className="w-3 h-3" /> {norm}
      </span>
    );
  }
  if (norm === 'warning' || norm === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 uppercase">
        <AlertTriangle className="w-3 h-3" /> {norm}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 border border-red-200 uppercase">
      <XCircle className="w-3 h-3" /> {norm || 'failed'}
    </span>
  );
};

export default function AdminAuditLogs() {
  const [activeTab, setActiveTab] = useState('auth');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [eventFilter, setEventFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [tamperingOnly, setTamperingOnly] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const [summary, setSummary] = useState({
    failedLogins24h: 0,
    passwordResets24h: 0,
    paymentFlagsTotal: 0,
    failedEmails24h: 0,
    adminActions24h: 0
  });
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [settledKey, setSettledKey] = useState('');
  const [mediaStats, setMediaStats] = useState(null);
  const [orphanReport, setOrphanReport] = useState(null);
  const [scanningOrphans, setScanningOrphans] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let isMounted = true;
    api.get('/admin/logs/summary')
      .then((res) => {
        if (isMounted && res.data?.success) {
          setSummary(res.data.summary);
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [refreshTick]);

  const fetchKey = `${activeTab}|${debouncedSearch}|${eventFilter}|${statusFilter}|${tamperingOnly}|${fromDate}|${toDate}|${page}|${refreshTick}`;
  const loading = settledKey !== fetchKey;

  useEffect(() => {
    let isMounted = true;

    const params = { page, limit: 25 };
    if (debouncedSearch) params.search = debouncedSearch;
    if (fromDate) params.from = fromDate;
    if (toDate) params.to = toDate;

    let endpoint = '/admin/logs/auth';
    if (activeTab === 'auth') {
      if (eventFilter !== 'all') params.event_type = eventFilter;
      if (statusFilter !== 'all') params.status = statusFilter;
    } else if (activeTab === 'payment') {
      endpoint = '/payments/audit-logs';
      if (eventFilter !== 'all') params.event_type = eventFilter;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (tamperingOnly) params.tampering_only = 'true';
    } else if (activeTab === 'email') {
      endpoint = '/admin/logs/email';
      if (eventFilter !== 'all') params.templateType = eventFilter;
      if (statusFilter !== 'all') params.status = statusFilter;
    } else if (activeTab === 'admin') {
      endpoint = '/admin/logs/admin';
      if (eventFilter !== 'all') params.action = eventFilter;
    } else if (activeTab === 'media') {
      endpoint = '/admin/media/telemetry';
    }

    api.get(endpoint, { params })
      .then((res) => {
        if (!isMounted || !res.data?.success) return;
        setLogs(res.data.logs || []);
        setTotal(res.data.total || 0);
        setTotalPages(res.data.totalPages || 1);
        if (activeTab === 'media') {
          setMediaStats({
            cloudinary: res.data.cloudinary,
            compression: res.data.compression,
            policy: res.data.policy
          });
        }
      })
      .catch((err) => {
        console.error('[AuditLogs Load Error]', err);
        toast.error('Failed to load audit logs');
      })
      .finally(() => {
        if (isMounted) setSettledKey(fetchKey);
      });

    return () => {
      isMounted = false;
    };
  }, [fetchKey, activeTab, debouncedSearch, eventFilter, statusFilter, tamperingOnly, fromDate, toDate, page]);

  const switchTab = useCallback((nextTab) => {
    setActiveTab(nextTab);
    setEventFilter('all');
    setStatusFilter('all');
    setTamperingOnly(false);
    setPage(1);
  }, []);

  const handleExportCsv = () => {
    if (!logs.length) {
      toast.error('No rows to export on this page.');
      return;
    }

    let headers = [];
    let rows = [];

    if (activeTab === 'auth') {
      headers = ['Time', 'Event', 'Status', 'Email', 'Role', 'Method', 'IP', 'Device', 'Reason'];
      rows = logs.map((l) => [
        formatIstTime(l.createdAt),
        l.event_type,
        l.status,
        l.email,
        l.role,
        l.method,
        l.ip_address,
        summarizeDevice(l.user_agent),
        l.reason
      ]);
    } else if (activeTab === 'payment') {
      headers = ['Time', 'Event', 'Status', 'Tampering', 'Invoice / Order', 'Amount', 'Gateway Payment ID', 'IP'];
      rows = logs.map((l) => [
        formatIstTime(l.createdAt),
        l.event_type,
        l.status,
        l.tampering_detected ? 'YES' : 'NO',
        l.order?.invoice_number || l.gateway_order_id || '',
        l.amount || 0,
        l.gateway_payment_id || '',
        l.ip_address || ''
      ]);
    } else if (activeTab === 'email') {
      headers = ['Time', 'Recipient', 'Template', 'Channel', 'Status', 'Latency (ms)', 'Error'];
      rows = logs.map((l) => [
        formatIstTime(l.createdAt),
        l.recipient,
        l.templateType,
        l.channel,
        l.status,
        l.latencyMs || 0,
        l.errorMessage || ''
      ]);
    } else if (activeTab === 'media') {
      headers = ['Time', 'Kind', 'Status', 'Strategy', 'Original Bytes', 'Optimized Bytes', 'Saved Bytes', 'Saved %', 'Resolution', 'Duration (s)', 'Codec'];
      rows = logs.map((l) => [
        formatIstTime(l.createdAt),
        l.media_kind,
        l.status,
        l.strategy,
        l.original_bytes || 0,
        l.optimized_bytes || 0,
        l.saved_bytes || 0,
        l.saved_pct || 0,
        l.output_width ? `${l.output_width}x${l.output_height}` : '',
        l.duration_sec || 0,
        l.codec || l.format || ''
      ]);
    } else {
      headers = ['Time', 'Admin Email', 'Action', 'Target Type', 'Target', 'Summary', 'IP'];
      rows = logs.map((l) => [
        formatIstTime(l.createdAt),
        l.admin_email,
        l.action,
        l.target_type,
        l.target_label || l.target_id,
        l.summary,
        l.ip_address
      ]);
    }

    const csvText = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeTab}-audit-logs-page-${page}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${logs.length} row(s) to CSV`);
  };

  const handleScanOrphans = async () => {
    setScanningOrphans(true);
    try {
      const res = await api.get('/admin/media/orphans');
      if (res.data?.success) {
        setOrphanReport(res.data);
        toast.success(`Dry-run scan complete: ${res.data.orphanCount} unreferenced file(s) found.`);
      }
    } catch {
      toast.error('Failed to scan Cloudinary folder.');
    } finally {
      setScanningOrphans(false);
    }
  };

  const handlePurgeOrphans = async () => {
    if (!orphanReport?.orphanCount) return;
    if (!window.confirm(`Permanently delete ${orphanReport.orphanCount} unreferenced Cloudinary asset(s)? Active product media will not be touched.`)) {
      return;
    }
    setScanningOrphans(true);
    try {
      const res = await api.post('/admin/media/orphans/cleanup', { dryRun: false, confirm: true });
      if (res.data?.success) {
        toast.success(`Purged ${res.data.purged?.length || 0} unreferenced Cloudinary asset(s).`);
        setOrphanReport(null);
        setRefreshTick((t) => t + 1);
      }
    } catch {
      toast.error('Orphan purge failed.');
    } finally {
      setScanningOrphans(false);
    }
  };

  const eventOptions =
    activeTab === 'auth'
      ? AUTH_EVENTS
      : activeTab === 'payment'
      ? PAYMENT_EVENTS
      : activeTab === 'email'
      ? EMAIL_TEMPLATES
      : ADMIN_ACTIONS;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-sans uppercase tracking-[0.2em] text-[#8A5E12] font-bold block">
            — ENTERPRISE GOVERNANCE &amp; SECURITY
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold font-serif text-[#0D3B2A] tracking-tight mt-0.5 flex items-center gap-2.5">
            <ShieldAlert className="w-7 h-7 text-[#D4A24C]" />
            <span>Security &amp; Audit Logs</span>
          </h1>
          <p className="text-xs text-[#5A6B63] mt-1">
            Unified commercial audit trail across logins, password resets, payment anomaly alerts, OTP delivery, and admin changes.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="px-3.5 py-2 rounded-full bg-white border border-[#D4A24C]/40 text-[#0D3B2A] hover:bg-[#FAF7F2] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#8A5E12] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-4 py-2 rounded-full bg-[#0D3B2A] hover:bg-[#153423] text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition border border-[#D4A24C]/40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#D4A24C]" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* 24h KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Failed Logins / OTP (24h)', value: summary.failedLogins24h, tab: 'auth', warn: summary.failedLogins24h > 0 },
          { label: 'Password Resets (24h)', value: summary.passwordResets24h, tab: 'auth', warn: false },
          { label: 'Payment Flags (Total)', value: summary.paymentFlagsTotal, tab: 'payment', warn: summary.paymentFlagsTotal > 0 },
          { label: 'Failed Emails (24h)', value: summary.failedEmails24h, tab: 'email', warn: summary.failedEmails24h > 0 },
          { label: 'Admin Actions (24h)', value: summary.adminActions24h, tab: 'admin', warn: false }
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => switchTab(kpi.tab)}
            className={`text-left p-4 rounded-2xl border bg-white shadow-xs hover:shadow-md transition cursor-pointer ${
              kpi.warn ? 'border-red-200 bg-red-50/30' : 'border-[#D4A24C]/25'
            }`}
          >
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 font-bold block">
              {kpi.label}
            </span>
            <span className={`text-2xl font-serif font-bold mt-1 block ${kpi.warn ? 'text-red-700' : 'text-[#0D3B2A]'}`}>
              {kpi.value}
            </span>
          </button>
        ))}
      </div>

      {/* 4 Tabs Bar */}
      <div className="flex flex-wrap gap-2 border-b border-[#D4A24C]/25 pb-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                active
                  ? 'bg-[#0D3B2A] text-white border border-[#D4A24C]/60 shadow-sm'
                  : 'bg-white text-[#5A6B63] border border-slate-200 hover:text-[#0D3B2A] hover:border-[#D4A24C]/40'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#D4A24C]' : 'text-slate-400'}`} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Media Storage & Compression Health Panel (when Media & Storage tab active) */}
      {activeTab === 'media' && mediaStats && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-4 rounded-2xl bg-white border border-[#D4A24C]/25 shadow-xs space-y-1">
              <span className="text-[10px] font-mono uppercase text-slate-500 font-bold block">
                Cloudinary Credits ({mediaStats.cloudinary?.plan})
              </span>
              <span className="text-lg font-bold text-[#0D3B2A] font-serif block">
                {mediaStats.cloudinary?.creditsUsed ?? 0} / {mediaStats.cloudinary?.creditsLimit ?? 25} credits
              </span>
              <span className="text-[11px] text-slate-500 block">
                Bandwidth: {formatFileSize(mediaStats.cloudinary?.bandwidthBytes)} • Transforms: {mediaStats.cloudinary?.transformationsCount ?? 0}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-[#D4A24C]/25 shadow-xs space-y-1">
              <span className="text-[10px] font-mono uppercase text-slate-500 font-bold block">
                Stored Media Footprint
              </span>
              <span className="text-lg font-bold text-[#0D3B2A] font-serif block">
                {formatFileSize(mediaStats.cloudinary?.totalStorageBytes)} Total
              </span>
              <span className="text-[11px] text-slate-500 block">
                Videos ({mediaStats.cloudinary?.storedVideoCount ?? 0}): {formatFileSize(mediaStats.cloudinary?.storedVideoBytes)}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#D4A24C]/40 shadow-xs space-y-1">
              <span className="text-[10px] font-mono uppercase text-[#8A5E12] font-bold block">
                Video Compression Savings
              </span>
              <span className="text-lg font-bold text-[#0D3B2A] font-serif block">
                {formatFileSize(mediaStats.compression?.videoSavedBytes)} ({mediaStats.compression?.videoSavedPct ?? 0}%)
              </span>
              <span className="text-[11px] text-[#5A6B63] block">
                {formatFileSize(mediaStats.compression?.videoOriginalBytes)} → {formatFileSize(mediaStats.compression?.videoOptimizedBytes)}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-[#D4A24C]/25 shadow-xs space-y-1">
              <span className="text-[10px] font-mono uppercase text-slate-500 font-bold block">
                Upload Pipeline Health
              </span>
              <span className="text-lg font-bold text-emerald-700 font-serif block">
                {mediaStats.compression?.successRatePct ?? 100}% Success
              </span>
              <span className="text-[11px] text-slate-500 block">
                Total: {mediaStats.compression?.totalUploads ?? 0} ({mediaStats.compression?.failedUploads ?? 0} failed/rejected)
              </span>
            </div>
          </div>

          {/* Safe Dry-Run Orphan Scanner */}
          <div className="bg-white p-4 rounded-2xl border border-[#D4A24C]/25 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div>
              <span className="font-bold text-[#0D3B2A] flex items-center gap-1.5">
                <Film className="w-4 h-4 text-[#D4A24C]" />
                Unreferenced Asset Scanner (Max {mediaStats.policy?.maxFileSizeMb}MB / {mediaStats.policy?.maxDurationSec}s / {mediaStats.policy?.maxResolution}p {mediaStats.policy?.preferredCodec?.toUpperCase()})
              </span>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {orphanReport
                  ? `Scanned ${orphanReport.totalScanned} asset(s): ${orphanReport.orphanCount} unreferenced orphan(s) (${formatFileSize(orphanReport.totalOrphanBytes)}).`
                  : 'Run a read-only dry-run scan to detect any leftover Cloudinary media not attached to active catalog products.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleScanOrphans}
                disabled={scanningOrphans}
                className="px-3.5 py-2 rounded-full bg-[#FAF7F2] border border-[#D4A24C]/50 text-[#0D3B2A] hover:bg-[#F3E8D2] font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {scanningOrphans ? 'Scanning...' : 'Dry-Run Scan'}
              </button>
              {orphanReport?.orphanCount > 0 && (
                <button
                  type="button"
                  onClick={handlePurgeOrphans}
                  disabled={scanningOrphans}
                  className="px-3.5 py-2 rounded-full bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Purge {orphanReport.orphanCount} Orphans</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      {activeTab !== 'media' && (
      <div className="bg-white p-4 rounded-3xl border border-[#D4A24C]/25 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-[#8A5E12] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={
              activeTab === 'auth'
                ? 'Search email, IP, failure reason...'
                : activeTab === 'payment'
                ? 'Search Razorpay ID, IP, event...'
                : activeTab === 'email'
                ? 'Search recipient, channel, SMTP error...'
                : 'Search admin email, item label, summary...'
            }
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#0D3B2A]"
          />
        </div>

        <ThemeSelect
          value={eventFilter}
          onChange={(val) => {
            setEventFilter(val);
            setPage(1);
          }}
          options={eventOptions}
          variant="admin"
        />

        {activeTab === 'payment' ? (
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={tamperingOnly}
              onChange={(e) => {
                setTamperingOnly(e.target.checked);
                setPage(1);
              }}
              className="accent-red-600 w-4 h-4"
            />
            <span>Flagged / Tampering Only</span>
          </label>
        ) : activeTab !== 'admin' ? (
          <ThemeSelect
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val);
              setPage(1);
            }}
            options={
              activeTab === 'email'
                ? [
                    { value: 'all', label: 'All Delivery States' },
                    { value: 'delivered', label: 'Delivered' },
                    { value: 'failed', label: 'Failed' }
                  ]
                : [
                    { value: 'all', label: 'All Statuses' },
                    { value: 'success', label: 'Success' },
                    { value: 'failed', label: 'Failed' },
                    { value: 'warning', label: 'Warning' }
                  ]
            }
            variant="admin"
          />
        ) : (
          <div className="flex items-center px-3 py-2 rounded-xl bg-[#FAF7F2] border border-[#D4A24C]/25 text-[#8A5E12] font-mono text-[11px] font-bold">
            Showing {total} total events
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            title="From Date"
            className="w-1/2 px-2 py-2 bg-slate-50 border border-slate-300 rounded-xl text-[11px] focus:outline-none focus:border-[#0D3B2A]"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            title="To Date"
            className="w-1/2 px-2 py-2 bg-slate-50 border border-slate-300 rounded-xl text-[11px] focus:outline-none focus:border-[#0D3B2A]"
          />
        </div>
      </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-3xl border border-[#D4A24C]/25 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-20 text-center text-xs text-slate-400">Loading {activeTab} audit logs...</div>
        ) : logs.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <ShieldAlert className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-xs text-slate-500">No audit entries match the current filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4 font-bold">Timestamp</th>
                  {activeTab === 'auth' && (
                    <>
                      <th className="py-3 px-4 font-bold">Event</th>
                      <th className="py-3 px-4 font-bold">Status</th>
                      <th className="py-3 px-4 font-bold">Account / Role</th>
                      <th className="py-3 px-4 font-bold">IP / Device</th>
                      <th className="py-3 px-4 font-bold">Reason / Method</th>
                    </>
                  )}
                  {activeTab === 'payment' && (
                    <>
                      <th className="py-3 px-4 font-bold">Event</th>
                      <th className="py-3 px-4 font-bold">Status</th>
                      <th className="py-3 px-4 font-bold">Order / User</th>
                      <th className="py-3 px-4 font-bold">Amount</th>
                      <th className="py-3 px-4 font-bold">Gateway / IP</th>
                    </>
                  )}
                  {activeTab === 'email' && (
                    <>
                      <th className="py-3 px-4 font-bold">Recipient</th>
                      <th className="py-3 px-4 font-bold">Template</th>
                      <th className="py-3 px-4 font-bold">Channel</th>
                      <th className="py-3 px-4 font-bold">Status</th>
                      <th className="py-3 px-4 font-bold">Latency / Error</th>
                    </>
                  )}
                  {activeTab === 'admin' && (
                    <>
                      <th className="py-3 px-4 font-bold">Admin</th>
                      <th className="py-3 px-4 font-bold">Action</th>
                      <th className="py-3 px-4 font-bold">Target</th>
                      <th className="py-3 px-4 font-bold">Summary</th>
                      <th className="py-3 px-4 font-bold">IP</th>
                    </>
                  )}
                  {activeTab === 'media' && (
                    <>
                      <th className="py-3 px-4 font-bold">Media &amp; Tier</th>
                      <th className="py-3 px-4 font-bold">Status</th>
                      <th className="py-3 px-4 font-bold">Original → Optimized</th>
                      <th className="py-3 px-4 font-bold">Saved</th>
                      <th className="py-3 px-4 font-bold">Resolution / Codec</th>
                    </>
                  )}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {logs.map((row) => (
                  <tr key={row._id} className="hover:bg-slate-50 transition">
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {formatIstTime(row.createdAt)}
                    </td>

                    {activeTab === 'auth' && (
                      <>
                        <td className="py-3 px-4 font-mono font-bold text-[#0D3B2A] whitespace-nowrap">
                          {row.event_type}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-900 block">{row.email || '—'}</span>
                          <span className="text-[10px] font-mono uppercase text-[#8A5E12]">{row.role}</span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-mono text-slate-700 block">{row.ip_address || '—'}</span>
                          <span className="text-[10px] text-slate-400">{summarizeDevice(row.user_agent)}</span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs">
                          <span className="text-[10px] font-mono uppercase text-slate-400 mr-1.5">[{row.method}]</span>
                          <span>{row.reason || 'Completed cleanly'}</span>
                        </td>
                      </>
                    )}

                    {activeTab === 'payment' && (
                      <>
                        <td className="py-3 px-4 font-mono font-bold text-[#0D3B2A] whitespace-nowrap">
                          {row.event_type}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusBadge status={row.status} tampering={row.tampering_detected} />
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-900 block">
                            {row.order?.invoice_number || row.gateway_order_id || 'System'}
                          </span>
                          <span className="text-[10px] text-slate-500">{row.user?.email || 'Webhook / Guest'}</span>
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-800 whitespace-nowrap">
                          ₹{Number(row.amount || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                          <span className="block">{row.gateway_payment_id || row.gateway}</span>
                          <span className="text-[10px] text-slate-400">{row.ip_address || '—'}</span>
                        </td>
                      </>
                    )}

                    {activeTab === 'email' && (
                      <>
                        <td className="py-3 px-4 font-semibold text-slate-900">{row.recipient}</td>
                        <td className="py-3 px-4 font-mono text-[#0D3B2A]">{row.templateType}</td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600">{row.channel}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs">
                          <span className="font-mono text-[11px] mr-2">{row.latencyMs || 0}ms</span>
                          {row.errorMessage && <span className="text-red-600 text-[11px]">{row.errorMessage}</span>}
                        </td>
                      </>
                    )}

                    {activeTab === 'admin' && (
                      <>
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {row.admin_email || row.admin_user?.email || 'Admin'}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-[#0D3B2A] whitespace-nowrap">
                          {row.action}
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-[10px] font-mono uppercase text-[#8A5E12] block">{row.target_type}</span>
                          <span className="font-semibold text-slate-800">{row.target_label || row.target_id || '—'}</span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-sm">{row.summary || '—'}</td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500">{row.ip_address || '—'}</td>
                      </>
                    )}

                    {activeTab === 'media' && (
                      <>
                        <td className="py-3 px-4">
                          <span className="font-mono font-bold uppercase text-[#0D3B2A] block">
                            {row.media_kind} ({row.orientation || 'auto'})
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {row.strategy} • {row.source_tier}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                          {formatFileSize(row.original_bytes)} → <strong>{formatFileSize(row.optimized_bytes)}</strong>
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {row.saved_bytes > 0 ? `${formatFileSize(row.saved_bytes)} (${row.saved_pct}%)` : '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                          <span className="block">
                            {row.output_width ? `${row.output_width}×${row.output_height}` : '—'} • {row.codec || row.format || '—'}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {row.duration_sec ? `${Math.round(row.duration_sec)}s` : 'Static'} {row.error_message ? `• ${row.error_message}` : ''}
                          </span>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>
            Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({total} total logs)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-2 rounded-lg border border-[#D4A24C]/30 bg-white disabled:opacity-40 hover:bg-[#FAF7F2] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-2 rounded-lg border border-[#D4A24C]/30 bg-white disabled:opacity-40 hover:bg-[#FAF7F2] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
