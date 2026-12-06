const User = require('../models/User');
const { validatePasswordPolicy, normalizeEmail } = require('./authController');
const generateToken = require('../utils/generateToken');

// @desc    Update user profile
// @route   PUT /api/user/profile
// @access  Private
const updateProfile = async (req, res) => {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const userId = req.user._id || req.user.id;
        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        if ((body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 120)) ||
            (body.email !== undefined && (typeof body.email !== 'string' || body.email.trim().length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())))) {
            return res.status(400).json({ success: false, message: 'Invalid name or email address.' });
        }
        for (const [key, maxLen] of [['mobile', 30], ['place', 120], ['careerStage', 100], ['desiredRole', 120], ['skills', 1000], ['experience', 100]]) {
            if (body[key] !== undefined && (typeof body[key] !== 'string' || body[key].length > maxLen)) {
                return res.status(400).json({ success: false, message: `Invalid ${key} field.` });
            }
        }
        if (body.name && body.name.trim()) {
            user.name = body.name.trim();
        }
        if (body.email) {
            const normalized = normalizeEmail(body.email);
            if (normalized !== user.email) {
                const existing = await User.findOne({ email: normalized });
                if (existing) {
                    return res.status(400).json({ success: false, message: 'Email is already in use by another account' });
                }
                user.email = normalized;
                user.isVerified = false; // Require re-verification on email change
            }
        }
        if (body.mobile !== undefined) user.mobile = body.mobile.trim();
        if (body.place !== undefined) user.place = body.place.trim();
        if (body.careerStage !== undefined) user.careerStage = body.careerStage.trim();
        if (body.desiredRole !== undefined) user.desiredRole = body.desiredRole.trim();
        if (body.skills !== undefined) user.skills = body.skills.trim();
        if (body.experience !== undefined) user.experience = body.experience.trim();

        const updatedUser = await user.save();
        res.status(200).json({
            success: true,
            user: {
                id: updatedUser._id,
                name: updatedUser.name,
                email: updatedUser.email,
                place: updatedUser.place || '',
                desiredRole: updatedUser.desiredRole || '',
                isVerified: updatedUser.isVerified === true,
                settings: updatedUser.settings
            }
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(400).json({ success: false, message: 'Email is already in use' });
        }
        if (process.env.NODE_ENV !== 'test') console.error('Update profile error:', error.message);
        res.status(500).json({ success: false, message: 'Server error during profile update' });
    }
};

// @desc    Update user password
// @route   PUT /api/user/password
// @access  Private
const updatePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body || {};
        
        if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string' || !newPassword) {
            return res.status(400).json({ success: false, message: 'Please provide valid password fields' });
        }

        const passwordPolicy = validatePasswordPolicy(newPassword);
        if (!passwordPolicy.valid) {
            return res.status(400).json({ success: false, message: passwordPolicy.message });
        }

        const userId = req.user._id || req.user.id;
        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        const isMatch = await user.matchPassword(currentPassword);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'Incorrect current password', error: 'Incorrect current password' });
        }

        user.password = newPassword;
        user.passwordChangedAt = new Date();
        user.tokenVersion = (user.tokenVersion || 0) + 1; // Increment version to invalidate previous session tokens
        await user.save(); // pre-save hook handles bcrypt hashing

        const token = generateToken(user._id, user.name, user.tokenVersion);
        res.status(200).json({ success: true, message: 'Password updated successfully', token });
    } catch (error) {
        if (process.env.NODE_ENV !== 'test') console.error('Update password error:', error.message);
        res.status(500).json({ success: false, message: 'Server error during password update' });
    }
};

// @desc    Update AI settings
// @route   PUT /api/user/settings/ai
// @access  Private
const updateAiSettings = async (req, res) => {
    try {
        const userId = req.user._id || req.user.id;
        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        if (!user.settings) {
            user.settings = { ai: {}, notifications: {} };
        }
        if (!user.settings.ai) {
            user.settings.ai = {};
        }

        const { coverTone, atsKeywords, autoSuggest, showConfidence, strictAts } = req.body || {};
        if (coverTone !== undefined) {
            if (!['professional', 'formal', 'startup', 'creative'].includes(coverTone)) {
                return res.status(400).json({ success: false, message: 'Invalid coverTone setting.' });
            }
            user.settings.ai.coverTone = coverTone;
        }
        if (atsKeywords !== undefined) {
            if (!['balanced', 'aggressive', 'conservative'].includes(atsKeywords)) {
                return res.status(400).json({ success: false, message: 'Invalid atsKeywords setting.' });
            }
            user.settings.ai.atsKeywords = atsKeywords;
        }
        for (const [k, v] of [['autoSuggest', autoSuggest], ['showConfidence', showConfidence], ['strictAts', strictAts]]) {
            if (v !== undefined) {
                if (typeof v !== 'boolean') {
                    return res.status(400).json({ success: false, message: `Setting ${k} must be a boolean.` });
                }
                user.settings.ai[k] = v;
            }
        }
        
        const updatedUser = await user.save();
        res.status(200).json({ success: true, settings: updatedUser.settings });
    } catch (error) {
        console.error('Update AI settings error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
};

// @desc    Update notification settings
// @route   PUT /api/user/settings/notifications
// @access  Private
const updateNotificationSettings = async (req, res) => {
    try {
        const userId = req.user._id || req.user.id;
        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        if (!user.settings) {
            user.settings = { ai: {}, notifications: {} };
        }
        if (!user.settings.notifications) {
            user.settings.notifications = {};
        }

        const { atsComplete, matchAlerts, coverReady, weeklyDigest } = req.body || {};
        for (const [k, v] of [['atsComplete', atsComplete], ['matchAlerts', matchAlerts], ['coverReady', coverReady], ['weeklyDigest', weeklyDigest]]) {
            if (v !== undefined) {
                if (typeof v !== 'boolean') {
                    return res.status(400).json({ success: false, message: `Setting ${k} must be a boolean.` });
                }
                user.settings.notifications[k] = v;
            }
        }
        
        const updatedUser = await user.save();
        res.status(200).json({ success: true, settings: updatedUser.settings });
    } catch (error) {
        console.error('Update notification settings error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
};

module.exports = {
    updateProfile,
    updatePassword,
    updateAiSettings,
    updateNotificationSettings
};
