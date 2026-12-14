const admin = require('firebase-admin');

/**
 * Firebase Admin SDK — used only to verify the ID tokens that the browser
 * gets from Firebase Authentication (email/password, Google, phone).
 */
const isConfigured = Boolean(
  process.env.FIREBASE_PROJECT_ID &&
  process.env.FIREBASE_CLIENT_EMAIL &&
  process.env.FIREBASE_PRIVATE_KEY
);

if (!admin.apps.length) {
  if (isConfigured) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        // .env files store the key on one line with literal "\n"
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
    });
    console.log('✅ Firebase Admin initialized');
  } else {
    console.warn('⚠️  Firebase Admin not configured — citizen login will not work until FIREBASE_* vars are set.');
  }
}

admin.isConfigured = isConfigured;

module.exports = admin;
