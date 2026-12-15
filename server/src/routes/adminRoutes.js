const express = require('express');
const router = express.Router();
const { protect, admin } = require('../middleware/authMiddleware');
const {
    getStats,
    getSubmissions,
    updateSubmissionStatus,
    updateReportStatus,
    getAllTickets,
    getUsers,
    getTransactions,
    getAnalytics,
    getCommunityDetails,
    updateUserCredits,
    getCommunities,
    setCommunityNGO,
    getUserDetails,
    updateSubmissionCredits,
    deleteSubmission,
    deleteUser,
    notifyUser,
    getSystemStatus,
    getDashboardAnalytics,
    getUniqueLocations
} = require('../controllers/adminController');

// All routes are protected and require admin role
router.use(protect);
router.use(admin);

router.get('/stats', getStats);
router.get('/submissions/locations', getUniqueLocations);
router.get('/submissions', getSubmissions);
router.put('/submissions/:id', updateSubmissionStatus);
router.patch('/submissions/:id/credits', updateSubmissionCredits);
router.delete('/submissions/:id', deleteSubmission);
router.get('/reports', getAllTickets);
router.get('/all-tickets', getAllTickets);
router.put('/reports/:id', updateReportStatus);
router.get('/users', getUsers);
router.get('/users/:id', getUserDetails);
router.put('/users/:id/credits', updateUserCredits);
router.post('/users/:id/notify', notifyUser);
router.delete('/users/:id', deleteUser);
router.get('/communities', getCommunities);
router.get('/communities/:id', getCommunityDetails);
router.patch('/communities/:id/ngo', setCommunityNGO);
router.get('/transactions', getTransactions);
router.get('/analytics', getAnalytics);
router.get('/dashboard-analytics', getDashboardAnalytics);
router.get('/system', getSystemStatus);

module.exports = router;
