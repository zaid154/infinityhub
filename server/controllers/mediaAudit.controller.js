import cloudinary from '../config/cloudinary.js';
import MediaUploadLog from '../models/MediaUploadLog.js';
import { getVideoPolicy } from '../config/videoPolicy.js';
import { scanOrphanedCloudinaryAssets } from '../utils/cloudinaryMedia.js';
import { logAdminAction } from '../utils/auditLogger.js';
import { parsePagination } from '../middleware/validate.js';

// @desc    Get Cloudinary storage usage, video inventory size, compression savings, and recent optimization telemetry
// @route   GET /api/admin/media/telemetry
// @access  Admin only
export const getMediaTelemetry = async (req, res, next) => {
  try {
    const policy = getVideoPolicy();
    const folder = process.env.CLOUDINARY_FOLDER || 'technova-hardware';
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 100 });

    const [usageData, videoResources, aggStats, recentLogs, totalLogs] = await Promise.all([
      cloudinary.api.usage().catch(() => null),
      cloudinary.api
        .resources({
          type: 'upload',
          resource_type: 'video',
          prefix: folder,
          max_results: 100
        })
        .catch(() => ({ resources: [] })),
      MediaUploadLog.aggregate([
        {
          $group: {
            _id: { kind: '$media_kind', status: '$status' },
            count: { $sum: 1 },
            originalBytes: { $sum: '$original_bytes' },
            optimizedBytes: { $sum: '$optimized_bytes' },
            savedBytes: { $sum: '$saved_bytes' }
          }
        }
      ]),
      MediaUploadLog.find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      MediaUploadLog.countDocuments()
    ]);

    const videoList = Array.isArray(videoResources?.resources) ? videoResources.resources : [];
    const videoStorageBytes = videoList.reduce((sum, r) => sum + (Number(r.bytes) || 0), 0);

    let totalUploads = 0;
    let successUploads = 0;
    let failedUploads = 0;
    let videoOriginalBytes = 0;
    let videoOptimizedBytes = 0;
    let videoSavedBytes = 0;
    let totalOriginalBytes = 0;
    let totalOptimizedBytes = 0;
    let totalSavedBytes = 0;

    for (const row of aggStats || []) {
      const count = Number(row.count) || 0;
      totalUploads += count;
      if (row._id?.status === 'success') {
        successUploads += count;
        totalOriginalBytes += Number(row.originalBytes) || 0;
        totalOptimizedBytes += Number(row.optimizedBytes) || 0;
        totalSavedBytes += Number(row.savedBytes) || 0;
        if (row._id?.kind === 'video') {
          videoOriginalBytes += Number(row.originalBytes) || 0;
          videoOptimizedBytes += Number(row.optimizedBytes) || 0;
          videoSavedBytes += Number(row.savedBytes) || 0;
        }
      } else {
        failedUploads += count;
      }
    }

    const totalSavedPct =
      totalOriginalBytes > 0 ? Math.round((totalSavedBytes / totalOriginalBytes) * 1000) / 10 : 0;
    const videoSavedPct =
      videoOriginalBytes > 0 ? Math.round((videoSavedBytes / videoOriginalBytes) * 1000) / 10 : 0;
    const successRatePct = totalUploads > 0 ? Math.round((successUploads / totalUploads) * 1000) / 10 : 100;

    res.status(200).json({
      success: true,
      policy: {
        maxFileSizeMb: policy.maxFileSizeMb,
        maxDurationSec: policy.maxDurationSec,
        maxResolution: policy.maxResolution,
        optimize1080pTo720p: policy.optimize1080pTo720p,
        preferredCodec: policy.preferredCodec,
        preferredFormat: policy.preferredFormat,
        qualityPreset: policy.qualityPreset
      },
      cloudinary: usageData
        ? {
            plan: usageData.plan || 'Free',
            creditsUsed: Number(usageData.credits?.usage) || 0,
            creditsLimit: Number(usageData.credits?.limit) || 25,
            creditsUsedPct: Number(usageData.credits?.used_percent) || 0,
            totalStorageBytes: Number(usageData.storage?.usage) || 0,
            bandwidthBytes: Number(usageData.bandwidth?.usage) || 0,
            transformationsCount: Number(usageData.transformations?.usage) || 0,
            totalResources: Number(usageData.resources) || 0,
            derivedResources: Number(usageData.derived_resources) || 0,
            storedVideoCount: videoList.length,
            storedVideoBytes: videoStorageBytes
          }
        : {
            plan: 'Unavailable',
            creditsUsed: 0,
            creditsLimit: 25,
            creditsUsedPct: 0,
            totalStorageBytes: 0,
            bandwidthBytes: 0,
            transformationsCount: 0,
            totalResources: 0,
            derivedResources: 0,
            storedVideoCount: videoList.length,
            storedVideoBytes: videoStorageBytes
          },
      compression: {
        totalUploads,
        successUploads,
        failedUploads,
        successRatePct,
        totalOriginalBytes,
        totalOptimizedBytes,
        totalSavedBytes,
        totalSavedPct,
        videoOriginalBytes,
        videoOptimizedBytes,
        videoSavedBytes,
        videoSavedPct
      },
      logs: recentLogs,
      total: totalLogs,
      page,
      totalPages: Math.max(1, Math.ceil(totalLogs / limit))
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Dry-run inspect unreferenced Cloudinary assets (NEVER deletes in GET)
// @route   GET /api/admin/media/orphans
// @access  Admin only
export const inspectOrphanMedia = async (req, res, next) => {
  try {
    const report = await scanOrphanedCloudinaryAssets({ dryRun: true, confirmExecute: false });
    res.status(200).json({ success: true, ...report });
  } catch (error) {
    next(error);
  }
};

// @desc    Purge confirmed unreferenced Cloudinary assets (requires explicit confirm: true)
// @route   POST /api/admin/media/orphans/cleanup
// @access  Admin only
export const purgeOrphanMedia = async (req, res, next) => {
  try {
    const confirmExecute = req.body?.confirm === true && req.body?.dryRun === false;
    const report = await scanOrphanedCloudinaryAssets({
      dryRun: !confirmExecute,
      confirmExecute
    });

    if (confirmExecute && report.purged.length > 0) {
      await logAdminAction(req, {
        action: 'SETTINGS_UPDATED',
        target_type: 'settings',
        target_id: 'cloudinary-orphans',
        target_label: `Cloudinary Orphan Purge (${report.purged.length})`,
        summary: `Purged ${report.purged.length} unreferenced Cloudinary asset(s)`
      });
    }

    res.status(200).json({ success: true, ...report });
  } catch (error) {
    next(error);
  }
};
