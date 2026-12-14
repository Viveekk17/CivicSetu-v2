/**
 * Recalculate every user's impact numbers from the source data.
 *   pollutionSaved = kg from their verified cleanups (uploader + tagged members)
 *   treesPlanted   = trees from their COMPLETED tree-planting requests
 *
 *   npm run sync-impact
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const User = require('../src/models/User');
const Submission = require('../src/models/Submission');
const TreeRedemption = require('../src/models/TreeRedemption');

const run = async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  const users = await User.find({ role: { $ne: 'admin' } });
  console.log(`Processing ${users.length} users...`);

  for (const user of users) {
    /* eslint-disable no-await-in-loop */
    const cleanups = await Submission.find({
      status: 'verified',
      type: 'garbage',
      $or: [{ user: user._id }, { participantIds: user._id }],
    });

    // Same split rule used on approval: uploader gets full weight, members share it
    const pollutionSaved = cleanups.reduce((sum, s) => {
      const kg = s.weightKg || s.weight || 0;
      const people = (s.participantIds?.length || 0) + 1;
      return sum + (s.user.equals(user._id) ? kg : kg / people);
    }, 0);

    const [trees] = await TreeRedemption.aggregate([
      { $match: { user: user._id, status: 'completed' } },
      { $group: { _id: null, total: { $sum: '$treesRequested' } } },
    ]);

    user.impact = { pollutionSaved: Math.round(pollutionSaved * 100) / 100, treesPlanted: trees?.total || 0 };
    await user.save();
    console.log(`✅ ${user.name}: ${user.impact.pollutionSaved} kg, ${user.impact.treesPlanted} trees`);
  }

  await mongoose.disconnect();
  console.log('Done.');
};

run().catch((err) => {
  console.error('❌', err.message);
  process.exit(1);
});
