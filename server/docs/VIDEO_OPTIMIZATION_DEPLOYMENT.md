# Video Optimization & Cloudinary Storage Architecture — Deployment Guide

## 1. Environment Runtime Compatibility (Render Free + Vercel Free)

| Environment | FFmpeg Installed? | Active Compression Path | Why |
| --- | --- | --- | --- |
| **Local / Docker / Worker Container** | Yes (`ffmpeg` + `ffprobe` in `PATH`) | `ffmpeg_local` (H.264/AAC MP4, `crf`, `-movflags +faststart`, `-map_metadata -1`) or Cloudinary incoming | Local CPU/disk handles temporary transcoding cleanly without memory/timeout limits |
| **Render Free Web Service (512 MB RAM)** | No (automatically disabled when `RENDER` env is set and `VIDEO_FFMPEG_ENABLED=auto`) | **Direct Browser Signed Upload (`POST /api/upload/signature`) -> Cloudinary Incoming Compression (`<= 35 MB`) / Async Eager (`35–100 MB`) -> Authoritative Verification (`POST /api/upload/verify-video`)** | Prevents Node 512 MB OOM crashes and Render 30–100s HTTP request timeouts on large uploads |
| **Vercel Frontend Edge** | N/A (static SPA + `/api/*` rewrite) | Client pre-flight `inspectVideoMetadata()` (`<= 100 MB`, `<= 120s`) + lazy `preload="none"` + WebP `poster` frames (`so_0,f_webp`) | Zero video downloads on catalog listing pages; instant poster display with zero CLS |

> [!NOTE]
> If scaling beyond Cloudinary Free's 25 monthly credits or processing frequent 100 MB+ raw videos, attach a dedicated background worker (BullMQ / Redis worker with FFmpeg or Cloudflare Stream / AWS MediaConvert) rather than running FFmpeg inside the public web server process.

---

## 2. Environment Variables (`server/.env`)

```env
# Required Cloudinary Credentials
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
CLOUDINARY_FOLDER=technova-hardware

# Configurable Video Policy Defaults
VIDEO_MAX_SIZE_MB=100              # Cloudinary Free ceiling = 100 MB
VIDEO_MAX_DURATION_SEC=120         # Maximum clip duration in seconds
VIDEO_MAX_RESOLUTION=1080          # 1080 or 720 max short-edge ceiling
VIDEO_OPTIMIZE_1080P_TO_720P=false # Set true for aggressive storage savings on 1080p inputs
VIDEO_PREFERRED_CODEC=h264
VIDEO_PREFERRED_FORMAT=mp4
VIDEO_QUALITY_PRESET=auto:good
VIDEO_FFMPEG_CRF=26                # Lower = higher quality (18..32)
VIDEO_FFMPEG_ENABLED=auto          # auto | true | false
VIDEO_STRIP_METADATA=true
```

---

## 3. Rollback Instructions

1. **Revert Application Code Safely:**
   - Identify last stable commit before media policy changes (`git log -n 5 --oneline`).
   - Run `git revert <commit_hash>` and push to `main` (Vercel and Render redeploy automatically).
2. **Disable Local FFmpeg Immediately Without Code Change:**
   - Set `VIDEO_FFMPEG_ENABLED=false` in Render / host environment variables and restart service.
3. **Preserve Database Backward Compatibility:**
   - All new `Product.images[]` metadata subfields (`original_bytes`, `optimized_bytes`, `duration_sec`, `codec`, etc.) and `MediaUploadLog` collection are purely additive and optional; existing product queries and storefront views continue functioning unchanged across versions.
