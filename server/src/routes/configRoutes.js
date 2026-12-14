const express = require('express');

const router = express.Router();

/**
 * @desc    Public client configuration (Firebase web config)
 * @route   GET /api/config
 * @access  Public
 *
 * The Firebase *web* config is not secret — it identifies the Firebase
 * project to the browser. Serving it from here means the whole app is
 * configured from one server/.env file.
 */
router.get('/', (req, res) => {
  res.json({
    success: true,
    data: {
      firebase: {
        apiKey: process.env.FIREBASE_WEB_API_KEY || '',
        authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
        projectId: process.env.FIREBASE_PROJECT_ID || '',
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET || '',
        messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '',
        appId: process.env.FIREBASE_APP_ID || '',
      },
    },
  });
});

module.exports = router;
