const User = require('../models/User');
const Submission = require('../models/Submission');
const Report = require('../models/Report');
const Community = require('../models/Community');
const Transaction = require('../models/Transaction');
const Post = require('../models/Post');
const { calculateCredits } = require('../utils/creditCalculator');
const TreeRedemption = require('../models/TreeRedemption');
const mongoose = require('mongoose');
const firebaseAdmin = require('../config/firebase');
const { sendStatusUpdateEmail, sendAdminMessageEmail } = require('../utils/mailService');
const { asyncHandler, escapeRegex, safeTimeZone } = require('../utils/helpers');

const NOT_ADMIN = { role: { $ne: 'admin' } };

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

// Map the submission lifecycle onto the ticket lifecycle shown in the admin UI
const SUBMISSION_TO_TICKET_STATUS = { pending: 'open', approved: 'in-progress', verified: 'resolved', rejected: 'closed' };
const TICKET_TO_SUBMISSION_STATUS = { open: 'pending', 'in-progress': 'approved', resolved: 'verified', closed: 'rejected' };

// @desc    Admin dashboard KPIs
// @route   GET /api/admin/stats
exports.getStats = asyncHandler(async (req, res) => {
  const weekAgo = daysAgo(7);

  const [
    users, pendingSubmissions, openReports, impactAgg, newUsers, activities,
    totalSubmissions, activeCommunities, creditsAgg, recentSubmissions, recentRedemptions,
  ] = await Promise.all([
    User.countDocuments(NOT_ADMIN),
    Submission.countDocuments({ status: 'pending' }),
    Report.countDocuments({ status: 'open' }),
    User.aggregate([{ $group: { _id: null, pollution: { $sum: '$impact.pollutionSaved' }, trees: { $sum: '$impact.treesPlanted' } } }]),
    User.countDocuments({ ...NOT_ADMIN, createdAt: { $gte: weekAgo } }),
    Submission.countDocuments({ createdAt: { $gte: weekAgo } }),
    Submission.countDocuments(),
    Community.countDocuments(),
    User.aggregate([{ $match: NOT_ADMIN }, { $group: { _id: null, total: { $sum: '$credits' } } }]),
    Submission.find().sort({ createdAt: -1 }).limit(5).populate('user', 'name email profilePicture').lean(),
    Transaction.find({ type: 'redeemed' }).sort({ createdAt: -1 }).limit(5).populate('user', 'name email').lean(),
  ]);

  const recentActivities = [
    ...recentSubmissions.map((s) => ({ ...s, activityType: 'submission' })),
    ...recentRedemptions.map((r) => ({ ...r, activityType: 'redemption' })),
  ]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 5);

  res.json({
    success: true,
    data: {
      kpi: {
        users,
        pendingSubmissions,
        openReports,
        totalPollutionSaved: impactAgg[0]?.pollution || 0,
        totalTreesPlanted: impactAgg[0]?.trees || 0,
      },
      sevenDay: { newUsers, activities },
      recent: { totalSubmissions, activeCommunities, totalCredits: creditsAgg[0]?.total || 0 },
      recentActivities,
    },
  });
});

// @desc    All submissions (filter by status / location)
// @route   GET /api/admin/submissions
exports.getSubmissions = asyncHandler(async (req, res) => {
  const { status, location } = req.query;
  const query = {};
  if (status && status !== 'All') query.status = status.toLowerCase();
  if (location && location !== 'All') query['location.name'] = location;

  const submissions = await Submission.find(query)
    .populate('user', 'name email profilePicture')
    .populate('verificationDetails.taggedUsers', 'name email')
    .populate('verificationDetails.taggedCommunities', 'name')
    .sort({ createdAt: -1 })
    .lean();

  // Pending for more than 24h → flag as priority (SLA breach)
  const now = Date.now();
  const data = submissions.map((s) => ({
    ...s,
    isPrioritySLA: s.status === 'pending' && (now - new Date(s.createdAt)) > 24 * 60 * 60 * 1000,
  }));

  res.json({ success: true, count: data.length, data });
});

// @desc    Distinct submission locations (for the filter dropdown)
// @route   GET /api/admin/submissions/locations
exports.getUniqueLocations = asyncHandler(async (req, res) => {
  const locations = await Submission.distinct('location.name');
  res.json({ success: true, data: locations.filter((l) => l && l.trim()) });
});

