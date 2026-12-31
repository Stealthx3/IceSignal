# Branding: IceRSS → IceSignal

IceSignal replaces the IceRSS deployment, and the IceRSS name with it
([development plan](development-plan.md), chapter "Branding"). This page
records what the brand rename changed in the repository, and what in the
IceSuite brand kit still carries the old name.

## What changed in the repository

- **Product name.** User-facing text in the control panel, the emails, the
  bot's help command and the email previews now says IceSignal instead of
  MonitoRSS. That covers page titles, the header, delivery explanations,
  error messages, email subjects, sender names and the email wordmark.
- **The mark.** The control panel's favicon, ICO and Apple touch icon come
  from the brand kit's `brand/web/`, copied unchanged into
  `services/backend-api/client/public/brand/` and licensed CC BY-SA 4.0
  (credit: IceSuite), like all IceSuite brand art. Upstream's `logo.svg`,
  `favicon.svg` and `images/favicon.ico` are removed. The header shows the
  bot's own avatar, set in Discord's developer portal from the kit's
  `deployment/discord/avatar-512.png`.
- **User-agent defaults.** The Compose files and `.env.example` now default
  to `IceSignal` (the all-in-one image sends `IceSignal/<version>`).

## Left as they are, on purpose

- **Internal identifiers.** The `rss` MongoDB database, the RabbitMQ queue
  names, Redis key prefixes such as `monitorss:email-verification-otp` and
  browser storage keys such as `monitorss.feed-table-focus` keep their
  upstream names. With the data layer unchanged, the IceRSS cutover is an
  image swap.
- **Upstream's billing screens.** The pricing, checkout and Patreon text
  keeps its wording, with its links to `monitorss.xyz`, until those screens
  are removed. They need billing to be configured, except a few upgrade
  prompts. The legal policy email template from Relayvale LLC goes with them.
- **Credit.** The README's licence section, `NOTICE` and `LICENSES/` credit
  MonitoRSS by name, as the licence requires. The control panel's footer says
  IceSignal is a fork of MonitoRSS and links to its repository.
- **Test data.** Mock bot names, test user agents and other fixtures keep
  their upstream values where no rendered text depends on them.

Links to upstream's hosted service are gone everywhere else: the bot's
`/help` reply, the footer, the support menu, the pages after signing out and
deleting an account, the cookie-consent script and the error messages. An
operator can set their own privacy, terms and support links instead.

## The brand kit still says IceRSS

The kit is at `IceSuite/IceRSS/brand` (outside this repository). The
development plan renames it to IceSignal; that's brand work done in the kit,
not here, so this change uses the kit as it is and redraws nothing. These
parts still name IceRSS:

| Kit part | What carries the old name |
|---|---|
| The folder and kit | `IceSuite/IceRSS/`, `BRAND-BRIEF.md` ("IceRSS — brand brief"), `DECISIONS.md`, `CLAUDE.md` |
| Mark | File names `icon/icerss-icon*.svg` and `*.png`; the `<title>IceRSS</title>` in every mark SVG |
| Wordmark | `wordmark/*.svg` (wordmark and lockups) spell "IceRSS" as outlined paths, so they can't be used until they're redrawn |
| Web | `<title>IceRSS</title>` in `web/favicon.svg`, `favicon-16.svg`, `icon-192.svg`, `icon-512.svg`, `apple-touch-icon.svg` and `icon-maskable-512.svg`; `"name"` and `"short_name"` in `web/site.webmanifest`; the text in `web/404.html`, `404-preview.*` and `login-background-*` |
| Community | The `:icerss:` emoji, the server icon and the social header |
| Deployment | Steam, Flathub (`metainfo-branding.xml`), app splash and About lockups, social card and repo header, wherever they show the wordmark or the name |
| GitHub | README banners and the release card template |
| Generator | `tools/generate.py`, which writes the name into the files above |

The copy in this repository includes
`services/backend-api/client/public/brand/favicon.svg`, so its
`<title>IceRSS</title>` is the one leftover a browser could show (as the
icon's accessible name). Once the kit is renamed, copy the three files from its
`brand/web/` again.

The wordmark and the Glacier theme tokens for the control panel come next,
once the renamed kit has an IceSignal wordmark.
