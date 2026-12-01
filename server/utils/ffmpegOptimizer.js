import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let cachedAvailability = null;

/**
 * Safely checks whether ffmpeg and ffprobe executables are available and permitted by configuration.
 * Caches availability per process and fails gracefully on serverless/Render containers lacking binaries.
 */
export const isFfmpegAvailable = async (ffmpegMode = (process.env.VIDEO_FFMPEG_ENABLED || 'auto').toLowerCase()) => {
  if (ffmpegMode === 'false' || ffmpegMode === '0') return false;
  if (ffmpegMode === 'auto' && process.env.RENDER) return false; // Never burn 512MB Render web RAM with local software encoding
  if (cachedAvailability !== null && ffmpegMode !== 'true') return cachedAvailability;

  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000, windowsHide: true });
    await execFileAsync('ffprobe', ['-version'], { timeout: 3000, windowsHide: true });
    cachedAvailability = true;
    return true;
  } catch {
    cachedAvailability = false;
    return false;
  }
};

/**
 * Writes a buffer to a unique temporary file in OS tmpdir, executes fn(tmpPath),
 * and guarantees cleanup even if execution throws or times out.
 */
const withTempVideoFile = async (buffer, ext, fn) => {
  const safeExt = /^[a-z0-9]{2,5}$/i.test(ext) ? ext.toLowerCase() : 'mp4';
  const tmpIn = path.join(os.tmpdir(), `ih-in-${crypto.randomUUID()}.${safeExt}`);
  const tmpOut = path.join(os.tmpdir(), `ih-out-${crypto.randomUUID()}.mp4`);
  try {
    await fs.writeFile(tmpIn, buffer);
    return await fn(tmpIn, tmpOut);
  } finally {
    await Promise.allSettled([
      fs.unlink(tmpIn).catch(() => {}),
      fs.unlink(tmpOut).catch(() => {})
    ]);
  }
};

/**
 * Inspects true video container, codec, resolution, duration, bitrate, and audio track using ffprobe.
 * Invokes execFile directly (no shell) to eliminate command injection.
 */
export const probeVideoBuffer = async (buffer, ext = 'mp4') =>
  withTempVideoFile(buffer, ext, async (tmpIn) => probeVideoFile(tmpIn));

export const probeVideoFile = async (filePath) => {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 10_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true }
  );

  const parsed = JSON.parse(stdout || '{}');
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  if (!videoStream) {
    return { valid: false, reason: 'No valid video stream detected inside file' };
  }

  return {
    valid: true,
    width: Number(videoStream.width) || 0,
    height: Number(videoStream.height) || 0,
    codec: String(videoStream.codec_name || '').toLowerCase(),
    duration: Number(parsed.format?.duration || videoStream.duration || 0),
    bitRate: Number(parsed.format?.bit_rate || videoStream.bit_rate || 0),
    hasAudio: Boolean(audioStream),
    audioCodec: audioStream ? String(audioStream.codec_name || '').toLowerCase() : ''
  };
};

/**
 * Compresses a video buffer locally with bounded CPU threads, H.264/MP4 + faststart,
 * preserving aspect ratio & audio cleanly and returning the smaller buffer.
 */
export const compressVideoBufferWithFfmpeg = async (buffer, plan, { ext = 'mp4', timeoutMs = 60_000 } = {}) =>
  withTempVideoFile(buffer, ext, async (tmpIn, tmpOut) => {
    const startMs = Date.now();
    const scaleExpr = `scale='min(${plan.limitWidth},iw)':'min(${plan.limitHeight},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2`;

    const args = [
      '-y',
      '-i',
      tmpIn,
      '-vf',
      scaleExpr,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      String(plan.crf || 26),
      '-maxrate',
      plan.targetBitrate || '2200k',
      '-bufsize',
      `${(Number.parseInt(plan.targetBitrate || '2200', 10) || 2200) * 2}k`,
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-threads',
      '2',
      ...(plan.stripMetadata ? ['-map_metadata', '-1'] : []),
      ...(plan.hasAudio ? ['-c:a', 'aac', '-b:a', '96k'] : ['-an']),
      tmpOut
    ];

    await execFileAsync('ffmpeg', args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true });

    const outBuffer = await fs.readFile(tmpOut);
    const outProbe = await probeVideoFile(tmpOut).catch(() => null);

    // Keep original only if compressed result wasn't smaller AND container/codec is already H.264 MP4
    const useCompressed = outBuffer.length > 0 && (outBuffer.length < buffer.length || ext !== 'mp4');
    const chosenBuffer = useCompressed ? outBuffer : buffer;

    return {
      buffer: chosenBuffer,
      usedCompressed: useCompressed,
      originalBytes: buffer.length,
      optimizedBytes: chosenBuffer.length,
      processingMs: Date.now() - startMs,
      outputMeta: outProbe
    };
  });
