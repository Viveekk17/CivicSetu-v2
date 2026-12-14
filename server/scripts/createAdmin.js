/**
 * Create (or reset) an admin account for the admin portal.
 *
 *   npm run create-admin -- admin@civicsetu.in "StrongPassword123" "Admin Name"
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const User = require('../src/models/User');

const [email, password, name = 'CivicSetu Admin'] = process.argv.slice(2);

const run = async () => {
  if (!email || !password || password.length < 6) {
    console.log('Usage: npm run create-admin -- <email> <password (6+ chars)> [name]');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);

  let user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  if (user) {
    user.role = 'admin';
    user.password = password; // hashed by the pre-save hook
    await user.save();
    console.log(`✅ Existing user ${email} is now an admin (password reset).`);
  } else {
    user = await User.create({ name, email, password, role: 'admin' });
    console.log(`✅ Admin created: ${email}`);
  }

  await mongoose.disconnect();
};

run().catch((err) => {
  console.error('❌', err.message);
  process.exit(1);
});