// @desc    Approve or reject a pending submission
// @route   PUT /api/admin/submissions/:id   body: { status, notes?, points? }
exports.updateSubmissionStatus = asyncHandler(async (req, res) => {
  const { status, notes } = req.body;

  if (!['approved', 'verified', 'rejected'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Status must be approved or rejected' });
  }

  const submission = await Submission.findById(req.params.id);
  if (!submission) {
    return res.status(404).json({ success: false, message: 'Submission not found' });
  }
  if (submission.status !== 'pending') {
    return res.status(400).json({ success: false, message: 'Submission already processed' });
  }

  const approving = status !== 'rejected';

  if (approving) {
    const weightKg = submission.weightKg || submission.weight || 0;
    const participants = [...new Set([submission.user, ...(submission.participantIds || [])].map(String))];

    // 1. Server-side credit calculation
    const calc = calculateCredits({
      weightKg,
      wasteType: submission.wasteType || 'general',
      submissionType: submission.submissionType || 'individual',
      areaCriticality: submission.areaCriticality || 'low',
      participantCount: participants.length,
    });

    // The admin may override the per-person amount
    const override = parseInt(req.body.points, 10);
    const perPerson = Number.isFinite(override) && override >= 0 ? override : calc.perPersonCredits;

    submission.totalCreditsAwarded = calc.totalCredits;
    submission.perPersonCreditsAwarded = perPerson;
    submission.creditsAwarded = perPerson;
    submission.creditBreakdown = calc.breakdown;
    submission.status = 'verified';
    submission.approvedAt = new Date();
    submission.approvalPhase = 2;

    // 2. Pay every participant and record a transaction for each
    const impactShare = weightKg / participants.length;
    await Promise.all(participants.map(async (userId) => {
      const update = { $inc: { credits: perPerson } };
      if (submission.type === 'garbage') {
        // Uploader gets full weight credit; tagged members share it
        update.$inc['impact.pollutionSaved'] = userId === String(submission.user) ? weightKg : impactShare;
      }
      const user = await User.findByIdAndUpdate(userId, update);
      if (!user) return;

      await Transaction.create({
        user: userId,
        type: 'earned',
        amount: perPerson,
        description: `Credits earned from ${submission.ticketId || 'cleanup'}`,
        metadata: { submissionId: submission._id, ticketId: submission.ticketId },
      });
    }));
  } else {
    submission.status = 'rejected';
  }

  // Store the admin's remark — it is shown in the user's email
  submission.verificationDetails = submission.verificationDetails || {};
  submission.verificationDetails.verifiedAt = new Date();
  submission.verificationDetails.verifiedBy = req.user.email || String(req.user._id);
  if (typeof notes === 'string' && notes.trim()) {
    submission.verificationDetails.notes = notes.trim();
  }
  submission.markModified('verificationDetails');
  await submission.save();

  const owner = await User.findById(submission.user);
  if (owner?.email) {
    sendStatusUpdateEmail(owner, submission).catch((err) => console.error('📧 Email error:', err.message));
  }

  res.json({
    success: true,
    message: `Submission ${approving ? 'approved' : 'rejected'} successfully`,
    data: submission,
  });
});

// @desc    Every ticket: cleanup submissions + helpdesk reports, merged
// @route   GET /api/admin/all-tickets  (also /api/admin/reports)
exports.getAllTickets = asyncHandler(async (req, res) => {
  const { status, type } = req.query;
  const wantCleanups = !type || type === 'all' || type === 'cleanup';
  const wantComplaints = !type || type === 'all' || type === 'complaint';
  const filterStatus = status && status !== 'All' ? status.toLowerCase() : null;

  const [submissions, reports] = await Promise.all([
    wantCleanups
      ? Submission.find(filterStatus && TICKET_TO_SUBMISSION_STATUS[filterStatus]
        ? { status: TICKET_TO_SUBMISSION_STATUS[filterStatus] } : {})
        .populate('user', 'name email profilePicture')
        .populate('participantIds', 'name email')
        .populate('verificationDetails.taggedUsers', 'name email')
        .populate('verificationDetails.taggedCommunities', 'name')
        .sort({ createdAt: -1 })
        .lean()
      : [],
    wantComplaints
      ? Report.find(filterStatus ? { status: filterStatus } : {})
        .populate('user', 'name email')
        .sort({ createdAt: -1 })
        .lean()
      : [],
  ]);

  const tickets = [
    ...submissions.map((s) => ({
      id: s._id,
      _id: s._id,
      ticketId: s.ticketId,
      rawType: 'Submission',
      category: 'cleanup',
      user: s.user?.name || 'Anonymous',
      userEmail: s.user?.email || '',
      userObj: s.user || null,
      issueType: s.type,
      type: s.type,
      wasteType: s.wasteType,
      submissionType: s.submissionType,
      status: SUBMISSION_TO_TICKET_STATUS[s.status] || 'closed',
      rawStatus: s.status,
      priority: s.priority || 'medium',
      date: s.createdAt,
      createdAt: s.createdAt,
      photos: s.photos || [],
      image: s.photos?.[0] || null,
      weight: s.weight,
      weightKg: s.weightKg,
      location: s.location,
      description: s.description,
      message: s.description,
      creditsAwarded: s.creditsAwarded || 0,
      totalCreditsAwarded: s.totalCreditsAwarded || 0,
      perPersonCreditsAwarded: s.perPersonCreditsAwarded || 0,
      participantCount: s.participantCount || (s.participantIds?.length || 0) + 1,
      participantIds: s.participantIds || [],
      verificationDetails: s.verificationDetails || null,
    })),
    ...reports.map((r) => ({
      id: r._id,
      _id: r._id,
      ticketId: r.ticketId,
      rawType: 'Report',
      category: 'complaint',
      user: r.user?.name || 'Anonymous',
      userEmail: r.user?.email || '',
      issueType: r.type,
      reportCategory: r.category,
      status: r.status,
      priority: r.priority,
      isEscalated: r.isEscalated,
      date: r.createdAt,
      createdAt: r.createdAt,
      image: r.image,
      message: r.message,
    })),
  ].sort((a, b) => new Date(b.date) - new Date(a.date));

  res.json({ success: true, count: tickets.length, data: tickets });
});

// @desc    Change a helpdesk report's status
// @route   PUT /api/admin/reports/:id
exports.updateReportStatus = asyncHandler(async (req, res) => {
  const allowed = ['open', 'in-progress', 'resolved', 'closed', 'escalated'];
  if (!allowed.includes(req.body.status)) {
    return res.status(400).json({ success: false, message: `Status must be one of: ${allowed.join(', ')}` });
  }

  const report = await Report.findById(req.params.id);
  if (!report) {
    return res.status(404).json({ success: false, message: 'Report not found' });
  }

  report.status = req.body.status;
  await report.save();
  res.json({ success: true, data: report });
});

// @desc    All citizens (admins excluded)
// @route   GET /api/admin/users
exports.getUsers = asyncHandler(async (req, res) => {
  const users = await User.find(NOT_ADMIN).sort({ createdAt: -1 });
  res.json({ success: true, count: users.length, data: users });
});

// @desc    One user with their submissions
// @route   GET /api/admin/users/:id
exports.getUserDetails = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  const submissions = await Submission.find({ user: user._id })
    .sort({ createdAt: -1 })
    .select('ticketId photos location status creditsAwarded weightKg createdAt');

  res.json({ success: true, data: { user, submissions } });
});

