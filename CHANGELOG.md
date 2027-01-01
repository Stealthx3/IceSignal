# Changelog

What operators need to know, newest first. Each release's full list of changes is on the [Releases page](../../releases).

## Unreleased

### Before you update

- **An install that still uses the session secret or salt from `.env.example` stops starting.** Those values were public, so anyone could forge a sign-in to an instance that used them. Set new ones in `.env`, then start again. Everyone signs in again once, and unused links in emails about a changed address stop working.

  ```sh
  openssl rand -hex 32   # BACKEND_API_SESSION_SECRET
  openssl rand -hex 8    # BACKEND_API_SESSION_SALT
  ```

  The backend also refuses a missing value, a secret under 32 characters, or a salt that isn't exactly 16. The all-in-one image makes its own and isn't affected.

### Changed

- The control panel no longer asks Google for the icons of the sites people follow. It shows the first letter of the site in a coloured circle instead.
- The control panel has no billing pages any more: no plans, checkout, billing settings or Patreon notices. A link to one of them shows "not found".
- The API has no billing routes any more, and the Paddle webhook is gone. An instance that took payments through Paddle no longer hears about them: cancel the subscriptions in Paddle itself. The stored records stay in the database.
- A workspace with a subscription record can be deleted. That doesn't cancel the subscription in Paddle.
- The message preview shows the browser's own emoji. It used to load a picture of each one from `twemoji.maxcdn.com`.
