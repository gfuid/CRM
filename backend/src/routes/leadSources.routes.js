const express = require('express');
const router = express.Router();
const ls = require('../controllers/leadSources.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const asyncHandler = require('../utils/asyncHandler');

// Public: the company's private links (any tool's webhook, IndiaMART Push) are mounted in app.js.

router.use(authenticate, ls.requireOwner);

router.get('/', asyncHandler(ls.getStatus));
router.get('/report', asyncHandler(ls.report));
router.put('/assign', asyncHandler(ls.saveAssign));
router.post('/webhook/rotate', asyncHandler(ls.rotateWebhook));
router.post('/webhook/test', asyncHandler(ls.sendTestLead));
router.put('/:provider', asyncHandler(ls.saveProvider));
router.post('/:provider/check', asyncHandler(ls.testProvider));
router.post('/:provider/disconnect', asyncHandler(ls.disconnectProvider));

module.exports = router;