// @desc    Manually add or deduct credits
// @route   PUT /api/admin/users/:id/credits   body: { amount, action: 'add'|'deduct', reason }
exports.updateUserCredits = asyncHandler(async (req, res) => {
  const { reason, action } = req.body;
  const amount = parseInt(req.body.amount, 10);

  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ success: false, message: 'Invalid amount' });
  }
  if (!['add', 'deduct'].includes(action)) {
    return res.status(400).json({ success: false, message: 'Invalid action' });
  }

  const user = await User.findById(req.params.id);
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  // Refuse instead of silently stopping at 0, so the ledger always matches the amount asked for
  if (action === 'deduct' && amount > user.credits) {
    return res.status(400).json({ success: false, message: `This user only has ${user.credits} credits` });
  }

  user.credits += action === 'add' ? amount : -amount;
  await user.save();

  await Transaction.create({
    user: user._id,
    type: action === 'add' ? 'earned' : 'redeemed',
    amount,
    description: `Admin Adjustment: ${String(reason || '').trim() || 'Manual Update'}`,
  });

  res.json({ success: true, data: user });
});

// @desc    Email a message from the admin to one user
// @route   POST /api/admin/users/:id/notify   body: { message }
exports.notifyUser = asyncHandler(async (req, res) => {
  const message = String(req.body.message || '').trim();
  if (message.length < 5) {
    return res.status(400).json({ success: false, message: 'Please write a message (at least 5 characters)' });
  }
  const user = await User.findById(req.params.id);
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  const result = await sendAdminMessageEmail(user, message);
  if (!result.success) {
    const reason = result.error === 'Mail not configured'
      ? 'Email is not set up on the server (MAIL_USER / MAIL_PASS)'
      : result.error;
    return res.status(503).json({ success: false, message: `Could not send the email: ${reason}` });
  }
  res.json({ success: true, message: `Email sent to ${user.email}` });
});

