const fs = require('fs').promises;
const { isValidObjectId } = require('mongoose');
const Submission = require('../models/Submission');
const User = require('../models/User');
const Community = require('../models/Community');
const { verifySubmission } = require('../utils/aiVerification');
const { uploadMultipleToCloudinary } = require('../utils/cloudinary');
const { sendSubmissionEmail } = require('../utils/mailService');
const { asyncHandler, safeJsonParse, makeTicketId } = require('../utils/helpers');

const SUBMISSION_TYPES = ['garbage', 'water', 'methane', 'restoration'];
const WASTE_TYPES = ['organic', 'general', 'construction', 'plastic', 'drain', 'hazardous'];
const SUBMISSION_KINDS = ['individual', 'group', 'community'];
const CRITICALITY = ['low', 'medium', 'high', 'very_high', 'critical'];
const TAGGING_MODES = ['members', 'community', 'ngo'];

// Max credits one person can get from a single cleanup, per tagging mode
const CREDIT_CAPS = { ngo: 650, community: 750, members: 1000 };

/** Delete temporary files from server/uploads (ignore errors). */
const removeFiles = async (paths) => {
  await Promise.all(paths.map((p) => fs.unlink(p).catch(() => {})));
};

/** Generate a ticket id that is not already used by another submission. */
const uniqueTicketId = async () => {
  for (let i = 0; i < 5; i += 1) {
    const id = makeTicketId('TKT');
    // eslint-disable-next-line no-await-in-loop
    if (!(await Submission.exists({ ticketId: id }))) return id;
  }
  return `TKT-${Date.now()}`;
};

// @desc    Analyse photos with AI (preview only — nothing is saved)
// @route   POST /api/submissions/analyze
// @access  Private
exports.analyzePhotos = asyncHandler(async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ success: false, message: 'Please upload at least one photo' });
  }

  const localPaths = req.files.map((f) => f.path);
  try {
    const verification = await verifySubmission(req.body.type, localPaths, req.body.weight || 1);
    res.json({ success: true, message: 'AI analysis complete', data: { verification } });
  } finally {
    // The final submit uploads the photos again, so these copies are not needed
    await removeFiles(localPaths);
  }
});

// @desc    Check if any image hash was already submitted
// @route   POST /api/submissions/check-duplicate
// @access  Private
exports.checkDuplicate = asyncHandler(async (req, res) => {
  const { hashes } = req.body;
  if (!Array.isArray(hashes) || hashes.length === 0) {
    return res.status(400).json({ success: false, message: 'Please provide image hashes' });
  }

  const duplicate = await Submission.exists({ imageHashes: { $in: hashes } });
  res.json({
    success: true,
    exists: Boolean(duplicate),
    message: duplicate
      ? 'Duplicate image detected. This photo has already been processed.'
      : 'No duplicates found',
  });
});

