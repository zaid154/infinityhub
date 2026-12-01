import mongoose from 'mongoose';

const mediaUploadLogSchema = new mongoose.Schema({
  uploaded_by: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  admin_email: {
    type: String,
    lowercase: true,
    trim: true,
    default: ''
  },
  media_kind: {
    type: String,
    enum: ['image', 'video'],
    required: true,
    index: true
  },
  public_id: {
    type: String,
    default: '',
    index: true
  },
  url: {
    type: String,
    default: ''
  },
  status: {
    type: String,
    enum: ['success', 'failed', 'rejected'],
    default: 'success',
    index: true
  },
  strategy: {
    type: String,
    enum: ['cloudinary_incoming', 'cloudinary_eager', 'ffmpeg_local', 'client_webp'],
    default: 'cloudinary_incoming'
  },
  source_tier: {
    type: String,
    default: 'unknown'
  },
  orientation: {
    type: String,
    enum: ['landscape', 'portrait', 'square', 'unknown'],
    default: 'unknown'
  },
  original_bytes: {
    type: Number,
    default: 0
  },
  optimized_bytes: {
    type: Number,
    default: 0
  },
  saved_bytes: {
    type: Number,
    default: 0
  },
  saved_pct: {
    type: Number,
    default: 0
  },
  duration_sec: {
    type: Number,
    default: 0
  },
  source_width: {
    type: Number,
    default: 0
  },
  source_height: {
    type: Number,
    default: 0
  },
  output_width: {
    type: Number,
    default: 0
  },
  output_height: {
    type: Number,
    default: 0
  },
  codec: {
    type: String,
    default: ''
  },
  format: {
    type: String,
    default: ''
  },
  has_audio: {
    type: Boolean,
    default: false
  },
  processing_ms: {
    type: Number,
    default: 0
  },
  error_message: {
    type: String,
    default: ''
  },
  createdAt: {
    type: Date,
    default: Date.now,
    expires: 7776000 // Retain telemetry for 90 days cleanly
  }
});

mediaUploadLogSchema.index({ createdAt: -1 });
mediaUploadLogSchema.index({ media_kind: 1, status: 1, createdAt: -1 });

const MediaUploadLog = mongoose.model('MediaUploadLog', mediaUploadLogSchema);
export default MediaUploadLog;
