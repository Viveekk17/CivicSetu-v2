const Post = require('../models/Post');
const Submission = require('../models/Submission');
const { asyncHandler } = require('../utils/helpers');

const SUBMISSION_FIELDS =
  'photos location type wasteType weight weightKg perPersonCreditsAwarded creditsAwarded verificationDetails status createdAt';

/** Populate everything the feed card needs. */
const populatePost = (query) => query
  .populate('user', 'name profilePicture')
  .populate({ path: 'submission', select: SUBMISSION_FIELDS })
  .populate('tags', 'name')
  .populate('comments.user', 'name profilePicture');

/** Shared paging logic for the feed endpoints. */
const listPosts = async (req, res, filter) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(parseInt(req.query.limit, 10) || 10, 50);

  const [posts, total] = await Promise.all([
    populatePost(Post.find(filter)).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Post.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: posts,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
};

// @desc    Share one of my approved cleanups to the public feed
// @route   POST /api/posts   body: { submissionId, description, selectedPhotos, tags }
// @access  Private
exports.createPost = asyncHandler(async (req, res) => {
  const { submissionId, selectedPhotos, tags } = req.body;
  const description = (req.body.description || '').trim();

  if (!submissionId || !description) {
    return res.status(400).json({ success: false, message: 'Submission ID and description are required' });
  }

  const submission = await Submission.findOne({ _id: submissionId, user: req.user._id });
  if (!submission) {
    return res.status(404).json({ success: false, message: 'Submission not found' });
  }
  if (await Post.exists({ submission: submissionId })) {
    return res.status(400).json({ success: false, message: 'Post already exists for this submission' });
  }

  const photos = Array.isArray(selectedPhotos)
    ? selectedPhotos.filter((p) => p === 'before' || p === 'after')
    : [];

  const post = await Post.create({
    user: req.user._id,
    submission: submissionId,
    description,
    selectedPhotos: photos.length ? photos : ['before', 'after'],
    tags: Array.isArray(tags) ? tags : [],
  });

  res.status(201).json({ success: true, data: await populatePost(Post.findById(post._id)) });
});

// @desc    Public feed
// @route   GET /api/posts?page=&limit=
// @access  Public
exports.getPosts = asyncHandler(async (req, res) => listPosts(req, res, {}));

// @desc    One user's posts
// @route   GET /api/posts/user/:userId
// @access  Public
exports.getUserPosts = asyncHandler(async (req, res) => listPosts(req, res, { user: req.params.userId }));

// @desc    Like / unlike
// @route   POST /api/posts/:id/like
// @access  Private
exports.toggleLike = asyncHandler(async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }

  const alreadyLiked = post.likes.some((id) => id.equals(req.user._id));
  if (alreadyLiked) post.likes.pull(req.user._id);
  else post.likes.push(req.user._id);
  await post.save();

  res.json({
    success: true,
    data: { likes: post.likes, likesCount: post.likes.length, isLiked: !alreadyLiked },
  });
});

// @desc    Add a comment
// @route   POST /api/posts/:id/comment   body: { text }
// @access  Private
exports.addComment = asyncHandler(async (req, res) => {
  const text = (req.body.text || '').trim();
  if (!text) {
    return res.status(400).json({ success: false, message: 'Comment text is required' });
  }

  const post = await Post.findById(req.params.id);
  if (!post) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }

  post.comments.push({ user: req.user._id, text });
  await post.save();

  const updated = await Post.findById(post._id).populate('comments.user', 'name profilePicture');
  res.status(201).json({ success: true, data: updated.comments[updated.comments.length - 1] });
});

// @desc    Delete a comment (comment author or post owner)
// @route   DELETE /api/posts/:id/comment/:commentId
// @access  Private
exports.deleteComment = asyncHandler(async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }

  const comment = post.comments.id(req.params.commentId);
  if (!comment) {
    return res.status(404).json({ success: false, message: 'Comment not found' });
  }

  const me = req.user._id;
  if (!comment.user.equals(me) && !post.user.equals(me) && req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Not authorized to delete this comment' });
  }

  // (comment.remove() no longer exists in Mongoose 7+)
  post.comments.pull(comment._id);
  await post.save();
  res.json({ success: true, message: 'Comment deleted successfully' });
});

// @desc    Delete a post (owner or admin)
// @route   DELETE /api/posts/:id
// @access  Private
exports.deletePost = asyncHandler(async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }
  if (!post.user.equals(req.user._id) && req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Not authorized to delete this post' });
  }

  await post.deleteOne();
  res.json({ success: true, message: 'Post removed' });
});
