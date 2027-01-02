# Security Policy

## Scope

yliw runs in the browser. It has no accounts and no analytics, and everything
you enter is stored in your browser's `localStorage`. It stays there unless you
turn on a live wallpaper, the one feature with a server behind it, described
below. That removes most of the usual attack surface, but a few things are
worth knowing:

- **Your data lives in your browser.** Anything with access to the browser
  profile (an extension, another user on the same OS account, devtools) can
  read it. Use **Export JSON** if you want a backup you control.
- **Exported JSON and CSV files are plain text.** They are not encrypted.
- **Plain share links are readable by anyone who has them.** They are
  encoded, not encrypted. Protected links are encrypted with AES-GCM under a
  passphrase-derived key (PBKDF2-SHA-256, 600,000 iterations); their strength
  is the strength of the passphrase.
- **Opening a share link is treated as untrusted input.** Its contents go
  through the same validation as a JSON import, and decompression stops at
  256KB so a small link cannot expand into a huge payload.
- **A live wallpaper keeps a copy of your dates and colours on the server.**
  Only if you create a wallpaper address. The copy holds your birth date, the
  length of your calendar, the dates and colours of your milestones and your
  theme colours; never your name, titles, quote or notes. It is encrypted in
  the browser with AES-GCM under a key that is part of the address, and stored
  under a hash of that address, so the stored data alone cannot be read. The
  server does see the key each time it draws the picture.
- **A wallpaper address is a password.** Anyone who has it can see the
  picture, and so your birth date and the shape of your life. It sits in the
  shortcut that fetches it. **New address** ends the old one. If the server's
  copy has lapsed or been deleted, someone who has the address can also store
  their own calendar under it, which stops yours being sent there until you
  make a new address. It shows them nothing the address had not already.
- **The edit key is in your backup file.** It is what lets a browser change or
  delete the server's copy. It is never in an address or a share link.
- Vulnerabilities we care about are things like script injection via imported
  CSV or JSON, a crafted share link, or an exported SVG; prototype pollution in
  the import path; weaknesses in how protected links are encrypted; anything
  that lets someone read, change or delete a wallpaper without its address or
  edit key, learn stored data from the server's storage, or make the server
  do unbounded work; or a dependency advisory that is actually reachable from
  this app.

## Misuse of the wallpaper server

Anyone can store a wallpaper without an account, so the server is built to be
of no use for anything else:

- **Nothing stored comes back out** except as a picture of squares. It cannot
  host files, pages or links.
- **Nothing can be found or listed.** A record is reached only with its
  address, which cannot be guessed, and responses are marked never to be
  cached or indexed.
- **Everything is bounded.** A record is at most 42 KB, the size of the largest
  calendar there can be. A picture is at most 5120 by 2880 pixels, and the
  work to draw one depends on the calendar, which is at most 6,240 weeks, and
  hardly at all on the picture's size. Each visitor is limited to 60 pictures
  and 12 changes a minute, where a visitor is an IPv4 address or an IPv6
  network.
- **Uploads that are not wallpapers go away.** A record no device has fetched
  is removed after 60 days.
- **The storage cannot be filled.** All visitors together can add a megabyte
  of new wallpapers a day, which is room for a thousand ordinary ones. Past
  that, new addresses wait until tomorrow; existing wallpapers go on being
  drawn, updated and deleted. At that rate, and with the oldest records
  expiring, what is stored levels off below what the free database holds.
- **Two requests at once cannot undo each other.** Fetching a picture never
  rewrites the calendar, so it cannot put back an older one or one that was
  just deleted, and a name that is free goes to exactly one edit key.
- **The worst a flood can do is pause the feature.** The public instance runs
  on Cloudflare's free plan, which stops the Worker for the day after 100,000
  requests to wallpaper addresses, and the database after 100,000 changed
  rows. Live wallpapers then stop updating until midnight UTC. The per-visitor
  limits are approximate and someone with many addresses can get round them;
  this pause is all that buys. The site, downloads and everything stored in
  your browser are served as files, never run the Worker, and are not
  affected, and there is nothing to bill.
- **Nothing is logged.** The Worker writes no logs, and Cloudflare's own log
  of requests to it, which would hold wallpaper addresses, is switched off.
- **Something offensive drawn in squares** can be removed by the maintainer
  from its address alone: report it as below, with the address.

## Supported versions

Only the latest commit on `main` is supported. There are no long-lived release
branches, and fixes land on `main`.

## Reporting a vulnerability

Report it privately through GitHub:
[open a private report](https://github.com/isstiaung/yliw/security/advisories/new),
or choose **Report a vulnerability** on the repository's Security tab. Only the
maintainer sees it, so a working exploit stays out of public view until a fix
has shipped. That matters most for anything that could be used against someone
else, such as script injection through a crafted share link or import file.

Apart from live wallpapers, yliw holds nobody's data, so a weakness that cannot
be turned on another person — a reachable dependency advisory, say — is also
fine as an ordinary [issue](https://github.com/isstiaung/yliw/issues/new).
Anything touching the wallpaper server goes through a private report.

There is deliberately no email address here: a public inbox in a public repo
is a spam magnet.

Please include:

- What the issue is and roughly how severe you think it is
- Steps to reproduce, ideally with a minimal input file if it involves import
- The browser and version you saw it on
- Whether you have already disclosed it anywhere

### What to expect

This is a small hobby project maintained by one person in their spare time, so
treat these as intentions rather than an SLA:

- Acknowledgement within about 7 days
- An assessment and a rough fix timeline within about 30 days
- Credit in the fix's commit and release notes, unless you would rather stay
  anonymous

Please give us a reasonable window to ship a fix before disclosing publicly.

## Out of scope

- Missing security headers on a third-party deployment you do not control
- Self-XSS that requires the reporter to paste code into their own devtools
- Vulnerabilities in dependencies that are not reachable from this app's code
- Clickjacking or CSRF on the static pages, which have no authenticated actions
- Reports generated entirely by an automated scanner with no working
  reproduction
