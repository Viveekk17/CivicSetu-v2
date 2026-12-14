const Tree = require('../models/Tree');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const TreeRedemption = require('../models/TreeRedemption');
const { asyncHandler } = require('../utils/helpers');

// Categories that plant real trees (tracked as TreeRedemption requests)
const TREE_CATEGORIES = ['trees', 'bundles'];
// Categories that go into the user's bag to be "used" later
const INVENTORY_CATEGORIES = ['transport', 'utilities', 'goodies'];

/** "Nature Trio (3 Trees)" → 3 ; single sapling → 1 */
const treeCountFor = (item) => {
  if (item.category !== 'bundles') return 1;
  const match = item.name.match(/(\d+)\s*Trees?/i);
  return match ? parseInt(match[1], 10) : 10;
};

// @desc    Reward store items
// @route   GET /api/trees?category=
// @access  Public
exports.getTrees = asyncHandler(async (req, res) => {
  const query = req.query.category ? { category: req.query.category } : {};
  const trees = await Tree.find(query).sort({ cost: 1 });
  res.json({ success: true, count: trees.length, data: trees });
});

// @desc    One store item
// @route   GET /api/trees/:id
// @access  Public
exports.getTree = asyncHandler(async (req, res) => {
  const tree = await Tree.findById(req.params.id);
  if (!tree) {
    return res.status(404).json({ success: false, message: 'Item not found' });
  }
  res.json({ success: true, data: tree });
});

// @desc    Spend credits on a store item
// @route   POST /api/trees/:id/redeem
// @access  Private
exports.redeemTree = asyncHandler(async (req, res) => {
  const item = await Tree.findById(req.params.id);
  if (!item) {
    return res.status(404).json({ success: false, message: 'Item not found' });
  }
  if (!item.available) {
    return res.status(400).json({ success: false, message: 'This item is currently unavailable' });
  }

  const isTree = TREE_CATEGORIES.includes(item.category);
  const goesToBag = INVENTORY_CATEGORIES.includes(item.category);

  // Deduct credits in ONE atomic update that only matches if the balance is
  // high enough. Two quick clicks can therefore never spend the same credits twice.
  const update = { $inc: { credits: -item.cost } };
  if (goesToBag) {
    update.$push = { inventory: { itemId: item._id, name: item.name, category: item.category } };
  }
  const user = await User.findOneAndUpdate(
    { _id: req.user._id, credits: { $gte: item.cost } },
    update,
    { new: true }
  );

  if (!user) {
    return res.status(400).json({
      success: false,
      message: `Insufficient credits. You need ${item.cost} credits but only have ${req.user.credits}`,
    });
  }

  const treesRequested = isTree ? treeCountFor(item) : 0;

  if (isTree) {
    // Trees are planted by an NGO — the admin moves this request through its stages
    await TreeRedemption.create({
      user: user._id,
      itemName: item.name,
      treesRequested,
      creditsSpent: item.cost,
      status: 'pending',
      statusHistory: [{ status: 'pending', updatedBy: user._id, notes: 'Redemption request created' }],
    });
  }

  await Transaction.create({
    user: user._id,
    type: 'redeemed',
    amount: item.cost,
    description: `Redeemed ${item.name}`,
    metadata: { treeId: item._id, treeName: item.name, category: item.category, treesRequested },
  });

  res.json({
    success: true,
    message: isTree
      ? `Successfully redeemed ${item.name}! Your tree planting request is pending admin approval.`
      : `Successfully redeemed ${item.name}!`,
    data: {
      tree: item,
      newBalance: user.credits,
      creditsSpent: item.cost,
      treesRequested,
      redemptionStatus: isTree ? 'pending' : null,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        credits: user.credits,
        role: user.role,
        impact: user.impact,
        profilePicture: user.profilePicture,
      },
    },
  });
});

// @desc    Items in my bag
// @route   GET /api/trees/inventory
// @access  Private
exports.getInventory = asyncHandler(async (req, res) => {
  res.json({ success: true, count: req.user.inventory.length, data: req.user.inventory });
});

// @desc    Use (consume) an item from my bag
// @route   POST /api/trees/inventory/:itemId/use
// @access  Private
exports.useItem = asyncHandler(async (req, res) => {
  const user = req.user;
  const item = user.inventory.id(req.params.itemId);
  if (!item) {
    return res.status(404).json({ success: false, message: 'Item not found in inventory' });
  }

  await Transaction.create({
    user: user._id,
    type: 'redeemed',
    amount: 0,
    description: `Used ${item.name}`,
    metadata: { treeId: item.itemId, treeName: item.name, category: item.category, action: 'used' },
  });

  user.inventory.pull(item._id);
  await user.save();

  res.json({ success: true, message: `Successfully used ${item.name}`, data: user.inventory });
});

// @desc    My tree-planting requests
// @route   GET /api/trees/my-redemptions
// @access  Private
exports.getMyRedemptions = asyncHandler(async (req, res) => {
  const redemptions = await TreeRedemption.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
  res.json({ success: true, count: redemptions.length, data: redemptions });
});
