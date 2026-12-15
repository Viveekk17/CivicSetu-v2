const fs = require('fs/promises');
const Report = require('../models/Report');
const Submission = require('../models/Submission');
const { uploadToCloudinary } = require('../utils/cloudinary');
const { sendTicketConfirmationEmail } = require('../utils/mailService');
const { asyncHandler, makeTicketId } = require('../utils/helpers');

const CATEGORIES = ['civic', 'platform'];
const TYPES = {
  civic: ['dumping', 'government', 'waterbody', 'other_civic'],
  platform: ['submission', 'credit', 'bug', 'other_platform'],
};
// The form says "critical"; the model calls the top level "urgent".
const PRIORITIES = { low: 'low', medium: 'medium', high: 'high', critical: 'urgent', urgent: 'urgent' };

/** Ticket id that no other report or submission already uses. */
const uniqueTicketId = async () => {
  for (let i = 0; i < 5; i += 1) {
    const id = makeTicketId('TKT');
    // eslint-disable-next-line no-await-in-loop
    const taken = (await Report.exists({ ticketId: id })) || (await Submission.exists({ ticketId: id }));
    if (!taken) return id;
  }
  return `TKT-${Date.now()}`;
};

// @desc    Raise a helpdesk ticket
// @route   POST /api/reports  (multipart: category, type, message, priority?, image?)
// @access  Private
exports.createReport = asyncHandler(async (req, res) => {
  const { category, type } = req.body;
  // Multipart forms send CRLF line breaks; store plain \n
  const message = (req.body.message || '').replace(/\r\n/g, '\n').trim();

  // Remove the uploaded file if the request is rejected
  const reject = async (text) => {
    if (req.file) await fs.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ success: false, message: text });
  };

  if (!CATEGORIES.includes(category) || !TYPES[category].includes(type)) {
    return reject('Please choose a valid category and issue type');
  }
  if (message.length < 10) {
    return reject('Please describe the issue in at least 10 characters');
  }

  const reportData = {
    user: req.user._id,
    category,
    type,
    message,
    priority: PRIORITIES[req.body.priority] || 'medium',
    ticketId: await uniqueTicketId(),
  };

  if (req.file) {
    try {
      reportData.image = await uploadToCloudinary(req.file.path, 'ecotrace/reports');
    } catch {
      reportData.image = `/uploads/${req.file.filename}`;
    }
  }

  const report = await Report.create(reportData);

  if (req.user.email) {
    sendTicketConfirmationEmail(req.user, report).catch((err) => console.error('📧 Email error:', err.message));
  }

  res.status(201).json({ success: true, data: report, message: 'Report submitted successfully' });
});

// @desc    My helpdesk tickets
// @route   GET /api/reports/me
// @access  Private
exports.getMyReports = asyncHandler(async (req, res) => {
  const reports = await Report.find({ user: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, count: reports.length, data: reports });
});

// @desc    Public status lookup by ticket id (used by the chatbot)
// @route   GET /api/reports/lookup/:ticketId
// @access  Public
exports.lookupTicket = asyncHandler(async (req, res) => {
  const report = await Report.findOne({ ticketId: req.params.ticketId })
    .select('ticketId status priority createdAt category type');

  if (!report) {
    return res.status(404).json({ success: false, message: 'Ticket not found' });
  }
  res.json({ success: true, data: report });
});

// @desc    One of my tickets (report or cleanup) by ticket id
// @route   GET /api/reports/ticket/:ticketId
// @access  Private
exports.getMyTicketById = asyncHandler(async (req, res) => {
  const { ticketId } = req.params;

  const report = await Report.findOne({ ticketId, user: req.user._id })
    .populate('user', 'name email profilePicture');
  if (report) {
    return res.json({ success: true, data: { ...report.toObject(), category: 'complaint', reportCategory: report.category } });
  }

  const submission = await Submission.findOne({ ticketId, user: req.user._id });
  if (submission) {
    return res.json({ success: true, data: toCleanupTicket(submission) });
  }

  res.status(404).json({ success: false, message: 'Ticket not found' });
});

/** Shape a submission like a ticket for the "My Tickets" page. */
const toCleanupTicket = (s) => ({
  ...s.toObject(),
  category: 'cleanup',
  ticketType: 'Civic Action',
  rawStatus: s.status,
  status: s.status === 'pending' ? 'open' : s.status === 'verified' ? 'resolved' : 'closed',
  message: s.description,
  image: s.photos?.[0] || null,
});

// @desc    All my tickets: helpdesk reports + cleanup submissions
// @route   GET /api/reports/all-my-tickets
// @access  Private
exports.getMyTickets = asyncHandler(async (req, res) => {
  const [reports, submissions] = await Promise.all([
    Report.find({ user: req.user._id }).sort({ createdAt: -1 }),
    Submission.find({ user: req.user._id }).sort({ createdAt: -1 }),
  ]);

  const tickets = [
    ...reports.map((r) => ({ ...r.toObject(), category: 'complaint', reportCategory: r.category, ticketType: 'Helpdesk' })),
    ...submissions.map(toCleanupTicket),
  ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json({ success: true, count: tickets.length, data: tickets });
});
