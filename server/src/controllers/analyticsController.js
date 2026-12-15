const axios = require('axios');
const User = require('../models/User');
const Submission = require('../models/Submission');
const Transaction = require('../models/Transaction');
const { asyncHandler, escapeRegex } = require('../utils/helpers');

// Rough conversion factors used across the app
const CO2_PER_KG_WASTE = 0.5; // kg CO₂ saved per kg of waste removed
const CO2_PER_TREE = 20;      // kg CO₂ absorbed by one tree per year

/** Sum of a user's transactions of one type. */
const sumTransactions = async (userId, type) => {
  const [row] = await Transaction.aggregate([
    { $match: { user: userId, type } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return row?.total || 0;
};

// @desc    My full credit history (paged), with all-time totals
// @route   GET /api/analytics/transactions?type=earned|redeemed&q=&page=1&limit=20
// @access  Private
exports.getMyTransactions = asyncHandler(async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);

  const filter = { user: req.user._id };
  if (['earned', 'redeemed'].includes(req.query.type)) filter.type = req.query.type;
  const q = (req.query.q || '').trim();
  if (q) filter.description = { $regex: escapeRegex(q), $options: 'i' };

  const [items, total, earned, redeemed] = await Promise.all([
    Transaction.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('type amount description metadata createdAt'),
    Transaction.countDocuments(filter),
    sumTransactions(req.user._id, 'earned'),
    sumTransactions(req.user._id, 'redeemed'),
  ]);

  res.json({
    success: true,
    data: {
      items,
      totals: { earned, redeemed, balance: req.user.credits },
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    },
  });
});

// @desc    Numbers for the citizen dashboard
// @route   GET /api/analytics/dashboard
// @access  Private
exports.getDashboardStats = asyncHandler(async (req, res) => {
  const user = req.user;

  const [totalSubmissions, verifiedSubmissions, earned, redeemed, recentActivity] = await Promise.all([
    Submission.countDocuments({ user: user._id }),
    Submission.countDocuments({ user: user._id, status: 'verified' }),
    sumTransactions(user._id, 'earned'),
    sumTransactions(user._id, 'redeemed'),
    Transaction.find({ user: user._id }).sort({ createdAt: -1 }).limit(50).select('type amount description createdAt'),
  ]);

  const waste = user.impact?.pollutionSaved || 0;
  const trees = user.impact?.treesPlanted || 0;

  res.json({
    success: true,
    data: {
      user: { name: user.name, email: user.email, credits: user.credits, role: user.role },
      stats: {
        totalSubmissions,
        verifiedSubmissions,
        pendingSubmissions: totalSubmissions - verifiedSubmissions,
        totalCreditsEarned: earned,
        totalCreditsRedeemed: redeemed,
        currentBalance: user.credits,
        impact: {
          co2Saved: Math.round(waste * CO2_PER_KG_WASTE + trees * CO2_PER_TREE),
          trees,
          waste,
        },
      },
      recentActivity,
    },
  });
});

// @desc    Top citizens by impact (+ my own rank if I'm outside the top list)
// @route   GET /api/analytics/leaderboard?sortBy=pollutionSaved|trees&limit=10
// @access  Private
exports.getLeaderboard = asyncHandler(async (req, res) => {
  const sortField = req.query.sortBy === 'trees' ? 'impact.treesPlanted' : 'impact.pollutionSaved';
  const limit = Math.min(parseInt(req.query.limit, 10) || 10, 50);

  const top = await User.find({ role: { $ne: 'admin' } })
    .select('name profilePicture impact')
    .sort({ [sortField]: -1, 'impact.treesPlanted': -1 })
    .limit(limit)
    .lean();

  const leaderboard = top.map((u, i) => ({
    ...u,
    rank: i + 1,
    impact: u.impact || { pollutionSaved: 0, treesPlanted: 0 },
  }));

  const me = req.user;
  if (me && me.role !== 'admin' && !leaderboard.some((u) => String(u._id) === me.id)) {
    const myScore = sortField === 'impact.treesPlanted' ? me.impact?.treesPlanted || 0 : me.impact?.pollutionSaved || 0;
    const higher = await User.countDocuments({ role: { $ne: 'admin' }, [sortField]: { $gt: myScore } });
    leaderboard.push({
      _id: me._id,
      name: me.name,
      profilePicture: me.profilePicture,
      impact: me.impact || { pollutionSaved: 0, treesPlanted: 0 },
      rank: higher + 1,
    });
  }

  res.json({ success: true, data: leaderboard });
});

// @desc    Sample AQI data (replace with a real API in production)
// @route   GET /api/analytics/aqi
// @access  Public
exports.getAQI = asyncHandler(async (req, res) => {
  const aqi = Math.floor(Math.random() * 100) + 20;
  let status = 'Unhealthy';
  if (aqi <= 50) status = 'Good';
  else if (aqi <= 100) status = 'Moderate';
  else if (aqi <= 150) status = 'Unhealthy for Sensitive Groups';

  res.json({
    success: true,
    data: {
      location: 'Your area',
      aqi,
      status,
      pollutants: {
        pm25: Math.floor(Math.random() * 30) + 5,
        pm10: Math.floor(Math.random() * 50) + 10,
        o3: Math.floor(Math.random() * 60) + 20,
      },
      lastUpdated: new Date(),
    },
  });
});

// @desc    Live air pollution for a location (proxy to OpenWeatherMap so the
//          API key never reaches the browser)
// @route   GET /api/analytics/air-quality?lat=&lon=
// @access  Public
exports.getAirQuality = asyncHandler(async (req, res) => {
  const lat = parseFloat(req.query.lat);
  const lon = parseFloat(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ success: false, message: 'lat and lon are required' });
  }
  if (!process.env.OPENWEATHER_API_KEY) {
    return res.status(503).json({ success: false, message: 'Air quality service is not configured' });
  }

  try {
    const { data } = await axios.get('https://api.openweathermap.org/data/2.5/air_pollution', {
      params: { lat, lon, appid: process.env.OPENWEATHER_API_KEY },
      timeout: 10000,
    });
    const reading = data?.list?.[0];
    if (!reading) {
      return res.status(404).json({ success: false, message: 'No air quality data for this location' });
    }
    res.json({ success: true, data: { components: reading.components, measuredAt: new Date(reading.dt * 1000) } });
  } catch (err) {
    res.status(502).json({ success: false, message: 'Could not reach the air quality service' });
  }
});

