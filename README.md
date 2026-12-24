# CradlePath

CradlePath reads the doses on a child's vaccine card. It tells what is given, due, late and next, and why.

**This is not medical advice.** The card and the health worker are always right. The schedule data comes from a draft
guide and is not confirmed. Do not use it to decide about a child.

## What it does now

`planDoses({ child, schedule, today })` gives a plan: each dose with a status, a date, the reason, the source of the rule,
and the next visit.

`writeCalendar({ plan, today, calendarId, childLabel, generatedAt })` writes that plan as a calendar file (`.ics`).

```
npm ci
npm run example     # an invented child
npm run --silent example:calendar > plan.ics
npm run typecheck && npm run coverage
```

It needs Node.js 22.18 or later. The schedule and the calendar file use no packages. The child record uses PostgreSQL and `pg`, and the web server uses Fastify.
The database tests need Docker: run `npm run db:up` first, and `npm run db:down` after.

| Status | Meaning |
|---|---|
| `given` | The dose is on the card. The app never changes it. |
| `due` / `late` | Its day is here. After 7 days it is late (our choice, `lateAfterDays`). |
| `upcoming` | The first day on which it is due. |
| `ask-clinic` | There is no safe date to show. The reason tells why. |

## The rules

- The schedule is data, in `schedules/ng-routine.json`. Each age and gap names its source. A mistake in the data stops the load.
- A late series continues. No dose is repeated.
- The next dose is due at its age, or after the gap from the dose before it. The later date wins.
- A child who starts some series after 12 months can need another number of doses. The app then says: ask the health worker.
- Two live injected vaccines are given on the same day, or 4 weeks apart.
- A dose that was given too early stays on the record, with a note for the health worker.
- `confirmed` is true only when each source of the rule is official.

## The calendar file

- Each visit is one whole-day event, with a reminder at 09:00 on the day before.
- A visit that moves keeps its identity, so a calendar moves the event and does not add a second one.
- A dose that is late shows today, not on the past day. A dose with no date is a question in the next visit.
- The file has the label that the parent chose, the vaccines and the dates. It has no birth date field,
  but a dose given at birth shows the day. Treat the file and its link as private.

The private link (`/calendar/<secret>.ics`) gives this file to a calendar app, and the file is made new each time.

- Each parent has one link for each child. A new link stops the old one, and a parent can stop it at any time.
- The secret is shown one time. The database keeps only its hash, and the log of this server does not have it.
- A person who has the link can read the calendar. The proxy must not write these addresses to its own log.
- The calendar app decides how often it reads the link. Some apps need many hours to show a change.

## The child record

`src/record/child-records.ts` keeps the children and the doses on the card: date, place and batch number.

- Each function checks that the parent is linked to the child. If not, the answer is the same as for a child that does not exist.
- A change is saved only when a plan can be made from the changed record. A date in the future, for example, is refused.
- A dose that is already on the record is refused. A parent corrects it with a different function, so nothing is replaced by accident.
- When two parents write at the same moment, one waits for the other.
- A parent invites the other parent with a secret that works one time, for 7 days.
- A parent who removes a child removes it only for that parent. The last parent who does so deletes the record.
- A parent can export all the data as JSON. To delete the account, the parent gives the password again.
- The consent text is a draft. Do not put real data in it.

## The photos of the card

- A child can have 6 photos, each up to 2 MB. Only the parents of the child can open them, and the browser does not keep a copy.
- The browser draws each photo again, smaller, before it sends it. This removes the position, the time and the phone model.
- The server refuses a JPEG that still has hidden data in it, so another program cannot send it by accident.
- The photos are in the database, not in public files. The export has them, and a deleted record deletes them.
- The app does not read the text in a photo.

## The clinic list

`clinics/oyo.json` has 729 public health centres in Oyo State, from GRID3. The page sorts them by distance, or shows one area.

- The browser gets the full list and finds the nearest clinics. The position of the family never goes to the server.
- A clinic is "not confirmed" until somebody asks it. `clinics/confirmations.json` tells who confirmed it and when.
- Six clinics are confirmed to give vaccines, from the council website. No vaccination day is confirmed yet.
- To confirm a clinic, add an entry: `clinicId`, `vaccinationDays`, `postnatalCare`, `confirmedBy`, `confirmedOn`.
  Never put the name of a person in `confirmedBy`. A mistake in the data stops the start of the server.
- `npm run clinics:update` reads the newest GRID3 list. Look at the difference before you keep it.

## The checklist and the tips

`public/app/guidance.js` has short advice, in our own words, with the address of the page and the day that we read it.

- The checklist for a visit tells what to take, what to ask and what to look at on the card. The first questions come from the card of the child.
- The tips are for the last age that the child has reached: 2 months and 4 months now. A younger child gets none,
  because a sign for a later age can worry a parent.
- The sources are UNICEF, WHO and the NHS. The questions and the last part of the checklist are ours.
- The app never tells what a child has or which medicine to give.

## Sign-in

`src/account/sign-in.ts` makes accounts and sessions.

