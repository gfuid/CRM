const express = require('express');
const router = express.Router();
const c = require('../controllers/orders.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const asyncHandler = require('../utils/asyncHandler');

router.use(authenticate);

router.get('/summary', asyncHandler(c.summary));
router.get('/:leadId', asyncHandler(c.getOrder));
router.put('/:leadId', asyncHandler(c.saveOrder));
router.post('/:leadId/payments', asyncHandler(c.addPayment));
router.delete('/:leadId/payments/:paymentId', asyncHandler(c.deletePayment));

module.exports = router;