/** Start date + $group key for each analytics period. */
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

/** Group by the user's local hour/day/month so the chart labels line up. */
const periodConfig = (period, timezone) => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const part = (op) => ({ [op]: { date: '$createdAt', timezone } });
  const d = { day: part('$dayOfMonth'), month: part('$month'), year: part('$year') };

  switch (period) {
    case '24h':
      return { start: new Date(now - day), groupBy: { hour: part('$hour'), ...d } };
    case '7days':
      return { start: new Date(now - 7 * day), groupBy: d };
    case '1month':
      return { start: new Date(now - 30 * day), groupBy: d };
    default: {
      const start = new Date();
      start.setFullYear(start.getFullYear() - 1);
      return { start, groupBy: { month: d.month, year: d.year } };
    }
  }
};

// @desc    Full analytics page data
// @route   GET /api/analytics/detailed?period=24h|7days|1month|1year&tz=Asia/Kolkata
// @access  Private
exports.getDetailedAnalytics = asyncHandler(async (req, res) => {
  const user = req.user;
  const period = ['24h', '7days', '1month', '1year'].includes(req.query.period) ? req.query.period : '1year';
  const timezone = safeTimeZone(req.query.tz);
  const { start, groupBy } = periodConfig(period, timezone);

  const [allSubmissions, earned, redeemed, creditsTrend, monthlyActivity] = await Promise.all([
    Submission.find({ user: user._id }).select('status weight weightKg'),
    sumTransactions(user._id, 'earned'),
    sumTransactions(user._id, 'redeemed'),
    Transaction.aggregate([
      { $match: { user: user._id, type: 'earned', createdAt: { $gte: start } } },
      { $group: { _id: groupBy, total: { $sum: '$amount' } } },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1, '_id.hour': 1 } },
    ]),
    Submission.aggregate([
      { $match: { user: user._id } },
      {
        $group: {
          _id: { month: { $month: { date: '$createdAt', timezone } }, year: { $year: { date: '$createdAt', timezone } } },
          count: { $sum: 1 },
          verified: { $sum: { $cond: [{ $eq: ['$status', 'verified'] }, 1, 0] } },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]),
  ]);

  const count = (status) => allSubmissions.filter((s) => s.status === status).length;
  const total = allSubmissions.length;
  const verified = count('verified');
  const pending = count('pending');
  const rejected = count('rejected');

  // Only verified cleanups count towards real-world impact
  const wasteCollected = allSubmissions
    .filter((s) => s.status === 'verified')
    .reduce((sum, s) => sum + (s.weightKg || s.weight || 0), 0);
  const co2Saved = Math.round(wasteCollected * CO2_PER_KG_WASTE);

  res.json({
    success: true,
    data: {
      stats: {
        totalSubmissions: total,
        verifiedSubmissions: verified,
        pendingSubmissions: pending,
        rejectedSubmissions: rejected,
        verificationRate: total ? Math.round((verified / total) * 100) : 0,
        totalCreditsEarned: earned,
        totalCreditsRedeemed: redeemed,
        currentBalance: user.credits,
      },
      creditsTrend,
      period,
      monthlyActivity,
      environmentalImpact: {
        co2Saved,
        treesEquivalent: Math.round(co2Saved / CO2_PER_TREE),
        wasteCollected: Math.round(wasteCollected),
      },
      submissionsByStatus: { verified, pending, rejected },
    },
  });
});

