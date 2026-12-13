const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { authLimiter, authIpLimiter } = require('../middlewares/rateLimiter.middleware');
const asyncHandler = require('../utils/asyncHandler');

router.post('/login', authIpLimiter, authLimiter, asyncHandler(authController.login));
router.post('/register', authIpLimiter, authLimiter, asyncHandler(authController.register));
router.post('/admin-login', authIpLimiter, authLimiter, asyncHandler(authController.adminLogin));
router.get('/me', authenticate, asyncHandler(authController.getProfile));
router.post('/verify-email', authenticate, authLimiter, asyncHandler(authController.verifyEmail));
router.post('/verify-email/resend', authenticate, asyncHandler(authController.resendVerifyEmail));
router.post('/forgot-password', authIpLimiter, authLimiter, asyncHandler(authController.forgotPassword));
router.post('/reset-password', authIpLimiter, authLimiter, asyncHandler(authController.resetPassword));
router.patch('/profile', authenticate, asyncHandler(authController.updateProfile));

module.exports = router;
