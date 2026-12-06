/**
 * "What's new" release notes, newest first.
 *
 * Add one entry in the same change that puts a feature live. Users who log in within POPUP_DAYS of `date` see it
 * once in a popup (the server remembers who saw what); it always stays listed in Help & Support → What's new.
 * Small or basic improvements use popup: false, so they are only listed and never interrupt anyone. Plain English only.
 *
 *   id      unique, lower-case letters, numbers and dashes (never reuse or change it)
 *   date    YYYY-MM-DD, the day it went live
 *   roles   who sees it: ['owner'], ['staff'] or ['owner', 'staff']
 *   tab     optional: the section it belongs to (also hides the note from staff who cannot open that section)
 *   cta     optional button text that opens `tab`
 *   points  short bullet points; or { owner: [...], staff: [...] } when owners and staff get different text
 *   popup   optional: false = list it in What's new only, no popup
 */
export const RELEASES = [
  {
    id: 'google-calendar-instant-sync',
    date: '2026-12-06',
    roles: ['owner', 'staff'],
    tab: 'calendar',
    popup: false,
    title: 'Google Calendar updates within seconds',
    summary: 'With “Sign in with Google”, events you add, move or delete in Google Calendar show on the CRM calendar within a few seconds. Connecting is now one step: Sign in with Google.',
  },
  {
    id: 'live-exchange-rates',
    date: '2026-12-03',
    roles: ['owner', 'staff'],
    tab: 'shipping',
    cta: 'Open the price calculator',
    title: 'Live exchange rates in the price calculator',
    summary: 'The calculator now uses the live market rate (like Google’s currency converter), refreshed every few minutes.',
    points: [
      'Next to the rate you see when it was taken, e.g. “live market rate, 4:30 pm”.',
      'You can still type your own rate; “use live rate” brings the market rate back.',
    ],
  },
  {
    id: 'calendar-google-sync',
    date: '2026-12-02',
    roles: ['owner', 'staff'],
    tab: 'calendar',
    cta: 'Open Calendar',
    title: 'New: Calendar, with Google Calendar sync',
    summary: 'All your tasks, follow-ups, lead calls and meetings in one calendar, by day, week or month.',
    points: {
      owner: [
        'See the whole team in one calendar, each person in their own colour, or pick one person.',
        'Add meetings, visits or leave with “+ Add entry”, also on a staff member’s calendar.',
        'Sign in with Google to see your Google Calendar here and send your CRM work to Google, so your phone reminds you.',
      ],
      staff: [
        'Your tasks, follow-ups and lead calls show on your own calendar. Other staff cannot see it.',
        'Add meetings or visits with “+ Add entry”.',
        'Sign in with Google to see your Google Calendar here and send your CRM work to Google, so your phone reminds you.',
      ],
    },
  },
  {
    id: 'phone-reminders',
    date: '2026-11-29',
    roles: ['owner', 'staff'],
    title: 'Reminders on your phone',
    summary: 'Get a notification on your phone or computer when a follow-up or task is due, even when the CRM is closed.',
    points: [
      'Open the bell at the top and switch on “Phone notifications”.',
      'On a phone, add the CRM to your home screen for the best results.',
    ],
  },
];

const dayOf = (iso) => (iso ? String(iso).slice(0, 10) : '');

/** The notes this person may see (role and section access), newest first. */
export const releasesFor = ({ isOwner, canSee = () => true }) =>
  RELEASES.filter((r) => r.roles.includes(isOwner ? 'owner' : 'staff') && (!r.tab || canSee(r.tab)));

/** Bullet points for this person. */
export const pointsFor = (r, isOwner) => (Array.isArray(r.points) ? r.points : (r.points && (isOwner ? r.points.owner : r.points.staff)) || []);

/** A note pops up only during its first POPUP_DAYS days (release day included); later it is only listed. */
export const POPUP_DAYS = 3;
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const daysFrom = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

/** Notes to show in the popup: not seen yet, meant for a popup, still recent, and released on or after the day the person joined. */
export const unseenReleases = ({ isOwner, canSee, seen = [], joinedAt, today = localToday() }) => {
  const joined = dayOf(joinedAt);
  const seenSet = new Set(seen);
  return releasesFor({ isOwner, canSee }).filter((r) => !seenSet.has(r.id)
    && r.popup !== false
    && daysFrom(r.date, today) < POPUP_DAYS
    && (!joined || r.date >= joined));
};
