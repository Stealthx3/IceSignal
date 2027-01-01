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

- **An instance that took payments through Paddle has to end the subscriptions in Paddle itself.** IceSignal no longer has billing: nobody can subscribe or cancel in it, and it no longer hears from Paddle. Paddle keeps charging until a subscription is cancelled there, while the person gets the same as everyone else. If you never set `BACKEND_API_PADDLE_KEY`, skip this.

  1. List the subscriptions that aren't cancelled. Run this in `mongosh`, in IceSignal's database:

     ```js
     for (const name of ["supporters", "workspaces"]) {
       db.getCollection(name)
         .find({
           "paddleCustomer.subscription.id": { $exists: true },
           "paddleCustomer.subscription.status": { $ne: "CANCELLED" },
         })
         .forEach((record) =>
           print(
             name,
             record._id,
             record.paddleCustomer.customerId,
             record.paddleCustomer.subscription.id,
             record.paddleCustomer.subscription.status,
           ),
         );
     }
     ```

  2. Cancel each of them in Paddle, and tell the people who pay.
  3. Delete the webhook in Paddle that points to `/api/v1/subscription-products/paddle-webhook` on your instance. That address is gone, so Paddle's calls to it fail.
  4. Remove the `BACKEND_API_PADDLE_*` settings. While one is still set, the backend logs a warning at every start.

  Patreon pledges go on until they are ended on Patreon.

### Changed

- The control panel no longer asks Google for the icons of the sites people follow. It shows the first letter of the site in a coloured circle instead.
- The control panel has no billing pages any more: no plans, checkout, billing settings or Patreon notices. A link to one of them shows "not found".
- The API has no billing routes any more, and billing and supporter plans are off whatever the settings say. Everyone gets every feature and the same limits. The stored records stay in the database.
- Deleting a workspace or an account is no longer refused because of a subscription. It doesn't cancel the subscription in Paddle. The log gets a warning with the Paddle customer and subscription IDs, so you can find it there.
- A control panel tab that was open during the update can show errors until it is reloaded.
- The message preview shows the browser's own emoji. It used to load a picture of each one from `twemoji.maxcdn.com`.