// @desc    Delete a user and everything they own
// @route   DELETE /api/admin/users/:id
exports.deleteUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  if (user.role === 'admin') {
    return res.status(403).json({ success: false, message: 'Cannot delete admin users' });
  }

  const id = user._id;
  const [subs, txs] = await Promise.all([
    Submission.deleteMany({ user: id }),
    Transaction.deleteMany({ user: id }),
    Report.deleteMany({ user: id }),
    Post.deleteMany({ user: id }),
    // Their likes and comments on other people's posts
    Post.updateMany({}, { $pull: { likes: id, comments: { user: id } } }),
    TreeRedemption.deleteMany({ user: id }),
    Community.updateMany({ members: id }, { $pull: { members: id } }),
  ]);
  await user.deleteOne();

  res.json({
    success: true,
    message: 'User and all related data deleted successfully',
    data: { submissionsDeleted: subs.deletedCount, transactionsDeleted: txs.deletedCount },
  });
});

// @desc    All communities
// @route   GET /api/admin/communities
exports.getCommunities = asyncHandler(async (req, res) => {
  const communities = await Community.find()
    .populate('creator', 'name email')
    .populate('members', 'impact');

  // Totals come from the members' own impact (the stored stats field is never updated)
  const data = communities
    .map((c) => ({
      ...c.toObject(),
      members: c.members.map((m) => m._id),
      totalPollutionSaved: c.members.reduce((sum, m) => sum + (m.impact?.pollutionSaved || 0), 0),
      totalTreesPlanted: c.members.reduce((sum, m) => sum + (m.impact?.treesPlanted || 0), 0),
    }))
    .sort((a, b) => b.totalPollutionSaved - a.totalPollutionSaved);
  res.json({ success: true, count: data.length, data });
});

// @desc    Mark / unmark a community as a verified NGO
// @route   PATCH /api/admin/communities/:id/ngo   body: { isNGO: true|false }
exports.setCommunityNGO = asyncHandler(async (req, res) => {
  if (typeof req.body.isNGO !== 'boolean') {
    return res.status(400).json({ success: false, message: 'isNGO must be true or false' });
  }
  const community = await Community.findByIdAndUpdate(req.params.id, { isNGO: req.body.isNGO }, { new: true });
  if (!community) {
    return res.status(404).json({ success: false, message: 'Community not found' });
  }
  res.json({ success: true, data: community });
});

// @desc    One community with its members
// @route   GET /api/admin/communities/:id
exports.getCommunityDetails = asyncHandler(async (req, res) => {
  const community = await Community.findById(req.params.id)
    .populate('creator', 'name email')
    .populate('members', 'name email profilePicture impact');

  if (!community) {
    return res.status(404).json({ success: false, message: 'Community not found' });
  }
  res.json({ success: true, data: community });
});

