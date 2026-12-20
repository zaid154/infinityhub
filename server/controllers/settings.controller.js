import SiteSettings from '../models/SiteSettings.js';
import SettingsAuditLog from '../models/SettingsAuditLog.js';
import DeliveryZone from '../models/DeliveryZone.js';
import { appCache, buildCacheKey, invalidateDeliveryCaches, invalidateSettingsCaches } from '../utils/cache.js';
import {
  isSafeHttpUrl,
  isSafeMapsEmbedUrl,
  isValidObjectId,
  pickAllowedFields,
  sanitizePlainRecord,
  sanitizeString
} from '../middleware/validate.js';
import { resolveClientIp } from '../middleware/securityMiddleware.js';
import { getCachedActiveDeliveryZones } from '../utils/inventory.js';
import { logAdminAction } from '../utils/auditLogger.js';

const SETTINGS_ALLOWED_FIELDS = [
  'brand_name',
  'brand_name_short',
  'company_name',
  'tagline',
  'tm_symbol',
  'is_tm_registered_confirmed',
  'logo_url',
  'favicon_url',
  'website_url',
  'legal_name',
  'cin_number',
  'gst_number',
  'registered_address',
  'operations_address',
  'address',
  'jurisdiction_city',
  'iso_cert_number',
  'epr_registration_number',
  'phone',
  'whatsapp',
  'email',
  'support_email',
  'procurement_email',
  'business_hours',
  'warehouse_locations',
  'support_sla',
  'google_maps_embed_url',
  'grievance_officer',
  'third_party_disclaimer',
  'signatory_name',
  'signatory_designation',
  'signature_url',
  'company_seal_url',
  'invoice_prefix',
  'category_gst_rates',
  'default_gst_rate',
  'bank_details',
  'social_links',
  'legal_version'
];

const DELIVERY_ZONE_FIELDS = [
  'zone_name',
  'cities',
  'states',
  'pincode_prefixes',
  'delivery_charge',
  'estimated_days',
  'is_active'
];

// Filter only public-safe fields (never expose banking, seals, or authorized signatures publicly)
export const extractPublicSettings = (settings) => ({
  brand_name: settings.brand_name || 'Demo Infotech',
  brand_name_short: settings.brand_name_short || 'Demo',
  company_name: settings.company_name || settings.brand_name || 'Demo Infotech',
  tagline: settings.tagline || 'Enterprise Hardware Solutions, Flexible Corporate Rentals & ITAD Lifecycle Management',
  tm_symbol: settings.tm_symbol || 'TM',
  is_tm_registered_confirmed: Boolean(settings.is_tm_registered_confirmed),
  logo_url: isSafeHttpUrl(settings.logo_url, { allowRelative: true }) ? (settings.logo_url || '') : '',
  favicon_url: isSafeHttpUrl(settings.favicon_url, { allowRelative: true }) ? (settings.favicon_url || '') : '',
  website_url: isSafeHttpUrl(settings.website_url) ? (settings.website_url || 'http://localhost:5173') : 'http://localhost:5173',
  legal_name: settings.legal_name || 'Demo Infotech Private Limited [PLACEHOLDER]',
  cin_number: settings.cin_number || 'U72900DL2024PTC000000 [PLACEHOLDER]',
  gst_number: settings.gst_number || '07AAAAA0000A1Z5 [PLACEHOLDER]',
  registered_address: settings.registered_address || 'Unit No. 101, First Floor, Commercial Tower, Barakhamba Road, Connaught Place, New Delhi 110001, India [PLACEHOLDER]',
  operations_address: settings.operations_address || settings.address || 'Plot No. 42, Sector 18, Electronic City / Industrial Area, Delhi NCR · Bangalore, India [PLACEHOLDER]',
  address: settings.address || 'Plot No. 42, Sector 18, Electronic City / Industrial Area, Delhi NCR · Bangalore, India [PLACEHOLDER]',
  jurisdiction_city: settings.jurisdiction_city || 'New Delhi',
  iso_cert_number: settings.iso_cert_number || '',
  epr_registration_number: settings.epr_registration_number || 'CPCB/EPR/2024/000000 [PLACEHOLDER]',
  phone: settings.phone || '+91 XXXXX XXXXX [PLACEHOLDER]',
  whatsapp: settings.whatsapp || '+91 XXXXX XXXXX [PLACEHOLDER]',
  email: settings.email || settings.procurement_email || 'procurement@example.com [PLACEHOLDER]',
  support_email: settings.support_email || 'support@example.com [PLACEHOLDER]',
  procurement_email: settings.procurement_email || 'procurement@example.com [PLACEHOLDER]',
  business_hours: settings.business_hours || 'Monday – Saturday: 9:30 AM – 7:30 PM IST',
  warehouse_locations: settings.warehouse_locations || 'Electronic City Phase 1, Bangalore · Okhla Industrial Area, Delhi NCR · Mumbai, India',
  support_sla: settings.support_sla || '24–48h Hardware Standby Replacement SLA (Subject to SLA Terms)',
  google_maps_embed_url: isSafeMapsEmbedUrl(settings.google_maps_embed_url) ? (settings.google_maps_embed_url || '') : '',
  grievance_officer: settings.grievance_officer || {
    name: 'Statutory Grievance Officer [PLACEHOLDER]',
    designation: 'Head of Legal & Enterprise Compliance',
    email: 'grievance@example.com [PLACEHOLDER]',
    phone: '+91 XXXXX XXXXX [PLACEHOLDER]',
    address: 'Unit No. 101, Legal Grievance Cell, Connaught Place, New Delhi 110001 [PLACEHOLDER]'
  },
  third_party_disclaimer: settings.third_party_disclaimer || '',
  invoice_prefix: settings.invoice_prefix || 'INV',
  default_gst_rate: settings.default_gst_rate || 18,
  category_gst_rates: settings.category_gst_rates || [],
  social_links: settings.social_links || {},
  legal_version: settings.legal_version || '1.0',
  legal_last_updated: settings.legal_last_updated || new Date(),
  settings_version: settings.settings_version || 1
});

