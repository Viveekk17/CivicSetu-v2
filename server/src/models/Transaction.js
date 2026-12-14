const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  type: {
    type: String,
    enum: ['earned', 'redeemed'],
    required: true
  },
  amount: {
    type: Number,
    required: true
  },
  description: {
    type: String,
    required: true
  },
  metadata: {
    submissionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Submission'
    },
    treeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tree'
    },
    ticketId: String,
    treeName: String,
    category: String,
    treesRequested: Number,
    action: String // e.g. 'used' when an inventory item is consumed
  }
}, {
  timestamps: true
});

// Index for user transactions
transactionSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('Transaction', transactionSchema);
