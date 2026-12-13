/**
 * 6-digit email codes for sign-up verification ('verify') and password reset ('reset').
 * Kept in memory only (never on the user record, so no user list can leak them):
 * 15 minutes, 5 tries, a new code at most once a minute. A server restart simply means "send a new code".
 */
const crypto = require('crypto');
const config = require('../config/env');

const TTL_MS = 15 * 60 * 1000;
const RESEND_GAP_MS = 60 * 1000;
const MAX_TRIES = 5;
const codes = new Map(); // `${purpose}:${userId}` -> { hash, expires, tries, sent_at }

const hashOf = (userId, purpose, code) => crypto.createHmac('sha256', String(config.jwtSecret)).update(`${purpose}:${userId}:${code}`).digest('hex');
const keyOf = (userId, purpose) => `${purpose}:${userId}`;

/** Seconds until another code may be sent (0 = now). */
const waitSeconds = (userId, purpose, now = Date.now()) => {
  const c = codes.get(keyOf(userId, purpose));
  return c ? Math.max(0, Math.ceil((c.sent_at + RESEND_GAP_MS - now) / 1000)) : 0;
};

const issue = (userId, purpose, now = Date.now()) => {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  codes.set(keyOf(userId, purpose), { hash: hashOf(userId, purpose, code), expires: now + TTL_MS, tries: 0, sent_at: now });
  return code;
};

/** 'ok' (and the code is used up), 'missing', 'expired', 'locked' or 'wrong'. */
const check = (userId, purpose, code, now = Date.now()) => {
  const k = keyOf(userId, purpose);
  const c = codes.get(k);
  if (!c) return 'missing';
  if (now > c.expires) { codes.delete(k); return 'expired'; }
  if (c.tries >= MAX_TRIES) return 'locked';
  const given = hashOf(userId, purpose, String(code || '').replace(/\D/g, ''));
  if (given.length === c.hash.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(c.hash))) { codes.delete(k); return 'ok'; }
  c.tries += 1;
  return c.tries >= MAX_TRIES ? 'locked' : 'wrong';
};

/** Drop a code (e.g. its email could not be sent, so a new one may be asked for at once). */
const forget = (userId, purpose) => codes.delete(keyOf(userId, purpose));

const MESSAGES = {
  missing: 'No code was sent, or it was already used. Ask for a new code.',
  expired: 'This code has expired. Ask for a new code.',
  locked: 'Too many wrong codes. Ask for a new code.',
  wrong: 'The code is not right. Check the latest email and try again.',
};

module.exports = { issue, check, forget, waitSeconds, MESSAGES, TTL_MS };
