/**
 * "What's new" release notes, newest first.
 *
 * Add one entry in the same change that puts a feature live. Every user who signed up before `date` sees it
 * once in a popup after their next login (the server remembers who saw what), and it stays listed in
 * Help & Support → What's new. Plain English only.
 *
 *   id      unique, lower-case letters, numbers and dashes (never reuse or change it)
 *   date    YYYY-MM-DD, the day it went live
 *   roles   who sees it: ['owner'], ['staff'] or ['owner', 'staff']
 *   tab     optional: the section it belongs to (also hides the note from staff who cannot open that section)
 *   cta     optional button text that opens `tab`
 *   points  short bullet points; or { owner: [...], staff: [...] } when owners and staff get different text
 */
export const RELEASES = [
  {
    id: 'google-calendar-instant-sync',
    date: '2026-12-06',
    roles: ['owner', 'staff'],
    tab: 'calendar',
    cta: 'Open Calendar',
    title: 'Google Calendar changes now appear within seconds',
    summary: 'If you connected with “Sign in with Google”, an event you add, move or delete in Google Calendar now shows on the CRM calendar within a few seconds, without refreshing the page.',
    points: [
      'Google tells the CRM as soon as your calendar changes, and an open Calendar page updates by itself.',
      'Entries your teammates add in the CRM also appear on your open Calendar page straight away.',
    ],
  },
  {
    id: 'google-calendar-faster-sync',
    date: '2026-12-06',
    roles: ['owner', 'staff'],
    tab: 'calendar',
    cta: 'Open Calendar',
    title: 'Google Calendar events now show up faster',
    summary: 'If you connected with “Sign in with Google”, events you add in Google Calendar now appear in the CRM calendar when you open it.',
    points: [
      'The CRM reads your Google Calendar again each time you open Calendar (and every 5 minutes in the background).',
      'Coming back to the CRM tab after adding an event in Google refreshes the calendar by itself.',
    ],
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

/** Notes to show in the popup: not seen yet, and released on or after the day the person joined. */
export const unseenReleases = ({ isOwner, canSee, seen = [], joinedAt }) => {
  const joined = dayOf(joinedAt);
  const seenSet = new Set(seen);
  return releasesFor({ isOwner, canSee }).filter((r) => !seenSet.has(r.id) && (!joined || r.date >= joined));
};
