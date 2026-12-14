const crypto = require('crypto');
const mongoose = require('mongoose');
const OtpCode = require('../models/OtpCode');

const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const OTP_COOLDOWN_MS = 30 * 1000; // 30 seconds
const MAX_OTP_ATTEMPTS = 5;

// In-memory fallback store when MongoDB is not connected
const memoryOtpStore = new Map();

function getStoreKey(email, purpose) {
  return `${email}:${purpose}`;
}

function hashOtp(otp, salt) {
  return crypto
    .createHash('sha256')
    .update(`${salt}:${String(otp)}`)
    .digest('hex');
}

function verifyOtpHash(otp, salt, expectedHash) {
  const candidateHash = hashOtp(otp, salt);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isDbConnected() {
  return mongoose.connection.readyState === 1;
}

/**
 * Create or replace an OTP record for (email, purpose), enforcing a 30s cooldown.
 */
async function createOtpRecord(email, purpose) {
  const cleanEmail = email.trim().toLowerCase();
  const now = Date.now();

  if (isDbConnected()) {
    const existing = await OtpCode.findOne({ email: cleanEmail, purpose, used: false });
    if (existing && now - new Date(existing.lastSentAt).getTime() < OTP_COOLDOWN_MS) {
      const retryAfterSeconds = Math.ceil(
        (OTP_COOLDOWN_MS - (now - new Date(existing.lastSentAt).getTime())) / 1000
      );
      return { rateLimited: true, retryAfterSeconds };
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtp(otp, salt);
    const expiresAt = new Date(now + OTP_EXPIRY_MS);

    await OtpCode.deleteMany({ email: cleanEmail, purpose });
    await OtpCode.create({
      _id: crypto.randomUUID(),
      email: cleanEmail,
      purpose,
      otpHash,
      salt,
      attempts: 0,
      verified: false,
      used: false,
      lastSentAt: new Date(now),
      expiresAt
    });

    return { rateLimited: false, otp, expiresAt };
  }

  const key = getStoreKey(cleanEmail, purpose);
  const existing = memoryOtpStore.get(key);
  if (existing && !existing.used && now - existing.lastSentAt < OTP_COOLDOWN_MS) {
    const retryAfterSeconds = Math.ceil((OTP_COOLDOWN_MS - (now - existing.lastSentAt)) / 1000);
    return { rateLimited: true, retryAfterSeconds };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(otp, salt);
  const expiresAt = new Date(now + OTP_EXPIRY_MS);

  memoryOtpStore.set(key, {
    email: cleanEmail,
    purpose,
    otpHash,
    salt,
    attempts: 0,
    verified: false,
    used: false,
    lastSentAt: now,
    expiresAt: expiresAt.getTime()
  });

  return { rateLimited: false, otp, expiresAt };
}

/**
 * Verify an OTP code.
 * If consume=true, marks the OTP as used on success (for signup/login).
 * If consume=false, marks the OTP as verified without consuming it (for /api/auth/verify-otp).
 */
async function verifyOtpRecord(email, purpose, otp, { consume = false } = {}) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanOtp = String(otp || '').trim();
  const now = Date.now();

  if (!/^\d{6}$/.test(cleanOtp)) {
    return { valid: false, status: 400, error: 'Please enter a valid 6-digit verification code.' };
  }

  if (isDbConnected()) {
    const record = await OtpCode.findOne({ email: cleanEmail, purpose, used: false });
    if (!record) {
      return { valid: false, status: 400, error: 'No active verification code found. Please request a new one.' };
    }

    if (now > new Date(record.expiresAt).getTime()) {
      await OtpCode.deleteOne({ _id: record._id });
      return { valid: false, status: 400, error: 'Verification code has expired. Please request a new one.' };
    }

    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      return { valid: false, status: 429, error: 'Too many failed attempts. Please request a new verification code.' };
    }

    const matches = verifyOtpHash(cleanOtp, record.salt, record.otpHash);
    if (!matches) {
      record.attempts += 1;
      await record.save();
      const remaining = Math.max(0, MAX_OTP_ATTEMPTS - record.attempts);
      return {
        valid: false,
        status: remaining === 0 ? 429 : 400,
        error:
          remaining === 0
            ? 'Too many failed attempts. Please request a new verification code.'
            : `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
      };
    }

    record.verified = true;
    if (consume) {
      record.used = true;
    }
    await record.save();
    return { valid: true };
  }

  const key = getStoreKey(cleanEmail, purpose);
  const record = memoryOtpStore.get(key);
  if (!record || record.used) {
    return { valid: false, status: 400, error: 'No active verification code found. Please request a new one.' };
  }

  if (now > record.expiresAt) {
    memoryOtpStore.delete(key);
    return { valid: false, status: 400, error: 'Verification code has expired. Please request a new one.' };
  }

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    return { valid: false, status: 429, error: 'Too many failed attempts. Please request a new verification code.' };
  }

  const matches = verifyOtpHash(cleanOtp, record.salt, record.otpHash);
  if (!matches) {
    record.attempts += 1;
    const remaining = Math.max(0, MAX_OTP_ATTEMPTS - record.attempts);
    return {
      valid: false,
      status: remaining === 0 ? 429 : 400,
      error:
        remaining === 0
          ? 'Too many failed attempts. Please request a new verification code.'
          : `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
    };
  }

  record.verified = true;
  if (consume) {
    record.used = true;
  }
  return { valid: true };
}

module.exports = {
  OTP_EXPIRY_MS,
  OTP_COOLDOWN_MS,
  MAX_OTP_ATTEMPTS,
  createOtpRecord,
  verifyOtpRecord
};
