const http = require('http');
const app = require('./src/app');
const config = require('./src/config/env');
const { connectDB, disconnectDB } = require('./src/config/db');
const { seedMongoDB } = require('./src/config/seed');

const server = http.createServer(app);

const startServer = async () => {
  // Connect to MongoDB Atlas
  const connected = await connectDB();
  if (connected) {
    await seedMongoDB();
  }

  server.listen(config.port, '0.0.0.0', () => {
    console.log(`====================================================`);
    console.log(`🚀 Production CRM Backend running on port ${config.port}`);
    console.log(`🌍 Environment: ${config.nodeEnv}`);
    console.log(`🍃 Database: ${connected ? 'MongoDB Atlas (Connected)' : 'In-Memory Mode (Pending Atlas IP Whitelist)'}`);
    console.log(`⚡ Performance optimizations: Gzip enabled, Metrics active`);
    console.log(`🛡️  Security: Helmet active, Rate Limiting active`);
    console.log(`📡 Healthcheck: http://localhost:${config.port}/health`);
    console.log(`🔌 API v1 Root: http://localhost:${config.port}/api/v1`);
    console.log(`====================================================`);
  });

  // Never sleep (self ping) + keep the free MongoDB cluster active (heartbeat write)
  if (process.env.KEEPALIVE_DISABLED !== 'true') {
    require('./src/services/keepAlive.service').startKeepAlive();
  }

  // Owner's evening team report (in-app notification + email when SMTP is set)
  if (process.env.DAILY_REPORT_DISABLED !== 'true') {
    require('./src/services/dailyReport.service').startDailyReportScheduler();
  }

  // Sends email campaigns at the time the owner scheduled them
  if (process.env.EMAIL_SCHEDULER_DISABLED !== 'true') {
    require('./src/controllers/email.controller').startEmailScheduler();
    require('./src/controllers/whatsapp.controller').startWhatsAppScheduler();
    require('./src/controllers/aiCalls.controller').startAiCallScheduler();
    require('./src/controllers/social.controller').startSocialScheduler();
    require('./src/controllers/social.controller').startSocialResults();
  }

  // Fetches new enquiries from IndiaMART / TradeIndia for companies that connected them
  if (process.env.LEAD_SOURCES_DISABLED !== 'true') {
    require('./src/controllers/leadSources.controller').startLeadSourcesPoller();
  }

  // Late payment reminders for won orders (once a day per order, from 10:00 India time)
  if (process.env.PAYMENT_REMINDERS_DISABLED !== 'true') {
    require('./src/controllers/orders.controller').startPaymentReminders();
  }

  // Refreshes the Google / Outlook calendars people connected (every 15 minutes)
  if (process.env.CALENDAR_SYNC_DISABLED !== 'true') {
    require('./src/controllers/calendar.controller').startCalendarSync();
  }

  // Follow-up, task and bell reminders on staff phones / desktops (Web Push)
  if (process.env.PUSH_DISABLED !== 'true') {
    require('./src/services/push.service').startPushScheduler();
  }
};

// Graceful shutdown handling
const handleGracefulShutdown = async (signal) => {
  try { require('./src/repositories/dataStore').saveSnapshot.flush(); } catch {}
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  await disconnectDB();
  server.close(() => {
    console.log('HTTP server closed cleanly. Process exiting.');
    process.exit(0);
  });

  // Force close if graceful termination hangs
  setTimeout(() => {
    console.error('Forcing shutdown after 10s timeout.');
    process.exit(1);
  }, 10000).unref();
};

process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));

// Handle uncaught errors gracefully without crashing the whole process
process.on('uncaughtException', (err) => {
  console.error('[CRITICAL] Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[CRITICAL] Unhandled Rejection at:', promise, 'reason:', reason);
});

startServer();

// Restart timestamp: 1792012021111