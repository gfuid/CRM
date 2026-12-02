const express = require('express');
const router = express.Router();
const cal = require('../controllers/calendar.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { enforceStorageQuota } = require('../utils/usage');
const asyncHandler = require('../utils/asyncHandler');

// Public: Google sends the person back here after "Allow" (checked with a signed state)
router.get('/google/callback', asyncHandler(cal.googleCallback));

router.use(authenticate);
router.use(cal.requireCompany);

router.get('/', asyncHandler(cal.getCalendar));
router.post('/events', enforceStorageQuota, asyncHandler(cal.createEvent));
router.put('/events/:id', enforceStorageQuota, asyncHandler(cal.updateEvent));
router.delete('/events/:id', asyncHandler(cal.deleteEvent));

// The logged-in person's own Google / Outlook calendar (secret iCal address)
router.get('/feed', asyncHandler(cal.getFeed));
router.post('/feed', asyncHandler(cal.connectFeed));
router.post('/feed/sync', asyncHandler(cal.syncNow));
router.delete('/feed', asyncHandler(cal.disconnectFeed));
router.put('/feed/settings', asyncHandler(cal.updateFeedSettings));

// Two-way: Sign in with Google
router.post('/google/start', asyncHandler(cal.startGoogle));

module.exports = router;
