const TreeRedemption = require('../models/TreeRedemption');
const User = require('../models/User');
const { asyncHandler } = require('../utils/helpers');

const STATUSES = ['pending', 'sent_to_ngo', 'planting_in_process', 'completed'];

// @desc    Tree-planting requests (filter by status / user / date)
// @route   GET /api/admin/tree-redemptions?status=&userId=&startDate=&endDate=&page=&limit=
// @access  Admin
exports.getTreeRedemptions = asyncHandler(async (req, res) => {
  const { status, startDate, endDate, userId } = req.query;
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);

  const query = {};
  if (status) query.status = status;
  if (userId) query.user = userId;
  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) query.createdAt.$gte = new Date(startDate);
    if (endDate) query.createdAt.$lte = new Date(endDate);
  }

  const [redemptions, total] = await Promise.all([
    TreeRedemption.find(query)
      .populate('user', 'name email profilePicture')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    TreeRedemption.countDocuments(query),
  ]);

  res.json({ success: true, count: redemptions.length, total, page, pages: Math.ceil(total / limit), data: redemptions });
});

// @desc    Move a request to its next stage
// @route   PATCH /api/admin/tree-redemptions/:id/status   body: { status, notes? }
// @access  Admin
exports.updateRedemptionStatus = asyncHandler(async (req, res) => {
  const { status, notes } = req.body;
  if (!STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: `Invalid status. Must be one of: ${STATUSES.join(', ')}` });
  }

  const redemption = await TreeRedemption.findById(req.params.id);
  if (!redemption) {
    return res.status(404).json({ success: false, message: 'Tree redemption not found' });
  }

  const previous = redemption.status;
  // Requests only move forward (pending → sent → planting → completed),
  // so a completed request can never add its trees to the profile twice.
  if (STATUSES.indexOf(status) <= STATUSES.indexOf(previous)) {
    return res.status(400).json({ success: false, message: `This request is already ${previous.replace(/_/g, ' ')}` });
  }
  redemption.status = status;
  redemption.statusHistory.push({ status, updatedBy: req.user._id, notes: notes || '' });
  if (notes) redemption.adminNotes = notes;

  // Count the trees on the user's profile only once, when first completed
  if (status === 'completed' && previous !== 'completed') {
    await User.findByIdAndUpdate(redemption.user, { $inc: { 'impact.treesPlanted': redemption.treesRequested } });
    redemption.completedAt = new Date();
  }

  await redemption.save();
  await redemption.populate('user', 'name email profilePicture');

  res.json({ success: true, message: `Status updated to ${status}`, data: redemption });
});

// @desc    Totals for the tree-requests page
// @route   GET /api/admin/tree-redemptions/stats
// @access  Admin
exports.getRedemptionStats = asyncHandler(async (req, res) => {
  const [byStatus, totalRedemptions, pendingCount, completedCount, planted] = await Promise.all([
    TreeRedemption.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 }, totalTrees: { $sum: '$treesRequested' }, totalCredits: { $sum: '$creditsSpent' } } },
    ]),
    TreeRedemption.countDocuments(),
    TreeRedemption.countDocuments({ status: 'pending' }),
    TreeRedemption.countDocuments({ status: 'completed' }),
    TreeRedemption.aggregate([
      { $match: { status: 'completed' } },
      { $group: { _id: null, total: { $sum: '$treesRequested' } } },
    ]),
  ]);

  res.json({
    success: true,
    data: { totalRedemptions, pendingCount, completedCount, totalTreesPlanted: planted[0]?.total || 0, byStatus },
  });
});
