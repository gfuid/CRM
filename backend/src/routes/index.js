const express = require('express');
const router = express.Router();

const authRoutes = require('./auth.routes');
const adminRoutes = require('./admin.routes');
const analyticsRoutes = require('./analytics.routes');
const leadsRoutes = require('./leads.routes');
const tasksRoutes = require('./tasks.routes');
const activityRoutes = require('./activity.routes');
const outreachRoutes = require('./outreach.routes');
const myDaysRoutes = require('./myDays.routes');
const followUpRoutes = require('./followUp.routes');
const notificationsRoutes = require('./notifications.routes');
const docsRoutes = require('./docs.routes');
const emailRoutes = require('./email.routes');
const remindersRoutes = require('./reminders.routes');

// Mount routes with clean v1 namespace
router.use('/auth', authRoutes);
router.use('/admin', adminRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/leads', leadsRoutes);
router.use('/tasks', tasksRoutes);
router.use('/activity', activityRoutes);
router.use('/outreach', outreachRoutes);
router.use('/mydays', myDaysRoutes);
router.use('/followup', followUpRoutes);
router.use('/notifications', notificationsRoutes);
router.use('/email', emailRoutes);
router.use('/reminders', remindersRoutes);
router.use('/support', require('./support.routes'));
router.use('/shipping', require('./shipping.routes'));
router.use('/whatsapp', require('./whatsapp.routes'));
router.use('/ai-calls', require('./aiCalls.routes'));
router.use('/social', require('./social.routes'));
router.use('/documents', require('./documents.routes'));
router.use('/push', require('./push.routes'));
router.use('/calendar', require('./calendar.routes'));
router.use('/lead-sources', require('./leadSources.routes'));
router.use('/orders', require('./orders.routes'));
router.use('/avatars', require('./avatar.routes'));
router.use('/docs', docsRoutes);

module.exports = router;
