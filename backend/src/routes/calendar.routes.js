const express = require('express');
const router = express.Router();
const cal = require('../controllers/calendar.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { enforceStorageQuota } = require('../utils/usage');
const asyncHandler = require('../utils/asyncHandler');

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

module.exports = router;
