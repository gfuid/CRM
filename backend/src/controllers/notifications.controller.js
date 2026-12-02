const ApiResponse = require('../utils/apiResponse');
const { dataStore, dbSync } = require('../repositories/dataStore');
const { isOwnerUser } = require('../utils/access');

const joinedAt = (user) => {
  const stored = (dataStore.users || []).find((u) => u.id === user.id);
  const t = Date.parse((stored && stored.created_at) || user.created_at || '');
  return Number.isFinite(t) ? t : 0;
};

const isVisibleToUser = (notification, user) => {
  if (notification.target_user_id === user.id) return true;
  const broadcast = notification.target === 'all' || (notification.target === 'all_owners' && isOwnerUser(user));
  if (!broadcast) return false;
  // A company that joined later does not see announcements sent before it existed
  const sent = Date.parse(notification.created_at || '');
  return !Number.isFinite(sent) || sent >= joinedAt(user);
};

/** What a user receives: never the list of other people who read it. */
const forUser = (n, user) => {
  const { read_by: readBy, ...rest } = n;
  return { ...rest, is_read: Array.isArray(readBy) && readBy.includes(user.id) };
};

/**
 * Get active notifications for current user / owner
 */
const getUserNotifications = async (req, res) => {
  const user = req.user;

  const allNotifs = dataStore.notifications || [];

  // Filter relevant notifications
  const userNotifs = allNotifs
    .filter((notification) => isVisibleToUser(notification, user))
    .map((n) => forUser(n, user));

  return ApiResponse.success(res, userNotifs, 'Notifications retrieved successfully');
};

/**
 * Mark notification as read
 */
const markAsRead = async (req, res) => {
  const { id } = req.params;
  const user = req.user;

  const notif = (dataStore.notifications || []).find((n) => n.id === id);
  if (!notif) {
    return ApiResponse.error(res, 'Notification not found', 404);
  }
  if (!isVisibleToUser(notif, user)) {
    return ApiResponse.error(res, 'Notification not found', 404);
  }

  if (!Array.isArray(notif.read_by)) {
    notif.read_by = [];
  }
  if (!notif.read_by.includes(user.id)) {
    notif.read_by.push(user.id);
    dbSync.saveNotification(notif);
  }

  return ApiResponse.success(res, forUser(notif, user), 'Notification marked as read');
};

/**
 * Mark all notifications as read for current user
 */
const markAllAsRead = async (req, res) => {
  const user = req.user;
  const allNotifs = dataStore.notifications || [];

  allNotifs.forEach((n) => {
    if (!isVisibleToUser(n, user)) return;
    if (!Array.isArray(n.read_by)) n.read_by = [];
    if (!n.read_by.includes(user.id)) {
      n.read_by.push(user.id);
      dbSync.saveNotification(n);
    }
  });

  return ApiResponse.success(res, null, 'All notifications marked as read');
};

/* ------------------------------------------------------------------ */
/* "What's new" release notes (the notes themselves ship with the app:  */
/* frontend/src/data/releases.js). The server only remembers which      */
/* ones each person has seen, so the popup shows once on every device.  */
/* ------------------------------------------------------------------ */

const RELEASE_ID = /^[a-z0-9][a-z0-9-]{1,79}$/;
const MAX_SEEN = 200;

/** GET /notifications/releases -> { seen: [ids], joined_at } */
const getReleaseState = async (req, res) => {
  const stored = (dataStore.users || []).find((u) => u.id === req.user.id);
  const seen = stored && Array.isArray(stored.releases_seen) ? stored.releases_seen : [];
  const joined = joinedAt(req.user);
  return ApiResponse.success(res, { seen, joined_at: joined ? new Date(joined).toISOString() : null }, 'Release notes state');
};

/** POST /notifications/releases/seen { ids: [...] } */
const markReleasesSeen = async (req, res) => {
  const raw = req.body && (Array.isArray(req.body.ids) ? req.body.ids : [req.body.id]);
  const ids = (raw || []).filter((x) => typeof x === 'string' && RELEASE_ID.test(x)).slice(0, 20);
  if (!ids.length) return ApiResponse.error(res, 'Nothing to mark as seen', 400);
  const stored = (dataStore.users || []).find((u) => u.id === req.user.id);
  if (!stored) return ApiResponse.error(res, 'User not found', 404);
  const seen = new Set(Array.isArray(stored.releases_seen) ? stored.releases_seen : []);
  ids.forEach((id) => seen.add(id));
  stored.releases_seen = [...seen].slice(-MAX_SEEN);
  dbSync.saveUser(stored);
  return ApiResponse.success(res, { seen: stored.releases_seen }, 'Saved');
};

module.exports = {
  getUserNotifications,
  markAsRead,
  markAllAsRead,
  getReleaseState,
  markReleasesSeen,
};
