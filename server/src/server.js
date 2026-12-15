/**
 * CivicSetu — Express server
 *
 * One Node process does two jobs:
 *   1. Serves the REST API under /api/*
 *   2. Serves the plain HTML/CSS/JS frontend from ../../client
 */
const path = require('path');
const dotenv = require('dotenv');

// Load .env before anything else reads process.env
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const cors = require('cors');
const connectDB = require('./config/database');
const errorHandler = require('./middleware/errorMiddleware');
const { initCronJobs } = require('./utils/cronService');

const app = express();
const CLIENT_DIR = path.join(__dirname, '..', '..', 'client');
const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');

// ---------- Global middleware ----------
const allowedOrigins = [
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  process.env.FRONTEND_URL,
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Same-origin requests and tools like Postman send no Origin header
    if (!origin) return callback(null, true);
    const ok = allowedOrigins.some((allowed) =>
      allowed instanceof RegExp ? allowed.test(origin) : allowed === origin
    );
    return ok ? callback(null, true) : callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Uploaded images (fallback when Cloudinary is not configured)
app.use('/uploads', express.static(UPLOADS_DIR));

// ---------- API routes ----------
app.use('/api/config', require('./routes/configRoutes'));
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/users', require('./routes/userRoutes'));
app.use('/api/submissions', require('./routes/submissionRoutes'));
app.use('/api/trees', require('./routes/treeRoutes'));
app.use('/api/analytics', require('./routes/analyticsRoutes'));
app.use('/api/reports', require('./routes/reportRoutes'));
app.use('/api/communities', require('./routes/communityRoutes'));
app.use('/api/posts', require('./routes/postRoutes'));
app.use('/api/credits', require('./routes/creditRoutes'));
app.use('/api/zones', require('./routes/creditRoutes'));
app.use('/api/chat', require('./routes/chatRoutes'));
// More specific admin path must be mounted before the general /api/admin router
app.use('/api/admin/tree-redemptions', require('./routes/adminTreeRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));

app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'CivicSetu API is running' });
});

// Unknown API path → JSON 404 (instead of falling through to the HTML pages)
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.originalUrl}` });
});

// ---------- Frontend (static HTML pages) ----------
// /admin on its own opens the admin dashboard
app.get(['/admin', '/admin/'], (req, res) => res.redirect('/admin/dashboard'));

// `extensions: ['html']` lets /dashboard serve dashboard.html (clean URLs)
app.use(express.static(CLIENT_DIR, { extensions: ['html'] }));

// Any other unknown page → landing page
app.use((req, res) => {
  res.status(404).sendFile(path.join(CLIENT_DIR, 'index.html'));
});

// ---------- Error handler (must be last) ----------
app.use(errorHandler);

// ---------- Start ----------
const PORT = process.env.PORT || 5000;

const start = async () => {
  await connectDB();
  app.listen(PORT, () => {
    console.log(`🚀 CivicSetu running at http://localhost:${PORT}`);
    initCronJobs();
  });
};

if (require.main === module) {
  start();
}

module.exports = app;
