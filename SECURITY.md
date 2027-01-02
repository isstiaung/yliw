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
  shortcut that fetches it. **New address** ends the old one.
- **The edit key is in your backup file.** It is what lets a browser change or
  delete the server's copy. It is never in an address or a share link.
- Vulnerabilities we care about are things like script injection via imported
  CSV or JSON, a crafted share link, or an exported SVG; prototype pollution in
  the import path; weaknesses in how protected links are encrypted; anything
  that lets someone read, change or delete a wallpaper without its address or
  edit key, learn stored data from the server's storage, or make the server
  do unbounded work; or a dependency advisory that is actually reachable from
  this app.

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
