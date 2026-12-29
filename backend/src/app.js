const express = require('express');
const STARTED_AT = new Date().toISOString();
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');

const config = require('./config/env');
const apiRoutes = require('./routes');
const { notFoundHandler, errorHandler } = require('./middlewares/error.middleware');
const { apiLimiter, apiIpLimiter } = require('./middlewares/rateLimiter.middleware');
const { responseTimeMiddleware } = require('./middlewares/responseTime.middleware');
const ApiResponse = require('./utils/apiResponse');

const app = express();

// Render / Vercel put a proxy in front of us: use the real client IP for rate limiting
app.set('trust proxy', 1);

// Security HTTP headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// Compression middleware (Gzip / Brotli) for maximum throughput
app.use(
  compression({
    level: 6, // optimal CPU vs compression balance
    threshold: 1024, // only compress responses > 1KB
  })
);

// High-precision latency tracking
app.use(responseTimeMiddleware);

// CORS configuration - dynamic origin reflection to support credentials
// Only our own web apps may call the API from a browser.
// Add more domains with CORS_ORIGIN as a comma-separated list (e.g. "https://crm.mycompany.com").
// A value of "*" is ignored on purpose: allowing every website is not safe with logged-in users.
const DEFAULT_ORIGINS = [
  'https://crm-amber-nine.vercel.app',
  'https://crm-b2g7.vercel.app',
  // Own domain (Travel & Trade): the CRM and the Super Admin
  'https://crm.travel-trade.co.in',
  'https://admin.travel-trade.co.in',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
];
const configuredOrigins = String(config.corsOrigin || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);
const allowedOrigins = new Set([...DEFAULT_ORIGINS, ...configuredOrigins.filter((o) => o !== '*')]);
const isAllowedOrigin = (origin) =>
  !origin || // server-to-server, curl, mobile apps
  allowedOrigins.has(origin);

app.use(
  cors({
    origin: (origin, callback) => {
      callback(null, isAllowedOrigin(origin));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  })
);

// Social Media pictures (up to 4 MB) need a larger body than other requests
app.use('/api/v1/social/media', express.json({ limit: '6mb' }));

// Request body parsers with payload size limits to avoid memory bloat
// Meta signs its WhatsApp webhooks over the raw body, so keep a copy of it for those requests only
app.use(express.json({
  limit: '2mb',
  verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/api/v1/whatsapp/webhook/')) req.rawBody = Buffer.from(buf); },
}));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use('/api', require('./middlewares/bodyLimits.middleware').limitBodySizes);

// Request logging (dev mode)
if (config.nodeEnv === 'development') {
  app.use(morgan('dev'));
}

// Uploaded profile photos: public, cached for a year, served before the rate limiter
// (a page with many staff photos must not use up the API request budget).
app.get('/api/v1/avatars/:id', require('./controllers/avatar.controller').getAvatar);
// Pictures inside marketing emails: loaded by Gmail/Outlook image proxies, so also public and outside the limiter
app.get('/api/v1/email/images/:id', require('./controllers/email.controller').getImage);

// WhatsApp: Meta's webhook (status updates and buyers' replies) and template pictures are public,
// outside the limiter (Meta may send many updates at once)
{
  const wa = require('./controllers/whatsapp.controller');
  app.get('/api/v1/whatsapp/webhook/:key', wa.verifyWebhook);
  app.post('/api/v1/whatsapp/webhook/:key', (req, res, next) => Promise.resolve(wa.receiveWebhook(req, res)).catch(next));
  app.get('/api/v1/whatsapp/media/:id', wa.getMedia);
}
// Social Media: post pictures (Facebook / Instagram download them) and the Facebook login return page are public
{
  const sm = require('./controllers/social.controller');
  app.get('/api/v1/social/media/:id', sm.getMedia);
  app.get('/api/v1/social/oauth/callback', (req, res, next) => Promise.resolve(sm.oauthCallback(req, res)).catch(next));
}
// Lead Sources: the company's private links where other tools (website forms, Pabbly, Zapier, IndiaMART Push...)
// send new enquiries. Public (the link itself is the secret), with its own per-link limit inside the controller.
{
  const ls = require('./controllers/leadSources.controller');
  app.post('/api/v1/lead-sources/in/:key', (req, res, next) => Promise.resolve(ls.receiveWebhook(req, res)).catch(next));
  app.post('/api/v1/lead-sources/push/indiamart/:key', (req, res, next) => Promise.resolve(ls.receiveIndiaMartPush(req, res)).catch(next));
  app.get(['/api/v1/lead-sources/in/:key', '/api/v1/lead-sources/push/indiamart/:key'], (req, res) => res.json({ success: true, message: 'This link accepts new leads by POST.' }));
}
// Quotation / Proforma PDF share link: the buyer opens it from WhatsApp or email without logging in
app.get('/api/v1/documents/share/:token', (req, res, next) => Promise.resolve(require('./controllers/documents.controller').sharedPdf(req, res)).catch(next));

// Global API rate limiting
app.use('/api', apiIpLimiter, apiLimiter);

// System root healthcheck
app.get('/health', (req, res) => {
  const { isDbConnected } = require('./config/db');
  return ApiResponse.success(
    res,
    {
      status: 'UP',
      uptime: `${Math.floor(process.uptime())}s`,
      timestamp: new Date().toISOString(),
      environment: config.nodeEnv,
      database: isDbConnected() ? 'MongoDB Atlas (Connected)' : 'In-Memory (Awaiting Atlas IP Whitelist)',
    },
    'CRM Backend Service is running optimally'
  );
});

// Mount API v1 routes
// Public: which code version is running (Render sets RENDER_GIT_COMMIT), to check a deploy went live
app.get('/api/v1/version', (req, res) => res.json({ success: true, data: { commit: String(process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || 'local', started_at: STARTED_AT } }));
app.use('/api/v1', apiRoutes);

// 404 & Centralized Error handling
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