// @desc    All transactions, newest first (paged)
// @route   GET /api/admin/transactions?type=&q=&page=&limit=
exports.getTransactions = asyncHandler(async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);

  const filter = {};
  if (['earned', 'redeemed'].includes(req.query.type)) filter.type = req.query.type;

  // Search the description, or the citizen's name / email
  const q = String(req.query.q || '').trim();
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const users = await User.find({ $or: [{ name: rx }, { email: rx }] }).select('_id');
    filter.$or = [{ description: rx }, { user: { $in: users.map((u) => u._id) } }];
  }

  const [items, total, byType] = await Promise.all([
    Transaction.find(filter)
      .populate('user', 'name email profilePicture')
      .populate('metadata.treeId', 'name cost')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Transaction.countDocuments(filter),
    // Platform-wide totals (not affected by the filter)
    Transaction.aggregate([{ $group: { _id: '$type', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
  ]);

  const totals = { earned: 0, redeemed: 0, earnedCount: 0, redeemedCount: 0 };
  byType.forEach((t) => {
    if (t._id in totals) {
      totals[t._id] = t.amount;
      totals[`${t._id}Count`] = t.count;
    }
  });

  res.json({
    success: true,
    data: { items, totals, pagination: { page, limit, total, pages: Math.ceil(total / limit) } },
  });
});

// @desc    Six-month trends
// @route   GET /api/admin/analytics?tz=Asia/Kolkata
exports.getAnalytics = asyncHandler(async (req, res) => {
  const timezone = safeTimeZone(req.query.tz);
  const since = new Date();
  since.setMonth(since.getMonth() - 5, 1); // this month + the 5 before it
  since.setHours(0, 0, 0, 0);
  const byMonth = (extraMatch = {}) => [
    { $match: { ...extraMatch, createdAt: { $gte: since } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone } }, count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ];

  const [reportsByCategory, submissionTrends, userGrowth] = await Promise.all([
    Report.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
    Submission.aggregate(byMonth()),
    User.aggregate(byMonth(NOT_ADMIN)),
  ]);

  res.json({ success: true, data: { reportsByCategory, submissionTrends, userGrowth } });
});

// @desc    Change the per-person credits of an already-verified submission
// @route   PATCH /api/admin/submissions/:id/credits   body: { creditsAwarded }
// Every participant who was paid gets the same correction.
exports.updateSubmissionCredits = asyncHandler(async (req, res) => {
  const newCredits = parseInt(req.body.creditsAwarded, 10);
  if (!Number.isFinite(newCredits) || newCredits < 0) {
    return res.status(400).json({ success: false, message: 'creditsAwarded must be a positive number' });
  }

  const submission = await Submission.findById(req.params.id);
  if (!submission) {
    return res.status(404).json({ success: false, message: 'Submission not found' });
  }
  if (submission.status !== 'verified') {
    return res.status(400).json({ success: false, message: 'Only verified submissions can have their credits changed' });
  }

  const oldCredits = submission.perPersonCreditsAwarded || submission.creditsAwarded || 0;

  // One "earned" transaction exists per paid participant
  const payments = await Transaction.find({ 'metadata.submissionId': submission._id, type: 'earned' });
  await Promise.all(payments.map(async (tx) => {
    const difference = newCredits - tx.amount;
    if (difference === 0) return;
    const user = await User.findById(tx.user);
    if (user) {
      user.credits = Math.max(0, user.credits + difference); // never below 0 if already spent
      await user.save();
    }
    tx.amount = newCredits;
    await tx.save();
  }));

  submission.creditsAwarded = newCredits;
  submission.perPersonCreditsAwarded = newCredits;
  await submission.save();

  res.json({
    success: true,
    message: 'Credits updated successfully',
    data: { oldCredits, newCredits, difference: newCredits - oldCredits, participants: payments.length },
  });
});

// @desc    Delete a submission and take back any credits it paid
// @route   DELETE /api/admin/submissions/:id
exports.deleteSubmission = asyncHandler(async (req, res) => {
  const submission = await Submission.findById(req.params.id);
  if (!submission) {
    return res.status(404).json({ success: false, message: 'Submission not found' });
  }

  // Reverse what each participant got from this submission: credits and (for garbage) impact.
  // Credits already spent cannot be taken back, so a balance never goes below 0.
  const earned = await Transaction.find({ 'metadata.submissionId': submission._id, type: 'earned' });
  const weightKg = submission.weightKg || submission.weight || 0;
  let creditsReversed = 0;
  for (const tx of earned) {
    const user = await User.findById(tx.user);
    if (!user) continue;
    const taken = Math.min(user.credits, tx.amount);
    user.credits -= taken;
    creditsReversed += taken;
    if (submission.type === 'garbage' && weightKg) {
      const kg = String(user._id) === String(submission.user) ? weightKg : weightKg / earned.length;
      user.impact.pollutionSaved = Math.max(0, (user.impact.pollutionSaved || 0) - kg);
    }
    await user.save();
  }

  await Transaction.deleteMany({ 'metadata.submissionId': submission._id });
  await Post.deleteMany({ submission: submission._id });
  await submission.deleteOne();

  res.json({
    success: true,
    message: 'Submission deleted successfully',
    data: { creditsReversed },
  });
});

// @desc    Data for the admin analytics charts (last 30 days)
// @route   GET /api/admin/dashboard-analytics?tz=Asia/Kolkata
exports.getDashboardAnalytics = asyncHandler(async (req, res) => {
  const since = daysAgo(30);
  // Group by the admin's own calendar day (sent as ?tz=), not by UTC
  const byDay = { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: safeTimeZone(req.query.tz) } };

  const [
    submissions, userGrowth, categories, status, totalUsers, activeUsers,
    totalSubmissions, creditStats, topContributors,
  ] = await Promise.all([
    Submission.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: byDay, count: { $sum: 1 }, credits: { $sum: '$creditsAwarded' } } },
      { $sort: { _id: 1 } },
    ]),
    User.aggregate([
      { $match: { ...NOT_ADMIN, createdAt: { $gte: since } } },
      { $group: { _id: byDay, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Submission.aggregate([{ $group: { _id: '$wasteType', count: { $sum: 1 }, totalCredits: { $sum: '$creditsAwarded' } } }]),
    Submission.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.countDocuments(NOT_ADMIN),
    Submission.distinct('user', { createdAt: { $gte: since } }),
    Submission.countDocuments(),
    User.aggregate([
      { $match: NOT_ADMIN },
      { $group: { _id: null, totalCredits: { $sum: '$credits' }, avgCredits: { $avg: '$credits' }, maxCredits: { $max: '$credits' } } },
    ]),
    Submission.aggregate([
      { $group: { _id: '$user', submissionCount: { $sum: 1 }, totalCredits: { $sum: '$creditsAwarded' } } },
      { $sort: { submissionCount: -1 } },
      { $limit: 5 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'userInfo' } },
      { $unwind: '$userInfo' },
      { $project: { name: '$userInfo.name', email: '$userInfo.email', submissionCount: 1, totalCredits: 1 } },
    ]),
  ]);

  res.json({
    success: true,
    data: {
      timeline: { submissions, userGrowth },
      breakdown: { categories, status },
      engagement: {
        totalUsers,
        activeUsers: activeUsers.length,
        engagementRate: totalUsers ? ((activeUsers.length / totalUsers) * 100).toFixed(2) : 0,
        avgSubmissionsPerUser: totalUsers ? (totalSubmissions / totalUsers).toFixed(2) : 0,
      },
      credits: creditStats[0] || { totalCredits: 0, avgCredits: 0, maxCredits: 0 },
      topContributors,
    },
  });
});

