const { isValidObjectId } = require('mongoose');
const Community = require('../models/Community');
const { asyncHandler, escapeRegex } = require('../utils/helpers');

const isMember = (community, userId) => community.members.some((m) => String(m._id || m) === String(userId));

// @desc    Search communities by name (ngo=true → only NGOs, ngo=false → only non-NGOs)
// @route   GET /api/communities/search?q=&ngo=
// @access  Private
exports.searchCommunities = asyncHandler(async (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.json({ success: true, data: [] });

  const filter = { name: { $regex: escapeRegex(q), $options: 'i' } };
  if (req.query.ngo === 'true') filter.isNGO = true;
  if (req.query.ngo === 'false') filter.isNGO = { $ne: true };

  const communities = await Community.find(filter)
    .select('name description members isNGO')
    .limit(10);

  res.json({
    success: true,
    data: communities.map((c) => ({
      _id: c._id,
      name: c.name,
      description: c.description,
      isNGO: Boolean(c.isNGO),
      memberCount: c.members.length,
    })),
  });
});

// @desc    All communities, ranked by the combined impact of their members
// @route   GET /api/communities?ngo=true|false
// @access  Private
exports.getCommunities = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.ngo === 'true') filter.isNGO = true;
  if (req.query.ngo === 'false') filter.isNGO = { $ne: true };

  const communities = await Community.find(filter)
    .populate('creator', 'name')
    .populate('members', 'name profilePicture impact');

  const ranked = communities
    .map((c) => ({
      ...c.toObject(),
      totalPollutionSaved: c.members.reduce((sum, m) => sum + (m.impact?.pollutionSaved || 0), 0),
      totalTreesPlanted: c.members.reduce((sum, m) => sum + (m.impact?.treesPlanted || 0), 0),
    }))
    .sort((a, b) => b.totalPollutionSaved - a.totalPollutionSaved);

  res.json({ success: true, count: ranked.length, data: ranked });
});

// @desc    Create a community (creator is always a member)
// @route   POST /api/communities   body: { name, description, members?: [userId] }
// @access  Private
exports.createCommunity = asyncHandler(async (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) {
    return res.status(400).json({ success: false, message: 'Please provide a community name' });
  }

  const extra = Array.isArray(req.body.members) ? req.body.members.filter(isValidObjectId).map(String) : [];
  const members = [...new Set([req.user.id, ...extra])];

  const community = await Community.create({
    name,
    description: req.body.description,
    creator: req.user._id,
    members,
  });

  res.status(201).json({ success: true, data: community });
});

/** Load a community or send 404. */
const findCommunity = async (req, res) => {
  const community = await Community.findById(req.params.id);
  if (!community) res.status(404).json({ success: false, message: 'Community not found' });
  return community;
};

// @desc    Join a community
// @route   PUT /api/communities/:id/join
// @access  Private
exports.joinCommunity = asyncHandler(async (req, res) => {
  const community = await findCommunity(req, res);
  if (!community) return;

  if (isMember(community, req.user._id)) {
    return res.status(400).json({ success: false, message: 'You are already a member' });
  }

  community.members.push(req.user._id);
  await community.save();
  res.json({ success: true, data: community });
});

// @desc    Leave a community (the creator must delete it instead)
// @route   PUT /api/communities/:id/leave
// @access  Private
exports.leaveCommunity = asyncHandler(async (req, res) => {
  const community = await findCommunity(req, res);
  if (!community) return;

  if (String(community.creator) === req.user.id) {
    return res.status(400).json({ success: false, message: 'Creator cannot leave the community. Delete it instead.' });
  }

  community.members = community.members.filter((m) => String(m) !== req.user.id);
  await community.save();
  res.json({ success: true, data: community });
});

// @desc    Delete a community (creator or admin)
// @route   DELETE /api/communities/:id
// @access  Private
exports.deleteCommunity = asyncHandler(async (req, res) => {
  const community = await findCommunity(req, res);
  if (!community) return;

  if (String(community.creator) !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Not authorized to delete this community' });
  }

  await community.deleteOne();
  res.json({ success: true, data: {} });
});
