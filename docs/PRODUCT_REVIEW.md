# Product review: three hostile readings (2026-12-07)

The owner asked for Women360 to be read three ways: by a women's-health VP looking for the giveaways of a thrown-together product
(and the small choices that mark a serious one), by the founder assuming none of the one-in-a-million choices had been made, and by a
competitor's CEO hunting for loopholes to exploit. This is what each reading found, what changed, and what was deliberately left.
Every item below that says "fixed" is in the code and covered by a test; nothing here is a plan dressed as done.

## 1. The VP's reading: what gives a product away

| Giveaway | What she would have seen | What changed |
| --- | --- | --- |
| Raw errors | A dropped connection showed the browser's own words ("Failed to fetch"). | `apiClient.networkError()`: offline says "You're offline", an unreachable server says so in plain words; nothing technical reaches the screen. `e2e/23` checks it on sign-in. |
| A link that previews as nothing | Shared on WhatsApp, the site showed no image and a generic line. | `og.png` (1200 x 630, drawn from the brand, no stock photo), Open Graph and Twitter tags, `en_IN` locale, one honest description. |
| Home-screen icon | The installed app had no maskable icon, so Android cropped the logo. | 512 px and maskable icons, manifest `id`, language, categories and four shortcuts (Food and water, Mood, Cycle, Habits). |
| Generic landing copy | "Get started", a family/coach line that undersold how sharing is controlled. | "Create account", "It stays private unless you choose to share it", the family-and-coach point rewritten around her choice. |
| A mood tracker with no way out | Logging "Struggling" got the same screen as "Good". | `SupportNow`: Tele-MANAS (14416 / 1-800-891-4416, the Government of India's free 24-hour line), 112, and a call button for her own emergency contact, shown when she logs "Struggling" or two low check-ins in a row. Nothing is sent to anyone. |

The smooth choices that mark a serious product, now present: a PIN lock for a shared phone (common in Indian households), a summary
to take to a doctor, a home screen that offers a first step instead of an empty list, a plain-language offline message, and a link
preview that looks like a company made it.

## 2. The founder's reading: choices nobody asks for but everyone feels

- **App lock** (`lib/appLock.ts`, `AppLockGate`, Settings > Features). 4 or 6 digits, PBKDF2 (200,000 rounds, per-device salt) in
  the browser's storage, never sent. Locks on opening and after 0, 1 or 5 minutes away. Five wrong tries sign her out and remove the
  PIN; "Forgot your PIN?" does the same, because her password is the way back. Turning it off needs the PIN. The lock screen says only
  that Women360 is locked, nothing about what's inside.
- **"For my appointment"** (Health > Appointments; `server/src/modules/health/visitSummary.ts`, `src/lib/visitSummary.ts`). What a doctor
  usually asks, from her own logs: recent periods and cycle lengths, symptoms over 90 days, medicines with how often she took them,
  the last three of each measurement, sleep and mood over 30 days, conditions she declared. Her questions go into the copy or the PDF
  and are never stored. Nothing is interpreted; it says it is her own logs, not a medical record.
- **A first step on day one.** With no habits, "To do today" offers "Pick one small habit to build" (a link, not a task, and gone once
  she has one), so a new account isn't one lonely mood check-in.

## 3. The competitor's reading: loopholes worth exploiting

| Loophole | Why a competitor would use it | Fix |
| --- | --- | --- |
| **Family sharing revealed who has an account.** Typing an address answered "no account" or shared at once with a named person. | A stalker or a rival could test whether a woman uses a women's-health app, which is itself sensitive. | Sharing is now an **invitation** (`FamilyAccessStatus.INVITED`): the answer, the listing and later changes are identical whether or not the address has an account; she sees only the address she typed until the other person accepts; nothing is visible before acceptance; an invitation to an unknown address waits 30 days for a sign-up (attached at registration or when a coach's client claims her record) and is swept after. At most 20 can wait at once (409 past that), so the form can't be used to probe in bulk. `server/tests/family.test.ts` checks parity of status, response shape, listing and level changes. |
| **Reminders slowed down as people joined.** The every-minute job made several database round trips for every subscribed person. | At a few thousand subscribers the job outgrows its minute and reminders arrive late: easy to point at in a review. | `runReminderTick` now reads every reminder time in two queries and runs the full per-person check only for people with something inside this minute's window. |

## Deliberately not built in this pass

- **Signing up still says when an address is already registered.** Closing that needs an email-first sign-up (confirm the address
  before the account exists), which changes the first-run flow and depends on email being configured in production. Worth doing
  before a public launch; the family form was the easier, unthrottled probe, and that one is closed.
- **A weekly recap ("Your week").** It is a natural retention feature, but it has to be written without streak guilt or a score, and
  the home screen only gains something by losing something. Left for a design decision.
- **A public "how we handle health information" page.** The clinician switch, the "Draft: not yet reviewed" labels and the sources on
  every guideline already exist; a page describing them should wait until a clinician has actually reviewed something.
- **Regional and international languages** (owner, 2026-12-10: held until launch), **offline-first logging**, and **sessions in httpOnly cookies** are each their own project (translation and
  review; a sync model; a change to how every request authenticates).
- **The free-tier cold start** is a hosting cost decision; the wake-up ping and "Waking the service up" notice cover it until then.
