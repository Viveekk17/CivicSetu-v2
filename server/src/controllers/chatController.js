const chatService = require('../services/chatService');
const Report = require('../models/Report');
const Submission = require('../models/Submission');
const ChatMessage = require('../models/ChatMessage');
const { asyncHandler } = require('../utils/helpers');

const MAX_MESSAGE_LENGTH = 1000;

// @desc    Ask the CivicSetu assistant
// @route   POST /api/chat   body: { message }
// @access  Public (answers are personalised when logged in)
exports.handleChatMessage = asyncHandler(async (req, res) => {
  const message = (req.body.message || '').trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!message) {
    return res.status(400).json({ success: false, message: 'Please provide a message' });
  }

  const user = req.user;
  const context = {
    userState: user ? 'Authenticated' : 'Guest',
    userName: user?.name || null,
    currentCredits: user?.credits || 0,
    recentTickets: [],
    recentSubmissions: [],
  };

  if (user) {
    const [tickets, submissions] = await Promise.all([
      Report.find({ user: user._id }).sort({ createdAt: -1 }).limit(5)
        .select('ticketId status priority message isEscalated'),
      Submission.find({ user: user._id }).sort({ createdAt: -1 }).limit(3)
        .select('ticketId status creditsAwarded weight createdAt'),
    ]);

    context.recentTickets = tickets.map((t) => ({
      id: t.ticketId, status: t.status, priority: t.priority, description: t.message, isEscalated: t.isEscalated,
    }));
    context.recentSubmissions = submissions.map((s) => ({
      id: s.ticketId, status: s.status, creditsAwarded: s.creditsAwarded, weight: `${s.weight} kg`, date: s.createdAt,
    }));
  }

  const response = await chatService.getAssistantResponse(message, context);

  // Save history for logged-in users (keep only the latest 100 messages)
  if (user) {
    ChatMessage.findOneAndUpdate(
      { user: user._id },
      { $push: { messages: { $each: [{ type: 'user', text: message }, { type: 'bot', text: response }], $slice: -100 } } },
      { upsert: true }
    ).catch((err) => console.error('⚠️  Failed to save chat:', err.message));
  }

  res.json({ success: true, data: { response } });
});

// @desc    My last 30 chat messages
// @route   GET /api/chat/history
// @access  Private
exports.getChatHistory = asyncHandler(async (req, res) => {
  const history = await ChatMessage.findOne({ user: req.user._id });
  res.json({ success: true, data: history ? history.messages.slice(-30) : [] });
});
