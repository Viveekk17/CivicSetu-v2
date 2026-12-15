const jwt = require('jsonwebtoken');
const User = require('../models/User');
const OTP = require('../models/OTP');
const firebaseAdmin = require('../config/firebase');
const { sendOTPEmail } = require('../utils/mailService');
const { asyncHandler, publicUser } = require('../utils/helpers');

/** Sign our own app JWT for a user id. */
const generateToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE || '7d' });

/** Standard "logged in" response: { user, token }. */
const sendAuthResponse = (res, user, status = 200, extra = {}) =>
  res.status(status).json({
    success: true,
    ...extra,
    data: { user: publicUser(user), token: generateToken(user._id) },
  });

/** Verify a Firebase ID token sent by the browser. */
const verifyFirebaseToken = async (token) => {
  if (!firebaseAdmin.isConfigured) {
    const err = new Error('Firebase is not configured on the server');
    err.statusCode = 503;
    throw err;
  }
  try {
    return await firebaseAdmin.auth().verifyIdToken(token);
  } catch {
    const err = new Error('Invalid or expired login token');
    err.statusCode = 401;
    throw err;
  }
};

// @desc    Send a 6-digit OTP to an email (used during sign-up)
// @route   POST /api/auth/send-otp
// @access  Public
exports.sendOTP = asyncHandler(async (req, res) => {
  const email = (req.body.email || '').trim().toLowerCase();
  if (!email) {
    return res.status(400).json({ success: false, message: 'Please provide an email' });
  }

  if (await User.findOne({ email })) {
    return res.status(400).json({ success: false, message: 'User already exists with this email' });
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  await OTP.findOneAndUpdate(
    { email },
    { email, otp, createdAt: Date.now() },
    { upsert: true, new: true }
  );

  const emailRes = await sendOTPEmail(email, otp);
  if (!emailRes.success) {
    return res.status(500).json({ success: false, message: 'Failed to send verification email' });
  }

  res.json({ success: true, message: 'OTP sent successfully' });
});

// @desc    Check an email OTP
// @route   POST /api/auth/verify-otp
// @access  Public
exports.verifyOTP = asyncHandler(async (req, res) => {
  const email = (req.body.email || '').trim().toLowerCase();
  const otp = String(req.body.otp || '').trim();

  if (!email || !otp) {
    return res.status(400).json({ success: false, message: 'Please provide email and OTP' });
  }

  const record = await OTP.findOne({ email, otp });
  if (!record) {
    return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
  }

  // One-time use
  await record.deleteOne();
  res.json({ success: true, message: 'Email verified successfully' });
});

// @desc    Register with email + password (no Firebase)
// @route   POST /api/auth/register
// @access  Public
exports.register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ success: false, message: 'Name, email and password are required' });
  }
  if (await User.findOne({ email: email.toLowerCase() })) {
    return res.status(400).json({ success: false, message: 'User already exists with this email' });
  }

  const user = await User.create({ name, email, password });
  sendAuthResponse(res, user, 201, { message: 'User registered successfully' });
});

// @desc    Login with email + password (used by the admin portal)
// @route   POST /api/auth/login
// @access  Public
exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ success: false, message: 'Email and password are required' });
  }

  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  // Users created through Firebase have no local password
  if (!user || !user.password || !(await user.comparePassword(password))) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  sendAuthResponse(res, user, 200, { message: 'Login successful' });
});

// @desc    Exchange a Firebase ID token for an app session
// @route   POST /api/auth/firebase
// @access  Public
exports.firebaseLogin = asyncHandler(async (req, res) => {
  const { token } = req.body;
  if (!token) {
    return res.status(400).json({ success: false, message: 'Please provide a firebase token' });
  }

  const decoded = await verifyFirebaseToken(token);
  const { uid, email, picture, phone_number: phoneNumber } = decoded;

  let user = await User.findOne({ firebaseUid: uid });

  if (!user) {
    // Link an existing account that has the same email or phone
    if (email) user = await User.findOne({ email });
    if (!user && phoneNumber) user = await User.findOne({ phoneNumber });

    if (!user) {
      // Brand-new person: the browser must ask for a display name next
      return res.json({
        success: true,
        isNewUser: true,
        token,
        firebaseUid: uid,
        email,
        phone_number: phoneNumber,
      });
    }

    user.firebaseUid = uid;
    if (!user.email && email) user.email = email;
    if (!user.phoneNumber && phoneNumber) user.phoneNumber = phoneNumber;
  }

  // Keep the Google profile picture fresh
  if (picture && user.profilePicture !== picture) user.profilePicture = picture;
  if (user.isModified()) await user.save();

  sendAuthResponse(res, user, 200, { isNewUser: false });
});

// @desc    Finish sign-up for a new Firebase user (choose a display name)
// @route   POST /api/auth/phone-register
// @access  Public
exports.completePhoneRegistration = asyncHandler(async (req, res) => {
  const { token } = req.body;
  const name = (req.body.name || '').trim();

  if (!token || !name) {
    return res.status(400).json({ success: false, message: 'Please provide token and username' });
  }

  const { uid, email, picture, phone_number: phoneNumber } = await verifyFirebaseToken(token);

  if (await User.findOne({ firebaseUid: uid })) {
    return res.status(400).json({ success: false, message: 'User already registered' });
  }

  const userData = { name, firebaseUid: uid, profilePicture: picture || '', role: 'user', credits: 0 };
  if (email) userData.email = email;
  if (phoneNumber) userData.phoneNumber = phoneNumber;

  const user = await User.create(userData);
  sendAuthResponse(res, user, 201);
});

// @desc    Get the logged-in user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = asyncHandler(async (req, res) => {
  res.json({ success: true, data: req.user });
});

// @desc    Change the password of an account that logs in with email + password
//          (the admin). Firebase users change theirs through Firebase instead.
// @route   PUT /api/auth/password   body: { currentPassword, newPassword }
// @access  Private
exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ success: false, message: 'Current and new password are required' });
  }
  if (String(newPassword).length < 8) {
    return res.status(400).json({ success: false, message: 'New password must be at least 8 characters' });
  }

  const user = await User.findById(req.user._id).select('+password');
  if (!user.password) {
    return res.status(400).json({ success: false, message: 'This account signs in with Firebase, so it has no password here' });
  }
  if (!(await user.comparePassword(currentPassword))) {
    // 400, not 401: the client treats 401 as "session expired" and would log the admin out
    return res.status(400).json({ success: false, message: 'Current password is incorrect' });
  }

  user.password = newPassword; // hashed by the User model's pre-save hook
  await user.save();
  res.json({ success: true, message: 'Password changed' });
});
