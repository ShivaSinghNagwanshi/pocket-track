const mongoose = require('mongoose');
const crypto = require('crypto');

const otpCodeSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      default: () => crypto.randomUUID()
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true
    },
    purpose: {
      type: String,
      required: true,
      enum: ['signup', 'login']
    },
    otpHash: {
      type: String,
      required: true
    },
    salt: {
      type: String,
      required: true
    },
    attempts: {
      type: Number,
      default: 0
    },
    verified: {
      type: Boolean,
      default: false
    },
    used: {
      type: Boolean,
      default: false
    },
    lastSentAt: {
      type: Date,
      required: true,
      default: Date.now
    },
    expiresAt: {
      type: Date,
      required: true
    }
  },
  {
    timestamps: true,
    _id: false
  }
);

otpCodeSchema.index({ email: 1, purpose: 1 });
otpCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('OtpCode', otpCodeSchema);