// @desc    Which outside services are set up (no secrets are returned)
// @route   GET /api/admin/system
exports.getSystemStatus = asyncHandler(async (req, res) => {
  const env = process.env;
  const aiUrl = env.AI_SERVICE_URL || 'http://localhost:8000';

  // The Python AI service is a separate program: ask its /health route (2 second limit)
  let aiOnline = false;
  try {
    const r = await fetch(`${aiUrl}/health`, { signal: AbortSignal.timeout(2000) });
    aiOnline = r.ok;
  } catch { /* not running */ }

  res.json({
    success: true,
    data: {
      services: [
        { key: 'database', name: 'MongoDB', ok: mongoose.connection.readyState === 1, use: 'Stores users, cleanups, tickets and transactions' },
        { key: 'firebase', name: 'Firebase Auth', ok: Boolean(firebaseAdmin.isConfigured), use: 'Citizen sign-in (email, Google, phone)' },
        { key: 'ai', name: 'YOLOv8 AI service', ok: aiOnline, use: `Detects waste in photos (${aiUrl})` },
        { key: 'gemini', name: 'Google Gemini', ok: Boolean(env.GEMINI_API_KEY), use: 'Photo verification and the chatbot' },
        { key: 'sightengine', name: 'Sightengine', ok: Boolean(env.SIGHTENGINE_USER && env.SIGHTENGINE_SECRET), use: 'Flags AI-generated or edited photos' },
        { key: 'cloudinary', name: 'Cloudinary', ok: Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET), use: 'Image hosting (otherwise saved in server/uploads)' },
        { key: 'mail', name: 'Email (Gmail SMTP)', ok: Boolean(env.MAIL_USER && env.MAIL_PASS), use: 'Ticket, status and admin emails' },
        { key: 'weather', name: 'OpenWeather', ok: Boolean(env.OPENWEATHER_API_KEY), use: 'Air quality on the dashboard' },
      ],
      server: {
        node: process.version,
        environment: env.NODE_ENV || 'development',
        uptimeSeconds: Math.round(process.uptime()),
      },
    },
  });
});
