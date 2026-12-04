const express = require('express');
const router = express.Router();
const shipping = require('../controllers/shipping.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { enforceStorageQuota } = require('../utils/usage');
const asyncHandler = require('../utils/asyncHandler');

// Public: which live exchange-rate source answers right now (no customer data; cached 1 minute)
router.get('/fx/status', asyncHandler(shipping.fxStatus));

router.use(authenticate);

router.get('/', asyncHandler(shipping.listSheets));
router.get('/fx', asyncHandler(shipping.getFxRate));
router.get('/calculators', asyncHandler(require('../controllers/calculators.controller').listForUsers));
router.put('/settings', asyncHandler(shipping.saveSettings));
router.put('/sheets/:id', enforceStorageQuota, asyncHandler(shipping.saveSheet));
router.delete('/sheets/:id', asyncHandler(shipping.deleteSheet));

module.exports = router;
