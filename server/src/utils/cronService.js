const cron = require('node-cron');
const Report = require('../models/Report');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Escalate helpdesk tickets that stayed open/in-progress for more than 24 hours.
 * Exported separately so it can be tested or run by hand.
 */
const escalateDelayedTickets = async () => {
  const result = await Report.updateMany(
    {
      status: { $in: ['open', 'in-progress'] },
      createdAt: { $lt: new Date(Date.now() - DAY_MS) },
      isEscalated: { $ne: true },
    },
    { $set: { status: 'escalated', isEscalated: true, escalatedAt: new Date(), priority: 'urgent' } }
  );
  if (result.modifiedCount > 0) {
    console.log(`🚨 Escalated ${result.modifiedCount} ticket(s) past the 24h SLA`);
  }
};

/** Start background jobs (called once when the server starts). */
const initCronJobs = () => {
  // "0 * * * *" = at minute 0 of every hour
  cron.schedule('0 * * * *', () => {
    escalateDelayedTickets().catch((err) => console.error('❌ Cron error:', err.message));
  });
  console.log('🕒 Background jobs scheduled (hourly SLA escalation)');
};

module.exports = { initCronJobs, escalateDelayedTickets };