// @desc    My submissions grouped by type
// @route   GET /api/analytics/categories
// @access  Private
exports.getSubmissionsByCategory = asyncHandler(async (req, res) => {
  const rows = await Submission.aggregate([
    { $match: { user: req.user._id } }, // must be an ObjectId, not a string
    {
      $group: {
        _id: '$type',
        count: { $sum: 1 },
        totalCredits: { $sum: '$creditsAwarded' },
        verified: { $sum: { $cond: [{ $eq: ['$status', 'verified'] }, 1, 0] } },
      },
    },
  ]);

  const total = rows.reduce((sum, r) => sum + r.count, 0);
  res.json({
    success: true,
    data: rows.map((r) => ({
      type: r._id,
      count: r.count,
      totalCredits: r.totalCredits,
      verified: r.verified,
      percentage: total ? Math.round((r.count / total) * 100) : 0,
    })),
  });
});

// @desc    My last 12 months, month by month
// @route   GET /api/analytics/timeline
// @access  Private
exports.getProgressTimeline = asyncHandler(async (req, res) => {
  const since = new Date();
  since.setMonth(since.getMonth() - 12);

  const timeline = await Submission.aggregate([
    { $match: { user: req.user._id, createdAt: { $gte: since } } },
    {
      $group: {
        _id: { month: { $month: '$createdAt' }, year: { $year: '$createdAt' } },
        submissions: { $sum: 1 },
        creditsEarned: { $sum: '$creditsAwarded' },
      },
    },
    { $sort: { '_id.year': 1, '_id.month': 1 } },
  ]);

  res.json({ success: true, data: timeline });
});

// @desc    Platform-wide totals for the landing page
// @route   GET /api/analytics/global-impact
// @access  Public
exports.getGlobalImpactStats = asyncHandler(async (req, res) => {
  const [civicActions, activeCitizens, trees, redeemed] = await Promise.all([
    Submission.countDocuments(),
    User.countDocuments({ role: { $ne: 'admin' } }),
    User.aggregate([{ $group: { _id: null, total: { $sum: '$impact.treesPlanted' } } }]),
    Transaction.aggregate([{ $match: { type: 'redeemed' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
  ]);

  res.json({
    success: true,
    data: {
      civicActions,
      activeCitizens,
      treesPlanted: trees[0]?.total || 0,
      creditsRedeemed: redeemed[0]?.total || 0,
    },
  });
});
