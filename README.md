<h1 align="center">Your Life In Weeks</h1>

<p align="center">
  A printable calendar of every week of your life — one square per week, from
  the day you were born to the day you choose to stop counting.
</p>

<p align="center">
  <strong><a href="https://yliw.isstiaung.me">Try it at yliw.isstiaung.me</a></strong>
  — nothing to sign up for, and your calendar stays in your browser unless
  you ask for a wallpaper that keeps itself up to date.
</p>

<p align="center">
  <a href="#license"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <a href="https://github.com/isstiaung/yliw/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/isstiaung/yliw/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-16-000000?logo=next.js&logoColor=white">
  <img alt="No tracking" src="https://img.shields.io/badge/tracking-none-brightgreen">
</p>

---

A life of 90 years is about 4,700 weeks. Drawn at one small square each, the
whole thing fits on a single sheet of paper — which turns out to be a very
different experience from reading the number. Fill in the weeks you have lived,
mark the chapters that mattered, and print it at poster size for the wall.

Inspired by Tim Urban's [*Your Life in Weeks*](https://waitbutwhy.com/2014/05/life-weeks.html).

<p align="center">
  <img src="docs/screenshots/poster.png" width="620"
       alt="A life calendar poster: 90 rows of 52 squares, the lived weeks filled in dark, coloured bands marking school, university, jobs, a wedding and a sabbatical, and the remaining decades left empty.">
</p>

A 45-second walkthrough, with captions and no sound: setting up a calendar,
adding the chapters of a life, seeing it all on one page, and printing it on a
single sheet of A4.

https://github.com/user-attachments/assets/c5b2c938-5fff-4dbe-adc1-6d8499952224

## Highlights

