const User = require('../models/User');
const Submission = require('../models/Submission');
const Transaction = require('../models/Transaction');
const { uploadToCloudinary } = require('../utils/cloudinary');
const { asyncHandler, escapeRegex } = require('../utils/helpers');

// @desc    Get my profile
// @route   GET /api/users/profile
// @access  Private
exports.getProfile = asyncHandler(async (req, res) => {
  res.json({ success: true, data: req.user });
});

// @desc    Search other users by name (for tagging cleanup members)
// @route   GET /api/users/search?q=   (also accepts ?query=)
// @access  Private
exports.searchUsers = asyncHandler(async (req, res) => {
  const query = (req.query.q || req.query.query || '').trim();
  if (!query) return res.json({ success: true, data: [] });

  const users = await User.find({
    _id: { $ne: req.user._id },
    role: { $ne: 'admin' },
    name: { $regex: escapeRegex(query), $options: 'i' },
  })
    .select('name email profilePicture')
    .limit(10);

  res.json({ success: true, data: users });
});

// @desc    Update my profile
// @route   PUT /api/users/profile
// @access  Private
exports.updateProfile = asyncHandler(async (req, res) => {
  const { name, email, phoneNumber, profilePicture } = req.body;
  const user = req.user;

  if (typeof name === 'string' && name.trim()) user.name = name.trim();
  if (typeof email === 'string' && email.trim()) user.email = email.trim().toLowerCase();
  if (phoneNumber !== undefined) {
    if (phoneNumber && !/^\+?[0-9 ]{7,15}$/.test(String(phoneNumber).trim())) {
      return res.status(400).json({ success: false, message: 'Please enter a valid phone number' });
    }
    user.phoneNumber = phoneNumber ? String(phoneNumber).trim() : undefined;
  }
  if (typeof profilePicture === 'string' && profilePicture) user.profilePicture = profilePicture;

  await user.save();
  res.json({ success: true, message: 'Profile updated successfully', data: user });
});

// @desc    My submission count + last 5 transactions
// @route   GET /api/users/stats
// @access  Private
exports.getUserStats = asyncHandler(async (req, res) => {
  const [totalSubmissions, recentTransactions] = await Promise.all([
    Submission.countDocuments({ user: req.user._id }),
    Transaction.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(5),
  ]);

  res.json({ success: true, data: { totalSubmissions, recentTransactions } });
});

// @desc    Upload a new profile picture
// @route   POST /api/users/avatar
// @access  Private
exports.uploadAvatar = asyncHandler(async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'Please upload a file' });
  }

  let imageUrl;
  try {
    imageUrl = await uploadToCloudinary(req.file.path, 'users/avatars');
  } catch {
    // Cloudinary not configured → keep the local copy
    imageUrl = `/uploads/${req.file.filename}`;
  }

  req.user.profilePicture = imageUrl;
  await req.user.save();

  res.json({ success: true, message: 'Profile picture updated successfully', data: req.user });
});
