const express = require('express');
const router = express.Router();
const cal = require('../controllers/calendar.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { enforceStorageQuota } = require('../utils/usage');
const asyncHandler = require('../utils/asyncHandler');

// Public: Google sends the person back here after "Allow" (checked with a signed state)
router.get('/google/callback', asyncHandler(cal.googleCallback));
// Public: Google's "this calendar changed" notice (checked with the channel's secret token)
router.post('/google/notify', cal.googleNotify);

router.use(authenticate);
router.use(cal.requireCompany);

router.get('/', asyncHandler(cal.getCalendar));
// Open Calendar pages listen here and load again when something changes
router.get('/live', cal.liveCalendar);
router.post('/events', enforceStorageQuota, asyncHandler(cal.createEvent));
router.put('/events/:id', enforceStorageQuota, asyncHandler(cal.updateEvent));
router.delete('/events/:id', asyncHandler(cal.deleteEvent));

// The logged-in person's own Google / Outlook calendar (secret iCal address)
router.get('/feed', asyncHandler(cal.getFeed));
router.post('/feed', asyncHandler(cal.connectFeed));
router.post('/feed/sync', asyncHandler(cal.syncNow));
router.delete('/feed', asyncHandler(cal.disconnectFeed));
router.put('/feed/settings', asyncHandler(cal.updateFeedSettings));
router.get('/feed/calendars', asyncHandler(cal.getGoogleCalendars));
router.put('/feed/calendars', asyncHandler(cal.setGoogleCalendars));

// Two-way: Sign in with Google
router.post('/google/start', asyncHandler(cal.startGoogle));

module.exports = router;
