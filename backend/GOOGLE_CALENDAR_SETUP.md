# Google Calendar: "Sign in with Google" (two-way sync) — setup

The Calendar page can connect each person's Google Calendar both ways:

- **Google → CRM:** the person's Google events show on their CRM calendar (and on the owner's team calendar).
- **CRM → Google:** their CRM tasks, follow-ups, lead calls and calendar entries are added to their Google Calendar
  (each person chooses which). The CRM only changes or deletes the events it added itself.

Until the steps below are done, the button is hidden and people can still use the read-only "secret address" way.

Code: `src/services/googleCalendar.service.js`, `src/controllers/calendar.controller.js`, tests `src/scripts/google-calendar-test.js`.

---

## 1. Google Cloud project (once, about 20 minutes)

Use the company Google account that should own the app (for example the support@travel-trade.co.in account).

1. Open <https://console.cloud.google.com> → project picker → **New project** → name `Travel-Trade CRM` → Create.
2. **APIs & Services → Library** → search **Google Calendar API** → **Enable**.
3. **Google Auth Platform** (older menus: "OAuth consent screen") → **Get started**:
   - App name: `Travel-Trade CRM`
   - User support email: your support address
   - Audience: **External**
   - Contact email: your email → Create.
4. **Branding**:
   - App logo: `frontend/public/logo.png` (square, 120×120 is best)
   - Application home page: `https://crm.travel-trade.co.in`
   - Privacy policy: `https://crm.travel-trade.co.in/privacy`
   - Terms of service: `https://crm.travel-trade.co.in/terms`
   - Authorized domains: `travel-trade.co.in`
5. **Data access → Add or remove scopes**: tick
   - `.../auth/userinfo.email`
   - `openid`
   - `https://www.googleapis.com/auth/calendar.events` (search "calendar.events")
   → Update → Save.
6. **Clients → Create client** → Application type **Web application** → name `CRM web`.
   - Authorized redirect URIs: `https://crm.travel-trade.co.in/oauth/google/callback`
   - (local testing only, optional: `http://localhost:5000/api/v1/calendar/google/callback`)
   → Create → copy the **Client ID** and **Client secret**.
   That address is passed to the API by the rewrite in `frontend/vercel.json`.
7. **Audience → Publish app** → confirm (status becomes **In production**).
   Do not leave it in "Testing": in Testing, connections stop working after 7 days.

## 2. Render (the API server)

Render → the CRM service → **Environment** → add, then **Save, rebuild, and deploy**:

| Key | Value |
|---|---|
| `GOOGLE_CLIENT_ID` | the Client ID (ends with `.apps.googleusercontent.com`) |
| `GOOGLE_CLIENT_SECRET` | the Client secret |
| `GOOGLE_REDIRECT_URI` | `https://crm.travel-trade.co.in/oauth/google/callback` |

After the deploy, **Calendar → Connect Google Calendar** shows **Sign in with Google**.

## 3. Before Google's verification: what users see

While the app is published but not yet verified by Google:

- Google shows **"Google hasn't verified this app"**. Users click **Advanced → Go to Travel-Trade CRM (unsafe) → Continue**.
  The connection then works normally and does not expire.
- At most **100 people** can connect in total until verification is done.

## 4. Google verification (removes the warning and the 100-user limit)

`calendar.events` is a *sensitive* scope (not *restricted*), so no paid security assessment is needed.
It usually takes a few days to a few weeks.

1. **Verify the domain** in Google Search Console (<https://search.google.com/search-console>) with the same Google account:
   Add property → **Domain** → `travel-trade.co.in` → copy the TXT record →
   Hostinger hPanel → Domains → travel-trade.co.in → DNS → **add** a new TXT record (name `@`, value from Google).
   Do not change or delete any existing record.
2. **Demo video** (2–3 minutes, upload to YouTube as *Unlisted*), screen-recorded on crm.travel-trade.co.in:
   - log in → Calendar → Connect Google Calendar → **Sign in with Google**;
   - the Google consent screen, with the address bar showing the Client ID;
   - back in the CRM: the person's Google events on the CRM calendar;
   - add a CRM entry → open Google Calendar → the entry is there ("From Travel-Trade CRM");
   - Disconnect → the CRM-added event is removed from Google.
3. Google Auth Platform → **Verification center → Prepare for verification / Submit**. Scope justification text you can paste:

   > Travel-Trade CRM is a sales CRM for export and trade companies. Each user can connect their own Google Calendar
   > from the Calendar page. We use calendar.events to (1) show the user's own calendar events next to their CRM tasks
   > and follow-ups so they can plan their day, and (2) add the user's CRM tasks, follow-ups and meetings to their
   > Google Calendar and keep those events up to date, so they get reminders on their phone. We only create, update and
   > delete events that our app created (marked with a private extended property); we never change or delete events
   > the user created. Read-only scopes are not enough because we must create and update these events.
   > The user chooses which kinds of items are added and can disconnect at any time, which deletes our copies and the token.

4. Answer Google's emails from the same account until it shows **Verified**.

## Notes

- The privacy policy (`frontend/public/privacy.html`, section "3A. Google user data") already has the
  Limited Use statement that Google checks for.
- Google Workspace (company) accounts: the Workspace admin may need to allow the app
  (Admin console → Security → API controls → App access control).
- Each person connects their own Google account from their own CRM login. The owner sees everyone's events on the
  team calendar, staff only their own.