const getPublicSettingsPayload = async () => {
  const key = buildCacheKey('settings', { scope: 'public' });
  return appCache.getOrLoad(
    key,
    async () => {
      let settings = await SiteSettings.findOne().lean();
      if (!settings) {
        const created = await SiteSettings.create({});
        settings = created.toObject();
      }
      return extractPublicSettings(settings);
    },
    { ttlMs: 60_000, swrMs: 120_000 }
  );
};

// @desc    Get public sanitized company settings (Singleflight + SWR cached)
// @route   GET /api/settings/public
// @access  Public
export const getPublicSettings = async (req, res, next) => {
  try {
    const publicSafe = await getPublicSettingsPayload();
    // Keep fast Render RAM caching inside appCache, but forbid browser/Vercel edge caching so brand updates go live immediately
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.status(200).json({ success: true, settings: publicSafe });
  } catch (error) {
    next(error);
  }
};

// @desc    Get remittance bank instructions for signed-in PO invoice customers
// @route   GET /api/settings/remittance
// @access  Private (Authenticated users)
export const getRemittanceDetails = async (req, res, next) => {
  try {
    const settings = await SiteSettings.findOne().lean();
    res.set('Cache-Control', 'private, no-store');
    res.status(200).json({
      success: true,
      remittance: {
        brand_name: settings?.brand_name || 'Demo Infotech',
        legal_name: settings?.legal_name || 'Demo Infotech Private Limited [PLACEHOLDER]',
        gst_number: settings?.gst_number || '',
        bank_details: settings?.bank_details || {}
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get settings (Full + audit logs for Admin; sanitized public fields for anonymous/non-admin on /api/settings)
// @route   GET /api/settings or GET /api/admin/settings
// @access  Admin for /api/admin/settings; sanitized public fallback on /api/settings
export const getSettings = async (req, res, next) => {
  try {
    const isAdminRoute = req.baseUrl && req.baseUrl.includes('/admin');
    const isAdmin = Boolean(req.user && req.user.role === 'admin');

    if (isAdminRoute && !isAdmin) {
      return res.status(req.user ? 403 : 401).json({
        success: false,
        message: req.user
          ? 'Forbidden. Admin privileges required.'
          : 'Access denied. Authentication required.'
      });
    }

    if (!isAdmin) {
      const publicSafe = await getPublicSettingsPayload();
      return res.status(200).json({
        success: true,
        settings: publicSafe
      });
    }

    let settings = await SiteSettings.findOne();
    if (!settings) {
      settings = await SiteSettings.create({});
    }

    const recentAudits = await SettingsAuditLog.find()
      .populate('modified_by', 'name email')
      .sort({ createdAt: -1 })
      .limit(15)
      .lean();

    const formattedAudits = recentAudits.map((log) => ({
      ...log,
      action: log.user_agent === 'One-Click Admin Revert' ? 'Reverted' : 'Updated',
      changed_by_name: log.modified_by?.name || log.user_email || 'Administrator',
      changed_by_email: log.user_email || log.modified_by?.email || '',
      changed_fields: Object.keys(log.updated_values || {})
    }));

    res.set('Cache-Control', 'private, no-store');
    res.status(200).json({
      success: true,
      settings,
      auditHistory: formattedAudits,
      auditLogs: formattedAudits
    });
  } catch (error) {
    next(error);
  }
};

// Validation patterns for Indian corporate compliance
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;

const validateSettingsUrls = (updates) => {
  const urlFields = ['logo_url', 'favicon_url', 'website_url', 'signature_url', 'company_seal_url'];
  for (const field of urlFields) {
    if (updates[field] !== undefined && !isSafeHttpUrl(updates[field], { allowRelative: field === 'logo_url' || field === 'favicon_url' })) {
      return `Invalid URL supplied for ${field}. Only HTTP/HTTPS URLs are permitted.`;
    }
  }
  if (updates.google_maps_embed_url !== undefined && !isSafeMapsEmbedUrl(updates.google_maps_embed_url)) {
    return 'Invalid Google Maps embed URL. Only https://www.google.com/maps or https://maps.google.com embed URLs are permitted.';
  }
  if (updates.social_links && typeof updates.social_links === 'object') {
    for (const [network, link] of Object.entries(updates.social_links)) {
      if (link && !isSafeHttpUrl(link)) {
        return `Invalid URL for social_links.${network}. Only HTTP/HTTPS URLs are permitted.`;
      }
    }
  }
  return null;
};

// @desc    Update settings with validation and audit logging
// @route   PUT /api/settings or PUT /api/admin/settings
// @access  Admin only
export const updateSettings = async (req, res, next) => {
  try {
    let settings = await SiteSettings.findOne();
    if (!settings) {
      settings = new SiteSettings();
    }

    const previousSnapshot = settings.toObject();
    const updates = pickAllowedFields(req.body, SETTINGS_ALLOWED_FIELDS);

    const urlValidationError = validateSettingsUrls(updates);
    if (urlValidationError) {
      return res.status(400).json({ success: false, message: urlValidationError });
    }

    if (updates.grievance_officer !== undefined) {
      updates.grievance_officer = sanitizePlainRecord(updates.grievance_officer, { maxKeys: 10, maxValueLength: 300 });
    }
    if (updates.bank_details !== undefined) {
      updates.bank_details = sanitizePlainRecord(updates.bank_details, { maxKeys: 10, maxValueLength: 200 });
    }
    if (updates.social_links !== undefined) {
      updates.social_links = sanitizePlainRecord(updates.social_links, { maxKeys: 10, maxValueLength: 300 });
    }
    if (Array.isArray(updates.category_gst_rates)) {
      updates.category_gst_rates = updates.category_gst_rates.slice(0, 30).map((entry) => {
        const clean = sanitizePlainRecord(entry, { maxKeys: 8, maxValueLength: 250 });
        if (clean.gst_rate !== undefined) {
          const rate = Number(clean.gst_rate);
          clean.gst_rate = Number.isFinite(rate) && rate >= 0 && rate <= 28 ? rate : 18;
        }
        return clean;
      });
    }

    // 1. Validation: GSTIN format (if real value provided, not placeholder)
    if (typeof updates.gst_number === 'string' && updates.gst_number && !updates.gst_number.includes('[PLACEHOLDER]')) {
      const cleanGst = updates.gst_number.trim().toUpperCase();
      if (!GSTIN_REGEX.test(cleanGst)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid GSTIN format. Standard Indian GSTIN must be 15 alphanumeric characters (e.g. 07AAAAA0000A1Z5).'
        });
      }
      updates.gst_number = cleanGst;
    }

    // 2. Validation: CIN format (if real value provided, not placeholder)
    if (typeof updates.cin_number === 'string' && updates.cin_number && !updates.cin_number.includes('[PLACEHOLDER]')) {
      const cleanCin = updates.cin_number.trim().toUpperCase();
      if (!CIN_REGEX.test(cleanCin)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid Corporate Identity Number (CIN). Standard Indian CIN must be 21 characters (e.g. U72900DL2024PTC000000).'
        });
      }
      updates.cin_number = cleanCin;
    }

    // 3. Validation: Trademark Symbol Safeguard (Section 107 Trade Marks Act 1999)
    if (updates.tm_symbol === 'R' && !updates.is_tm_registered_confirmed) {
      return res.status(400).json({
        success: false,
        message: 'Statutory Restriction: Representing an unregistered trademark with the (R) registered symbol is prohibited under Section 107 of the Trade Marks Act 1999. Please confirm trademark registration or use TM.'
      });
    }

    // 4. Check if legal/registration fields changed to update legal_last_updated
    const legalFields = ['legal_name', 'cin_number', 'gst_number', 'registered_address', 'jurisdiction_city', 'grievance_officer'];
    let legalChanged = false;
    legalFields.forEach((lf) => {
      if (updates[lf] !== undefined && JSON.stringify(updates[lf]) !== JSON.stringify(settings[lf])) {
        legalChanged = true;
      }
    });

    if (legalChanged) {
      settings.legal_last_updated = new Date();
    }

    Object.entries(updates).forEach(([field, value]) => {
      settings[field] = value;
    });

    // Sync company_name with brand_name if brand_name updated
    if (updates.brand_name) {
      settings.company_name = updates.brand_name;
    }

    // Increment version
    const newVersion = (settings.settings_version || 1) + 1;
    settings.settings_version = newVersion;

    await settings.save();

    if (req.user && req.user._id) {
      await SettingsAuditLog.create({
        modified_by: req.user._id,
        user_email: req.user.email || '',
        previous_values: previousSnapshot,
        updated_values: updates,
        version_number: newVersion,
        ip_address: resolveClientIp(req),
        user_agent: sanitizeString(req.headers['user-agent'], 300)
      });
    }

    await logAdminAction(req, {
      action: 'SETTINGS_UPDATED',
      target_type: 'settings',
      target_id: settings._id || 'global',
      target_label: `Version v${newVersion}`,
      summary: `Updated site settings keys [${Object.keys(updates).join(', ')}] (v${newVersion})`
    });

    invalidateSettingsCaches();

    res.status(200).json({
      success: true,
      message: 'Company settings updated successfully',
      settings
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Revert to previous settings version
// @route   POST /api/admin/settings/revert
// @access  Admin only
export const revertSettings = async (req, res, next) => {
  try {
    const latestAudit = await SettingsAuditLog.findOne().sort({ createdAt: -1 });
    if (!latestAudit || !latestAudit.previous_values) {
      return res.status(400).json({
        success: false,
        message: 'No previous settings version available to revert.'
      });
    }

    let settings = await SiteSettings.findOne();
    if (!settings) {
      settings = new SiteSettings();
    }

    const currentSnapshot = settings.toObject();
    const restoreData = pickAllowedFields(latestAudit.previous_values, SETTINGS_ALLOWED_FIELDS);

    Object.entries(restoreData).forEach(([k, v]) => {
      settings[k] = v;
    });

    const newVersion = (settings.settings_version || 1) + 1;
    settings.settings_version = newVersion;
    settings.legal_last_updated = new Date();
    await settings.save();

    if (req.user && req.user._id) {
      await SettingsAuditLog.create({
        modified_by: req.user._id,
        user_email: req.user.email || '',
        previous_values: currentSnapshot,
        updated_values: restoreData,
        version_number: newVersion,
        ip_address: resolveClientIp(req),
        user_agent: 'One-Click Admin Revert'
      });
    }

    await logAdminAction(req, {
      action: 'SETTINGS_UPDATED',
      target_type: 'settings',
      target_id: settings._id || 'global',
      target_label: `Version v${newVersion} (Revert)`,
      summary: `Reverted site settings to snapshot from version v${latestAudit.version_number}`
    });

    invalidateSettingsCaches();

    res.status(200).json({
      success: true,
      message: `Successfully reverted to version from ${new Date(latestAudit.createdAt).toLocaleString()}`,
      settings
    });
  } catch (error) {
    next(error);
  }
};

// Delivery Zones
export const getDeliveryZones = async (req, res, next) => {
  try {
    const zones = await getCachedActiveDeliveryZones();
    res.set('Cache-Control', 'public, max-age=120, s-maxage=600, stale-while-revalidate=3600');
    res.status(200).json({ success: true, count: zones.length, zones });
  } catch (error) {
    next(error);
  }
};

export const checkPincodeDelivery = async (req, res, next) => {
  try {
    const rawPin = typeof req.params.pincode === 'string' ? req.params.pincode.trim() : '';
    if (!/^\d{4,10}$/.test(rawPin)) {
      return res.status(400).json({ success: false, message: 'Valid numeric pincode is required.' });
    }

    const activeZones = await getCachedActiveDeliveryZones();

    // Match longest matching pincode prefix against DeliveryZone.pincode_prefixes
    let bestZone = null;
    let bestPrefixLen = -1;
    for (const z of activeZones) {
      if (!Array.isArray(z.pincode_prefixes)) continue;
      for (const prefix of z.pincode_prefixes) {
        const cleanPrefix = String(prefix || '').trim();
        if (cleanPrefix && rawPin.startsWith(cleanPrefix) && cleanPrefix.length > bestPrefixLen) {
          bestZone = z;
          bestPrefixLen = cleanPrefix.length;
        }
      }
    }

    if (!bestZone) {
      return res.status(200).json({
        success: true,
        serviceable: false,
        message: `Pincode ${rawPin} is served via Pan-India Carrier Surface Dispatch (5-7 business days). Contact desk for dedicated delivery.`
      });
    }

    res.status(200).json({
      success: true,
      serviceable: true,
      zone: {
        zone_name: bestZone.zone_name,
        cities: bestZone.cities,
        states: bestZone.states,
        estimated_days: bestZone.estimated_days,
        delivery_charge: bestZone.delivery_charge,
        // Backward-friendly keys mapped accurately from schema fields
        delivery_days: bestZone.estimated_days,
        shipping_charge: bestZone.delivery_charge
      }
    });
  } catch (error) {
    next(error);
  }
};

const sanitizeZoneBody = (body) => {
  const data = pickAllowedFields(body, DELIVERY_ZONE_FIELDS);
  if (typeof data.zone_name === 'string') {
    data.zone_name = sanitizeString(data.zone_name, 100);
  }
  if (typeof data.estimated_days === 'string') {
    data.estimated_days = sanitizeString(data.estimated_days, 80);
  }
  if (data.delivery_charge !== undefined) {
    const num = Number(data.delivery_charge);
    data.delivery_charge = Number.isFinite(num) && num >= 0 ? num : 0;
  }
  if (typeof data.cities === 'string') {
    data.cities = data.cities.split(',').map((c) => sanitizeString(c, 80)).filter(Boolean);
  } else if (Array.isArray(data.cities)) {
    data.cities = data.cities.map((c) => sanitizeString(c, 80)).filter(Boolean);
  }
  if (typeof data.states === 'string') {
    data.states = data.states.split(',').map((s) => sanitizeString(s, 80)).filter(Boolean);
  } else if (Array.isArray(data.states)) {
    data.states = data.states.map((s) => sanitizeString(s, 80)).filter(Boolean);
  }
  if (typeof data.pincode_prefixes === 'string') {
    data.pincode_prefixes = data.pincode_prefixes.split(',').map((p) => sanitizeString(p, 16)).filter(Boolean);
  } else if (Array.isArray(data.pincode_prefixes)) {
    data.pincode_prefixes = data.pincode_prefixes.map((p) => sanitizeString(p, 16)).filter(Boolean);
  }
  return data;
};

export const addDeliveryZone = async (req, res, next) => {
  try {
    const zone = await DeliveryZone.create(sanitizeZoneBody(req.body));
    invalidateDeliveryCaches();
    res.status(201).json({ success: true, zone });
  } catch (error) {
    next(error);
  }
};

export const updateDeliveryZone = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid delivery zone identifier' });
    }
    const zone = await DeliveryZone.findByIdAndUpdate(
      req.params.id,
      sanitizeZoneBody(req.body),
      { new: true, runValidators: true }
    );
    if (!zone) {
      return res.status(404).json({ success: false, message: 'Delivery zone not found' });
    }
    invalidateDeliveryCaches();
    res.status(200).json({ success: true, zone });
  } catch (error) {
    next(error);
  }
};

export const deleteDeliveryZone = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid delivery zone identifier' });
    }
    const zone = await DeliveryZone.findByIdAndDelete(req.params.id);
    if (!zone) {
      return res.status(404).json({ success: false, message: 'Delivery zone not found' });
    }
    invalidateDeliveryCaches();
    res.status(200).json({ success: true, message: 'Delivery zone removed' });
  } catch (error) {
    next(error);
  }
};
