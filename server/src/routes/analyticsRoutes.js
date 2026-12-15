const express = require('express');
const router = express.Router();
const {
  getDashboardStats,
  getMyTransactions,
  getLeaderboard,
  getAQI,
  getAirQuality,
  getDetailedAnalytics,
  getSubmissionsByCategory,
  getProgressTimeline,
  getGlobalImpactStats
} = require('../controllers/analyticsController');
const { protect } = require('../middleware/authMiddleware');

// Public routes
router.get('/aqi', getAQI);
router.get('/air-quality', getAirQuality);
router.get('/global-impact', getGlobalImpactStats);

// Protected routes
router.get('/leaderboard', protect, getLeaderboard);
router.get('/dashboard', protect, getDashboardStats);
router.get('/transactions', protect, getMyTransactions);
router.get('/detailed', protect, getDetailedAnalytics);
router.get('/categories', protect, getSubmissionsByCategory);
router.get('/timeline', protect, getProgressTimeline);

module.exports = router;
