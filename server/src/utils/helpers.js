/**
 * Small shared helpers used by the controllers.
 */

/**
 * Wrap an async controller so any thrown error goes to the error middleware
 * instead of crashing the request.
 */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * Escape user text before putting it in a MongoDB $regex.
 * Without this, input like "(" would throw and ".*" would match everything.
 */
const escapeRegex = (text = '') => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parse a JSON string from a multipart form field without throwing. */
const safeJsonParse = (value, fallback) => {
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

/** Create a human-readable ticket id, e.g. TKT-482913 (or CLN-482913). */
const makeTicketId = (prefix = 'TKT') => `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`;

/** The user fields we send to the browser after login. */
const publicUser = (user) => ({
  id: user._id,
  _id: user._id,
  name: user.name,
  email: user.email,
  phoneNumber: user.phoneNumber,
  credits: user.credits,
  role: user.role,
  profilePicture: user.profilePicture,
  impact: user.impact || { pollutionSaved: 0, treesPlanted: 0 },
  createdAt: user.createdAt,
});

/** A valid IANA time zone name from the browser (e.g. "Asia/Kolkata"), else UTC. */
const safeTimeZone = (tz) => {
  try {
    if (typeof tz === 'string' && tz) {
      new Intl.DateTimeFormat('en', { timeZone: tz });
      return tz;
    }
  } catch { /* invalid name */ }
  return 'UTC';
};

module.exports = { asyncHandler, escapeRegex, safeJsonParse, makeTicketId, publicUser, safeTimeZone };