- A password has 12 to 128 characters and is kept as a scrypt hash. The database also keeps only a hash of each session token.
- A session stops after 30 days, or when the parent signs out.
- After 10 attempts for one address, the next one waits until 15 minutes after the first ones. The count starts again after a correct sign-in.
- A wrong password and an unknown address get the same answer in about the same time.
- Sign-up saves which consent text the parent agreed to, and when. The text in `src/account/consent.ts` is a draft.
- Sign-up tells when an address has an account. The address counts as proven only after the parent opens the link in the first email.

## The emails

The server sends them with [Resend](https://resend.com). Without the settings, the app works and sends nothing.

| Setting | Meaning |
|---|---|
| `RESEND_API_KEY` | A key that can only send, for your own domain |
| `EMAIL_FROM` | For example `CradlePath <reminders@your-domain>` |
| `WEBSITE_URL` | The public address, with `https://`, for the links |

`npm run dev` prints the emails and sends nothing.

- A reminder goes out 3 days before a visit, when it is due and when it is late, from 07:00 to 20:00 in Nigeria.
- It goes only to a proven address. A parent can stop it on the page Account.
- A reminder goes out one time. A failed one is tried again after 10 minutes with the same key, and Resend sends one key one time in 24 hours.
- The email has the name of the child and the date. It does not have the vaccines.
- A link to prove the address works for 3 days, and a link for a new password for 1 hour. Each works one time.
- A new password ends all sessions. The answer to a request does not tell if the address has an account.

## The web server

`npm run db:up && npm run dev` starts it on port 3000 with the test database. For another database, set `DATABASE_URL` and run
`npm start`. The pages are in `public/`: plain HTML, CSS
and JavaScript with checked types, no build step. Open `http://localhost:3000`. The addresses below answer with JSON.

| Address | What it does |
|---|---|
| `GET /api/consent` | The text to agree to, and its version |
| `POST /api/account` | Sign up: `email`, `password`, `consentVersion` |
| `POST` / `DELETE /api/session` | Sign in / sign out |
| `POST /api/password-reset` | Ask for a link: `email` |
| `POST /api/password-reset/finish` | Set the password: `token`, `password` |
| `POST /api/email-proof` | Send the link that proves the address again |
| `POST /api/email-proof/finish` | Prove the address: `token` |
| `PUT /api/account/reminders` | Start / stop the reminders: `reminderEmails` |
| `GET` / `POST /api/children` | List / add: `label`, `birthDate`, `sex`, `regionalSeries` |
| `GET` / `PUT /api/children/:childId` | Read / change the details |
| `GET /api/children/:childId/plan` | The plan for today, by the day in Nigeria |
| `POST /api/children/:childId/doses` | Record a dose: `doseId`, `date`, `place`, `batchNumber` |
| `PUT` / `DELETE /api/children/:childId/doses/:doseId` | Correct / remove a dose |
| `GET` / `POST` / `DELETE /api/children/:childId/calendar-link` | See / make / stop the private link |
| `GET /calendar/:token.ics` | The calendar file, for a calendar app |
| `GET` / `POST /api/children/:childId/photos` | List / add a photo of the card (`image/jpeg`) |
| `GET` / `DELETE /api/children/:childId/photos/:photoId` | Open / remove a photo |
| `DELETE /api/children/:childId` | Remove the child for this parent |
| `POST /api/children/:childId/invitation` | Make an invitation for the other parent |
| `POST /api/invitations/accept` | Accept it: `token` |
| `GET /api/export` | All the data of this parent |
| `DELETE /api/account` | Delete the account: `password` |
| `GET /api/clinics` | The clinic list, without a sign-in |
| `GET /api/health` | Tells if the server and the database work |

- The session is in a cookie that scripts and other websites cannot use. It needs HTTPS, except on your own computer.
- A change that comes from another website is refused.
- One address can ask for 20 password checks and 300 answers in a minute. The count is in memory, so it is for one server only.
- An error on the server side goes to the log without the values of the row.
- Put it behind a proxy on the same computer that gives HTTPS and sends `Host` and `X-Forwarded-For`.

To put it on a server, see `deploy/README.md`.

## Limits

- Some calendar apps ignore the reminders in a file from a link. The emails do not depend on them.
- No real email was sent yet, because the domain is not chosen.
- Ages come from the NPHCDA immunization FHIR guide 0.9.0, a community draft. Gaps come from WHO Table 3 (December 2026).
- Vitamin A is not in the data, because no source for its gap was read.
- The live vaccine gap uses doses that were given. It does not compare two doses that are both in the future.
- A state can give other vaccines. The clinic knows.

## Test data

Each child in the tests and the example is invented. Never put the data of a real child in this repository.

## Licence

The code is MIT. See `LICENSE`.

`clinics/oyo.json` comes from [GRID3 NGA - Health Facilities v4.0](https://www.arcgis.com/home/item.html?id=9df52e12d0b5422f8f73c44d0dc91f8b),
CIESIN, Columbia University, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We chose the public primary centres on the
NPHCDA list, removed fields and rounded the positions. No government has fully validated the list.