- **Everything stays on your device, unless you ask otherwise.** No account,
  no analytics, no tracking. Your data lives in `localStorage`. The one
  exception is opt-in: a [live wallpaper](#wallpaper) keeps an encrypted copy
  of your dates and colours, and nothing else, on the server.
- **A wallpaper for your phone or computer.** Sized to the screen, with the
  chart where you want it. Download it, or get an address your device fetches
  each day, so this week moves on by itself.
- **Built for printing.** Six paper sizes from A5 to A0, each with box sizes
  tuned so a full 52 × 90 grid fits one page with room for the title, legend,
  and stats. Longer calendars, up to 120 years, shrink to fit.
- **Milestones as colour blocks.** Give an event a date range, a colour, and an
  icon; it paints across the weeks it spans.
- **Click any week.** Look up its dates, add a milestone there, or edit the
  ones already on it.
- **Ongoing chapters.** Mark a milestone as still going and it grows by a square
  each week.
- **Week notes.** Write a line or two about any week. Notes stay off the poster,
  and out of share links unless you include them.
- **Year view.** Open any year as 52 tiles large enough to tap on a phone.
- **Categories.** Work, travel, family and so on, taken from the icon unless you
  choose one. Hide some, or colour by category for a shorter legend.
- **Compare two lives.** Lay a partner's or parent's calendar over yours from
  their share link, by date or by age.
- **Bulk import.** Paste your life in from a CSV instead of typing 40 events by
  hand. Malformed rows are reported per-row and skipped rather than failing the
  whole file.
- **Four themes, fully recolourable.** Warm, Light, Dark, and Sketch presets,
  plus per-token colour overrides for background, ink, accent, and each of the
  three week states.
- **Keyboard navigable.** The grid is one tab stop; arrow keys walk the weeks,
  `PageUp`/`PageDown` jump five years, `Ctrl`/`Cmd`+`Home`/`End` go to the
  first and last week of life. `Enter` selects a week.
- **Export as PNG or SVG.** Share it as an image, or hand a print shop a real
  vector that stays sharp at any size. Both use your current theme.
- **Fits any screen.** The whole 90-year grid is visible on a phone — no
  sideways scrolling to reach the last decade.
- **Share by link, with no server.** The calendar travels inside the link.
  Optionally protect it with a passphrase — see [Sharing](#sharing).
- **Milestones in your calendar app.** Export them as an `.ics` file for
  Apple, Google or Outlook calendars.
- **Installable, and works offline.** Add it to your home screen; after one
  visit it opens with no connection.
- **Portable data.** Export and import the whole calendar as JSON, with a
  reminder when new milestones are not in a backup yet.

## Screens

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/setup.png" alt="The setup form asking for name, birth date, life expectancy and an optional quote.">
      <p align="center"><em>Setup — four fields, stored only in your browser</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/events.png" alt="The milestones screen showing twelve event cards, each with an icon, colour, date range and the week numbers it spans.">
      <p align="center"><em>Milestones — add by hand or upload a CSV</em></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/calendar.png" alt="The full calendar view with the grid on the left and panels on the right for appearance, categories, print size, export, comparing, sharing, backups and recent milestones.">
      <p align="center"><em>The calendar, with categories, themes and print sizes</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/poster-dark.png" alt="The same life calendar poster rendered in the dark theme, with cream squares on a near-black background.">
      <p align="center"><em>The same poster in the dark theme</em></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/year.png" alt="A selected week open over the calendar: its dates and milestones, the year around it as 52 large tiles, and a note about the day.">
      <p align="center"><em>Any week up close, with its year and a note</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/compare.png" alt="A close-up of the grid comparing two lives: squares split along the diagonal, one person's milestones above and the other's in the lower corner.">
      <p align="center"><em>Two lives compared — theirs fill the lower corners</em></p>
    </td>
  </tr>
</table>

> Screenshots use a fictional persona — no real data here.

## Quick start

Requires **Node.js 22+**.

```bash
git clone https://github.com/isstiaung/yliw.git
cd yliw
npm install
npm run dev
```

Open <http://localhost:3000>.

## How it works

The app moves through three phases, held in a single reducer
(`src/contexts/LifeDataContext.tsx`):

1. **Setup** — your name, birth date, how many years to draw, and an optional
   quote for the footer. **Edit your details** on the milestones page brings
   it back later without touching your milestones.
2. **Events** — add milestones by hand, or upload a CSV. Dates are validated
   against your birth date and chosen end age.
3. **Calendar** — the grid itself, at `/calendar`, with the print panel.

### How the weeks line up

Every row is one year of life and **starts exactly on your birthday**. Square
*i* in a row covers days 7*i* to 7*i*+6 after that birthday. A year is 365 or
366 days and 52 weeks is only 364, so the last square in each row absorbs the
extra day or two — an 8- or 9-day "week".

That keeps the grid a clean 52 wide while making every age label exact. The
simpler approach, a flat 52 weeks counted from birth, drifts about a day and a
quarter per row: by row 90 the "age 89" row would start roughly three months
late. People born on 29 February get their birthday on 28 February in common
years. The rules live in `src/utils/dateCalculations.ts`.

Row *n* is age *n*, so the row labelled 35 runs from your 35th birthday to the
day before your 36th — the same age the tooltip gives each of its weeks, along
with the exact days the week covers. Dates are stored as calendar days
(`YYYY-MM-DD`), so they stay put when you travel or open an export in another
timezone.

Where milestones overlap, the **shorter one** takes the square — a one-week
wedding stays visible inside a four-year job — and the tooltip names both.

### The CSV format

Only `title` and `start_date` are required. `end_date` defaults to
`start_date` for single-week events, or can be `ongoing` for something that has
not ended. Blank colours are auto-assigned from the
palette, and unrecognised icons fall back to a default. An optional `category`
column takes Education, Work, Family, Home, Travel, Health, Leisure or Other.
Column headers accept
common aliases (`event`/`name` for `title`, `from`/`start` for `start_date`,
and so on). You can download a filled-in template from inside the app.

```csv
title,start_date,end_date,color,icon
University,2010-09-01,2014-06-15,#33718f,Graduation
First job,2014-07-01,2018-03-31,#c9921e,Briefcase
Wedding day,2019-05-18,,#a63d2f,Marriage
Trip to Japan,2022-04-02,2022-04-16,,Plane
```

### Sharing

**Share** creates a link that contains the whole calendar in the part after
`#`, which browsers never send to a server. Nothing is uploaded anywhere.

- **Plain links** are compressed and URL-safe, short enough to paste into a
  chat. They are *encoded, not encrypted*: anyone who has the link can read
  your name, birth date and milestones, and the app says so.
- **Protected links** are encrypted with AES-GCM under a key derived from a
  passphrase (PBKDF2-SHA-256, 600,000 iterations, random salt per link). Send
  the passphrase separately. Without it the link cannot be opened, and a lost
  passphrase cannot be recovered.

Week notes are left out unless you tick **Include my week notes**.

Opening a link shows the calendar read-only and saves nothing. **Compare with
mine** lays it over your own, still without saving it. **Save a copy
as mine** keeps it, and asks first if that would replace your own calendar.

### Wallpaper

**Make a wallpaper** draws the calendar as a picture for a lock screen or a
desktop: only the squares, in your theme's colours, with no name, titles or
notes. Choose the screen (the page reads the size of the one it is opened on),
one of nine positions for the chart, and its size. The preview shows roughly
where the device's own clock or Dock will sit, and the chart keeps clear of
them.

**Download wallpaper** makes the picture in the browser. Nothing is sent
anywhere, and the picture shows the week it was made.

**Create my wallpaper address** is for a picture that keeps up. It is the one
feature that uses a server, and only for people who turn it on:

- The browser sends your birth date, the length of the calendar, the dates
  and colours of your milestones, and your theme colours. It does not send
  your name, titles, quote, notes, icons or categories.
- That copy is encrypted in the browser first (AES-GCM), under a key that is
  part of the address. The server stores ciphertext, filed under a hash of
  the address, so a copy of its storage alone cannot be read. It sees the key
  only while it draws a picture someone has asked for.
- The address is the only way in: anyone who has it can see the picture, so
  treat it like a password. **New address** ends the old one at once.
- Changing or deleting the copy takes a second key that never appears in any
  address. It stays in your browser and in your backup file, which is how a
  new device takes the wallpaper over. **Delete**, and **Start over**, remove
  the copy from the server.
- A copy no device has ever fetched is removed after 60 days, and one in use
  after 400 days without a fetch or an update. The app sends yours again when
  you next open it.
- The Worker writes no logs, and Cloudflare's own log of requests to it is
  switched off in `wrangler.jsonc`.

A phone or computer then fetches the address on a schedule and sets the
result as its wallpaper: the Shortcuts app on iPhone, iPad and Mac, or an
automation app such as Tasker on Android. The page lists the steps.

### Exporting and printing

**Export** produces a PNG for sharing, an SVG for print, or an `.ics` file of
your milestones as all-day calendar events. The SVG is
generated from the week data rather than screenshotted, so it is a true vector
— a few hundred KB that scales to a wall poster without softening. It carries
the milestone icons too, and long names, titles and quotes are fitted to the
sheet rather than running off the edge.

For paper, pick a size in the print panel and hit print. Two things matter for a good
result: enable **Background graphics** in the browser print dialog, or every
square comes out white; and remember the poster prints in whatever theme is
active, so a light theme will save a lot of ink. A4 and A3 suit home printers;
A0–A2 are for a print shop.

## Project layout

```
src/
├── app/
│   ├── page.tsx           # Setup → events phase switch
│   ├── calendar/page.tsx  # The grid
│   ├── layout.tsx         # Fonts, theme bootstrap, data provider
│   └── globals.css        # Theme presets as CSS variable sets
├── components/            # Grid, forms, controls, icon picker
├── contexts/
│   └── LifeDataContext.tsx  # Single reducer + localStorage persistence
├── types/
├── wallpaper/               # The wallpaper picture: shared by the app and the Worker
│   ├── layout.ts            # Where the chart sits on a screen of any size
│   ├── picture.ts           # Week colours, and the rows of the picture
│   ├── png.ts               # A PNG writer for pictures made of repeated rows
│   ├── data.ts              # The dates and colours a wallpaper is drawn from
│   ├── days.ts              # The calendar's date rules in whole numbers, for the server
│   ├── options.ts           # What goes in a wallpaper address
│   └── codec.ts             # Keys, and encryption of the stored copy
└── utils/                   # Pure logic; *.test.ts sits beside each module
    ├── dateCalculations.ts  # Birth-relative week maths
    ├── csv.ts               # CSV parse + per-row validation
    ├── gridNavigation.ts    # Keyboard movement rules for the grid
    ├── ics.ts               # Milestones as RFC 5545 iCalendar
    ├── shareLink.ts         # Share-link encoding and encryption
    ├── icons.ts             # Milestone icon catalogue + name lookup
    ├── posterExport.ts      # Poster as SVG, and SVG rasterised to PNG
    ├── printStyles.ts       # Per-paper-size @media print rules
    ├── themes.ts            # Theme presets, init script, external store
    ├── localStorage.ts      # Save/load/export/import
    ├── categories.ts       # Milestone categories, filters and the legend
    ├── notes.ts            # Week notes, stored by calendar day
    ├── storageProtection.ts # Persistent storage and the install prompt
    ├── backup.ts           # What the last backup held, for the reminder
    ├── useToday.ts         # Today's date, updated when the day changes
    ├── wallpaperLink.ts    # This browser's live wallpaper: keys, sending, deleting
    └── eventColors.ts
worker/                      # The only server code: live wallpapers, under /w/
├── index.ts                 # Entry point, and the daily clean-up
├── wallpaper.ts             # Store, delete, and draw
├── records.ts               # The stored copies: one database row each
└── standIns.ts              # Stand-ins for Cloudflare's bindings, for the tests
migrations/                  # The database's tables
```

Themes are defined as CSS variable sets under `[data-theme=…]` in
`globals.css`; `themes.ts` only drives the picker UI. A small inline script in
`layout.tsx` applies the saved theme before hydration so there is no flash of
the default palette — if you change one, keep the other in sync.

## Scripts

| Command             | What it does                                  |
| ------------------- | --------------------------------------------- |
| `npm run dev`       | Dev server at <http://localhost:3000>         |
| `npm run build`     | Static export to `out/`, then stamp the service worker |
| `npm run deploy`    | Check this is a tested `main`, reinstall, build, publish to Cloudflare |
| `npm run start`     | Serve a production build                      |
| `npm run lint`      | ESLint                                        |
| `npm run typecheck` | TypeScript, no emit                           |
| `npm test`          | Vitest, once                                  |
| `npm run test:watch`| Vitest, watch mode                            |
| `npm run test:e2e`  | Playwright, against the built `out/` — build first |
| `npm run wallpaper:remove -- '<address>'` | Take a reported live wallpaper off the server |

## Deploying

The app is configured for [static export](https://nextjs.org/docs/app/guides/static-exports)
(`output: "export"` in `next.config.ts`), because it is entirely client-side.
`npm run build` produces a plain HTML/CSS/JS bundle in `out/` that you can drop
on any static host — Cloudflare Pages or Workers, Netlify, Vercel, GitHub
Pages, or an S3 bucket. Nothing needs configuring. On a plain static host
everything works except the live wallpaper address, which needs the Worker
below; downloading a wallpaper still works. If you deploy a fork at
your own domain, build with `SITE_URL=https://your.domain npm run build`, so
that link previews, the canonical URL, `robots.txt` and the sitemap point at
your site instead of yliw.isstiaung.me. The preview image is
`public/og-image.png`; re-render it for your domain with
`SITE_URL=https://your.domain node scripts/og-image.mjs`.

The public instance at [yliw.isstiaung.me](https://yliw.isstiaung.me) runs
on Cloudflare Workers: the static files, plus `worker/index.ts`, which answers
only `/w/…` for live wallpapers and passes every other request to the files.
It keeps the encrypted copies in a D1 database, clears out stale ones once a
day and limits requests per visitor; all of it is configured in
`wrangler.jsonc`. Nothing on GitHub deploys it: a maintainer runs
`npm run deploy`, after `npx wrangler login` once. That stops unless the folder
is a clean, up-to-date `main` that has passed CI, then reinstalls the locked
packages, builds, and applies any new file in `migrations/` to the database
before deploying. Running `npx wrangler deploy` directly skips the check. What keeps the wallpaper server from being misused, and what it costs
if someone tries, is in [SECURITY.md](SECURITY.md#misuse-of-the-wallpaper-server).
Forks need their own `name` in `wrangler.jsonc`, and their own database
(`npx wrangler d1 create yliw-wallpapers`, then its id in place of the one
there).

Build with `npm run build` rather than `next build` directly: the `postbuild`
step (`scripts/sw-version.mjs`) gives each build's service worker its own
cache, which is how returning visitors drop the previous deploy's files. A
build without it still works offline, but old files are never cleaned up.

## Built with

[Next.js 16](https://nextjs.org) (App Router) · [React 19](https://react.dev) ·
[TypeScript](https://www.typescriptlang.org) ·
[Tailwind CSS 4](https://tailwindcss.com) ·
[date-fns](https://date-fns.org) · [react-icons](https://react-icons.github.io/react-icons/)

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for setup,
conventions, and what makes a PR easy to merge. Everyone taking part is
expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

Good places to start: more icons, additional theme presets, and translations.

To report a security issue, please follow [SECURITY.md](SECURITY.md) rather
than opening a public issue.

## License

[MIT](LICENSE) © Sainath (@isstiaung) and contributors