// @desc    Create a cleanup submission (saved as pending for admin review)
// @route   POST /api/submissions
// @access  Private
exports.createSubmission = asyncHandler(async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ success: false, message: 'Please upload at least one photo' });
  }

  const localPaths = req.files.map((f) => f.path);
  const localUrls = req.files.map((f) => `/uploads/${f.filename}`);
  const body = req.body;

  // ---- 1. Validate simple fields ----
  const type = SUBMISSION_TYPES.includes(body.type) ? body.type : 'garbage';
  const wasteType = WASTE_TYPES.includes(body.wasteType) ? body.wasteType : 'general';
  const submissionKind = SUBMISSION_KINDS.includes(body.submissionType) ? body.submissionType : 'individual';
  const areaCriticality = CRITICALITY.includes(body.areaCriticality) ? body.areaCriticality : 'low';
  const taggingMode = TAGGING_MODES.includes(body.taggingMode) ? body.taggingMode : 'members';
  const weight = Number(body.weightKg || body.weight) || 0;

  const location = safeJsonParse(body.location, null);
  if (!location || typeof location !== 'object' || !location.name) {
    await removeFiles(localPaths);
    return res.status(400).json({ success: false, message: 'Invalid or missing location' });
  }

  // Heavier cleanups must be done with a community or NGO
  if (weight > 50 && taggingMode !== 'ngo') {
    await removeFiles(localPaths);
    return res.status(400).json({
      success: false, requiresNGO: true, weight,
      message: 'Cleanups over 50 kg require NGO tagging mode.',
    });
  }
  if (weight > 20 && taggingMode === 'members') {
    await removeFiles(localPaths);
    return res.status(400).json({
      success: false, requiresCommunityOrNGO: true, weight,
      message: 'Cleanups over 20 kg require Community or NGO tagging.',
    });
  }

  // ---- 2. AI verification (reuse the preview result if the browser sent it) ----
  let verification = safeJsonParse(body.verificationData, null);
  if (!verification || typeof verification !== 'object') {
    verification = await verifySubmission(type, localPaths, weight || 1);
  }

  // ---- 3. Who shares the credits? ----
  let participantIds = [];
  let taggedCommunities = [];
  if (taggingMode === 'members') {
    const ids = safeJsonParse(body.participantIds, null) ?? safeJsonParse(body.taggedUsers, []);
    participantIds = Array.isArray(ids)
      ? [...new Set(ids.filter(isValidObjectId).map(String))].filter((id) => id !== req.user.id)
      : [];
  } else {
    const ids = safeJsonParse(body.taggedCommunities, []);
    taggedCommunities = Array.isArray(ids) ? [...new Set(ids.filter(isValidObjectId).map(String))] : [];
  }
  const members = participantIds.length + 1;

  // Same collaboration rules the upload page shows
  let tagError = null;
  if (taggingMode === 'members' && members > 10) {
    tagError = 'Members mode allows up to 10 participants.';
  } else if (taggingMode !== 'members') {
    const label = taggingMode === 'ngo' ? 'NGO' : 'community';
    if (taggedCommunities.length === 0) {
      tagError = `Tag at least one ${label} to proceed.`;
    } else {
      const found = await Community.find({ _id: { $in: taggedCommunities } }).select('isNGO').lean();
      if (found.length !== taggedCommunities.length) tagError = `One of the tagged ${label}s no longer exists.`;
      else if (taggingMode === 'ngo' && found.some((c) => !c.isNGO)) tagError = 'Only verified NGOs can be tagged in NGO mode.';
    }
  }
  if (tagError) {
    await removeFiles(localPaths);
    return res.status(400).json({ success: false, message: tagError });
  }

  // AI suggestion only — the admin decides the final amount on approval
  const cap = CREDIT_CAPS[taggingMode];
  const totalPool = Math.min(Number(verification.credits) || 0, cap * members);
  const suggestedPerPerson = Math.ceil(totalPool / members);

  // ---- 4. Store photos (Cloudinary, or local /uploads as fallback) ----
  let photos;
  try {
    photos = await uploadMultipleToCloudinary(localPaths, 'ecotrace/submissions');
  } catch (err) {
    console.warn(`⚠️  Cloudinary unavailable (${err.message}) — keeping local copies`);
    photos = localUrls;
  }

  // ---- 5. Save ----
  const hashes = safeJsonParse(body.imageHashes, []);
  const submission = await Submission.create({
    user: req.user._id,
    ticketId: await uniqueTicketId(),
    type,
    wasteType,
    submissionType: members > 1 && submissionKind === 'individual' ? 'group' : submissionKind,
    participantCount: members,
    participantIds,
    areaCriticality,
    photos,
    imageHashes: Array.isArray(hashes) ? hashes : [],
    weight: Number(verification.trashWeight) || weight || 0.5,
    weightKg: weight || Number(verification.trashWeight) || 0.5,
    location,
    description: body.description,
    status: 'pending',
    creditsAwarded: 0,
    verificationDetails: {
      verifiedBy: 'Pending Admin Review',
      confidence: verification.confidence,
      notes: verification.notes,
      co2Saved: verification.co2Saved,
      trashWeight: verification.trashWeight,
      category: verification.category,
      suggestedDescription: verification.suggestedDescription,
      suggestedCredits: suggestedPerPerson,
      tokensEarned: verification.tokensEarned || 0,
      memberCount: members,
      totalPool: Math.ceil(totalPool),
      taggingMode,
      taggedUsers: participantIds,
      taggedCommunities,
    },
  });

  // Email in the background — don't make the user wait for it
  if (req.user.email) {
    sendSubmissionEmail(req.user, submission).catch((err) => console.error('📧 Email error:', err.message));
  }

  res.status(201).json({
    success: true,
    message: 'Submission received and sent for review. Credits will be added after approval.',
    data: submission,
    creditsAwarded: suggestedPerPerson,
  });
});

// @desc    List my submissions
// @route   GET /api/submissions?status=&page=&limit=
// @access  Private
exports.getSubmissions = asyncHandler(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

  const query = { user: req.user._id };
  if (req.query.status) query.status = req.query.status;

  const [submissions, total] = await Promise.all([
    Submission.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Submission.countDocuments(query),
  ]);

  res.json({
    success: true,
    data: { submissions, pagination: { total, page, pages: Math.ceil(total / limit) } },
  });
});

/** Load a submission and check the current user may access it. */
const findOwnedSubmission = async (req, res) => {
  const submission = await Submission.findById(req.params.id);
  if (!submission) {
    res.status(404).json({ success: false, message: 'Submission not found' });
    return null;
  }
  if (submission.user.toString() !== req.user.id && req.user.role !== 'admin') {
    res.status(403).json({ success: false, message: 'Not authorized for this submission' });
    return null;
  }
  return submission;
};

// @desc    Get one of my submissions
// @route   GET /api/submissions/:id
// @access  Private
exports.getSubmission = asyncHandler(async (req, res) => {
  const submission = await findOwnedSubmission(req, res);
  if (submission) res.json({ success: true, data: submission });
});

// @desc    Delete one of my submissions (only while still pending)
// @route   DELETE /api/submissions/:id
// @access  Private
exports.deleteSubmission = asyncHandler(async (req, res) => {
  const submission = await findOwnedSubmission(req, res);
  if (!submission) return;

  // Approved submissions already paid out credits — only admins may remove those
  if (submission.status !== 'pending' && req.user.role !== 'admin') {
    return res.status(400).json({ success: false, message: 'Only pending submissions can be deleted' });
  }

  await submission.deleteOne();
  res.json({ success: true, message: 'Submission deleted successfully' });
});
