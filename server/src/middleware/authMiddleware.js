const jwt = require('jsonwebtoken');
const firebaseAdmin = require('../config/firebase');
const User = require('../models/User');

/** Read "Bearer <token>" from the Authorization header. */
const getBearerToken = (req) => {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
};

/**
 * Turn a token into a User document.
 *   1. Our own JWT (issued by /api/auth/* after login)  → look up by id
 *   2. A Firebase ID token (older sessions)            → look up by uid / email
 * Returns null if the token is not valid.
 */
const resolveUserFromToken = async (token) => {
  // Strategy 1: app JWT
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    return await User.findById(decoded.id);
  } catch {
    // not our JWT — try Firebase next
  }

  // Strategy 2: Firebase ID token
  if (!firebaseAdmin.isConfigured) return null;
  try {
    const decoded = await firebaseAdmin.auth().verifyIdToken(token);
    let user = await User.findOne({ firebaseUid: decoded.uid });

    if (!user && decoded.email) {
      user = await User.findOne({ email: decoded.email });
      if (user) {
        user.firebaseUid = decoded.uid;
        await user.save();
      }
    }
    return user;
  } catch {
    return null;
  }
};

/** Require a logged-in user. Sets req.user. */
exports.protect = async (req, res, next) => {
  const token = getBearerToken(req);
  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized — please log in' });
  }

  try {
    const user = await resolveUserFromToken(token);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Session expired — please log in again' });
    }
    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};

/** Like protect, but lets guests through with req.user = null. */
exports.optionalProtect = async (req, res, next) => {
  const token = getBearerToken(req);
  req.user = null;
  if (!token) return next();

  try {
    req.user = await resolveUserFromToken(token);
  } catch {
    req.user = null;
  }
  return next();
};

/** Require role === 'admin'. Use after protect. */
exports.admin = (req, res, next) => {
  if (req.user && req.user.role === 'admin') return next();
  return res.status(403).json({ success: false, message: 'Not authorized as admin' });
};
