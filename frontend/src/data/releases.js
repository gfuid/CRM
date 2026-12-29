/**
 * "What's new" release notes, newest first.
 *
 * Add one entry in the same change that puts a feature live. It is listed in Help & Support → What's new.
 * There is no popup by default (owner, 2026-12-06: no popups). Only a note with popup: true pops up, once,
 * for people who log in within POPUP_DAYS of `date` (the server remembers who saw what). Plain English only.
 *
 *   id      unique, lower-case letters, numbers and dashes (never reuse or change it)
 *   date    YYYY-MM-DD, the day it went live
 *   roles   who sees it: ['owner'], ['staff'] or ['owner', 'staff']
 *   tab     optional: the section it belongs to (also hides the note from staff who cannot open that section)
 *   cta     optional button text that opens `tab`
 *   points  short bullet points; or { owner: [...], staff: [...] } when owners and staff get different text
 *   popup   optional: true = also show it once in a popup after login (only for a really big change)
 *   video   optional: file name of a built-in help video (public/videos/help/<video>.mp4), shown as a player in the note
 */
export const RELEASES = [
  {
    id: 'order-payment-tracker',
    date: '2026-12-29',
    roles: ['owner', 'staff'],
    tab: 'leads',
    cta: 'Open Leads',
    title: 'Order & payment tracker for won deals',
    summary: 'Open a lead marked Closed Won: a new “Order & payment” box keeps the order value, the money received and the balance still due.',
    points: [
      'Save the order value, currency, status and the date the balance is due. A proforma’s total is filled in for you.',
      'Add each payment (advance, balance) with its date; the CRM shows what is received and what is still due.',
      'A late balance sends a daily bell notification to the person handling the lead and the owner, until it is paid.',
      'Analytics shows “Payments due from buyers”: total balance per currency and the late payments.',
      'The owner and the person the lead is given to can update it; only the owner can delete a payment.',
      'New to it? Watch the short video below, or later in Help & Support → Videos.',
    ],
    video: 'order-payment',
    popup: true,
  },
  {
    id: 'lead-sources-indiamart-tradeindia-webhook',
    date: '2026-12-29',
    roles: ['owner'],
    tab: 'sources',
    cta: 'Open Lead Sources',
    title: 'Leads from IndiaMART, TradeIndia and your website, automatically',
    summary: 'New Lead Sources page: connect your B2B portals and website once, and every new enquiry becomes a lead by itself.',
    points: [
      'IndiaMART: paste your CRM key, or use the instant Push link.',
      'TradeIndia (beta): paste the API link from My Inquiry API.',
      'Website forms, Google Ads lead forms, Pabbly, Zapier and other tools: send leads to your private lead link.',
      'Each new lead gets a follow-up for today and goes to you, one team member, or staff taking turns.',
      'A buyer already in your CRM gets a new remark instead of a duplicate lead.',
      'Leads by source: see which portal brings the most leads and the most won deals.',
    ],
  },
  {
    id: 'calculator-enter-next-box',
    date: '2026-12-20',
    roles: ['owner', 'staff'],
    title: 'Enter moves to the next box in the calculator',
    summary: 'In the export price calculator, press Enter to jump to the next box, like a spreadsheet.',
    points: [
      'Enter goes to the next box and selects its number, so you can type straight over it.',
      'Shift + Enter goes back one box.',
    ],
  },
  {
    id: 'sidebar-grouped-menu',
    date: '2026-12-14',
    roles: ['owner', 'staff'],
    title: 'Shorter side menu',
    summary: 'Related pages now sit together in the side menu, so it fits on one screen.',
    points: [
      'Marketing: Email, WhatsApp, AI Calling and Social Media.',
      'Shipping & Quotes: the shipping calculator and Quotations.',
      'Follow-ups & Calendar: Follow up, My Days and Calendar.',
      'Team & Activity: Activity, Outreach and Team Review.',
      'Click a group to open or close it. The menu remembers what you left open.',
    ],
  },
  {
    id: 'themes-dark-graphite-midnight',
    date: '2026-12-14',
    roles: ['owner', 'staff'],
    title: 'New Dark look and a Midnight theme',
    summary: 'Dark mode is calmer and cleaner, and there is a new deep-blue Midnight theme.',
    points: [
      'The moon / sun button at the top steps through Light → Dark → Midnight.',
      'Or pick one in your profile → Preferences & Security → Appearance.',
      'Tables, filters, badges and pop-ups no longer show bright white patches in the dark themes.',
    ],
  },
  {
    id: 'calculator-currency-boxes-google-rate',
    date: '2026-12-13',
    roles: ['owner', 'staff'],
    tab: 'shipping',
    title: 'Price calculator: type in both currency boxes, rates match Google',
    summary: 'Both amounts in the currency rows can now be cleared and typed. Typing the lower amount sets your own rate.',
    points: [
      'Exchange rates now come from the same market rate Google shows, for example 1 USD = 92.42 INR.',
      'Small currencies such as VND are worked out through the US dollar, so 1 VND = 0.00354303 INR keeps all its digits.',
      'Typed your own rate? Press “use today’s rate” under the currency rows to go back to the live rate.',
      '“Need quote in Ton/kg” is now a simple choice: Ton or Kg.',
    ],
  },
  {
    id: 'email-password-reset-staff-invite',
    date: '2026-12-13',
    roles: ['owner', 'staff'],
    title: 'Forgot password by email, and emails for new staff',
    summary: 'Forgot your password? Press “Forgot password?” on the login page and set a new one with a 6-digit code from your email.',
    points: {
      owner: [
        'When you add a staff member, they get an email with the login link. The password is never in the email.',
        'After any password change you get a “password was changed” email, so a change you did not make never goes unnoticed.',
      ],
      staff: [
        'After any password change you get a “password was changed” email, so a change you did not make never goes unnoticed.',
      ],
    },
  },
  {
    id: 'calculator-profit-on-freight',
    date: '2026-12-13',
    roles: ['owner', 'staff'],
    tab: 'shipping',
    title: 'Export price calculator: profit on freight, small currencies, calmer colours',
    summary: 'CFR and CIF now add your profit % on the ocean freight too, the same as the CRM team’s calculator.',
    points: [
      'Rates of small currencies (for example 1 VND = 0.00353589 INR) are no longer cut to 4 decimals, so the price is exact.',
      'Softer colours: light blue boxes to type in, light green prices.',
    ],
  },
  {
    id: 'whatsapp-team-inbox-csv-filters',
    date: '2026-12-12',
    roles: ['owner', 'staff'],
    tab: 'whatsapp',
    cta: 'Open WhatsApp',
    title: 'WhatsApp: team inbox, CSV lists, lead filters, pause and cancel',
    summary: 'WhatsApp Marketing is easier to run with your team and safer to send.',
    points: {
      owner: [
        'Team inbox: tick “WhatsApp chats” on a staff member. They answer buyers on your number; you give each chat to a person and everyone adds notes.',
        'New broadcast → “Upload CSV”: number, name, company, country and product from the sheet fill the variables.',
        'New broadcast → “Lead filters”: pick countries, stages and priorities, with how many leads have WhatsApp.',
        'Pause or cancel a broadcast while it is sending. “Send the rest” goes on later.',
        'A picture template synced from WhatsApp now asks for its picture first. A broadcast cut off by a server restart goes on by itself.',
      ],
      staff: [
        'If your owner gives you “WhatsApp chats”, answer buyers in WhatsApp Chats. Take a chat so others know you are on it, and add notes for the team.',
      ],
    },
  },
  {
    id: 'google-tasks-in-calendar',
    date: '2026-12-11',
    roles: ['owner', 'staff'],
    tab: 'calendar',
    title: 'Your Google Tasks in the CRM calendar',
    summary: 'Calendar → Google Calendar connected → “Show my Google Tasks”. Google asks once for permission; then your tasks with a date show on their day.',
    points: [
      'Done tasks show as “Task done”. Tasks without a date are not shown.',
      'Untick “Google Tasks” in the same list to hide them again.',
    ],
  },
  {
    id: 'cost-sheet-live-rate',
    date: '2026-12-11',
    roles: ['owner', 'staff'],
    tab: 'shipping',
    title: 'Cost sheets now take the live exchange rate',
    summary: 'In a cost sheet, choosing another quote or local currency now loads its live rate at once, and the rate updates every minute.',
    points: [
      'The time of the rate shows under the box.',
      'If you type your own rate it stays; press “Use live rate” to go back.',
    ],
  },
  {
    id: 'lead-industry-types-list',
    date: '2026-12-10',
    roles: ['owner'],
    tab: 'leads',
    title: 'Delete industry types from the lead form',
    summary: 'In a lead, next to Industry Type, use “Delete types” to remove a type from the list. New types you add are now saved for your whole team.',
    points: [
      'Leads that already use a deleted type keep it.',
      'Only the owner can add or delete industry types; staff choose from the list.',
    ],
  },
  {
    id: 'lead-priority-and-currency-list',
    date: '2026-12-08',
    roles: ['owner', 'staff'],
    tab: 'leads',
    title: 'Lead priority, and a cleaner currency list',
    summary: 'Give a lead Priority 1 to 4 and filter your leads by priority. Currency lists now show only today’s currencies, A to Z.',
    points: [
      'Open a lead and choose its Priority next to the credit rating. Priority 1 is the most important; it shows as P1 next to the company name.',
      'In Leads, use “All Priorities” to see only Priority 1 leads, or the ones with no priority yet.',
      'Price calculator: gold, silver and old currencies are gone from the list, so every currency has a live rate.',
      'The live exchange rate now updates every minute while the calculator is open.',
    ],
  },
  {
    id: 'choose-google-calendars-and-weight-units',
    date: '2026-12-06',
    roles: ['owner', 'staff'],
    title: 'Choose your Google calendars, and weight units in the calculator',
    summary: 'Pick which of your Google calendars show in the CRM, and type weights in MT, Kg, Quintal or Lbs in the price calculator.',
    points: {
      owner: [
        'Calendar → Google Calendar connected: tick the Google calendars to show (for example a business travel calendar). Your staff choose theirs too, so you see only the calendars they tick.',
        'Not connected yet? A big “Sign in with Google” button is now at the top of the Calendar.',
        'Price calculator: where the admin turned it on, choose MT, Kg, Quintal or Lbs next to a weight; the price is converted for you.',
      ],
      staff: [
        'Calendar → Google Calendar connected: tick the Google calendars to show. Personal calendars you leave unticked are never read, and your owner does not see them.',
        'Not connected yet? A big “Sign in with Google” button is now at the top of the Calendar.',
        'Price calculator: where the admin turned it on, choose MT, Kg, Quintal or Lbs next to a weight; the price is converted for you.',
      ],
    },
  },
  {
    id: 'google-calendar-instant-sync',
    date: '2026-12-06',
    roles: ['owner', 'staff'],
    tab: 'calendar',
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

/** Notes to show in the popup: not seen yet, marked popup: true, still recent, and released on or after the day the person joined. */
export const unseenReleases = ({ isOwner, canSee, seen = [], joinedAt, today = localToday() }) => {
  const joined = dayOf(joinedAt);
  const seenSet = new Set(seen);
  return releasesFor({ isOwner, canSee }).filter((r) => !seenSet.has(r.id)
    && r.popup === true
    && daysFrom(r.date, today) < POPUP_DAYS
    && (!joined || r.date >= joined));
};
