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

  Before you update:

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

  2. Cancel each of them in Paddle, and tell the people who pay. The query prints only IDs; their addresses are in Paddle.

  After you updated:

  3. Delete the webhook in Paddle that points to `/api/v1/subscription-products/paddle-webhook` on your instance. That address is gone now, so Paddle's calls to it fail.
  4. Remove `BACKEND_API_ENABLE_SUPPORTERS` and the `BACKEND_API_PADDLE_*` settings. They do nothing any more. While one is still set, the backend logs a warning at every start.

  Patreon pledges go on until they are ended on Patreon.

- **The backend doesn't start with a limit of 0 or less.** This concerns `BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT`, `BACKEND_API_DEFAULT_MAX_USER_FEEDS` and `BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS`. 0 never meant "no limit": 0 articles per day meant no deliveries at all. If your `.env` has a 0 there, remove the line to get the new default, or set the number you want.

### Changed

- The control panel no longer asks Google for the icons of the sites people follow. It shows the first letter of the site in a coloured circle instead.
- The control panel has no billing pages any more: no plans, checkout, billing settings or Patreon notices. A link to one of them shows "not found".
- Supporter plans, Patreon and Paddle are gone from the backend, and the API has no billing routes any more. Everyone gets every feature, and the only limits are the ones you set for the whole instance: feeds per person (`BACKEND_API_DEFAULT_MAX_USER_FEEDS`), feeds per workspace (`BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS`, no limit unless set), articles per feed per day (`BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT`) and the refresh rate (`BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES`).
- **If your instance had supporters or paid workspaces, their feeds become slower and may deliver less.** At the first maintenance run after the update, by default within five minutes, every feed gets the instance's refresh rate and daily article limit. A refresh rate that someone chose for a feed stays. To keep what supporters had, set the instance's limits that high: they then apply to everyone. To let people choose a faster rate than the default, set `BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES`. Without it, the default is also the fastest rate anyone can choose.
- Without a setting, the limit is now 10,000 feeds per person (was 5) and 100,000 articles per feed per day (was 0, which meant no deliveries). `.env.example` and the all-in-one image already used these numbers.
- You can give one person more feeds than the rest. Their number in the `userfeedlimitoverride` collection is added to the limit per person, and it now counts on every instance. Before, it only counted with supporter plans on. It changes neither their refresh rate nor their daily articles, and it doesn't count for a workspace. There is no screen for it yet.
- The other settings for supporters, Patreon and supporter roles are ignored too. Remove them when it suits you; they don't stop the start. Supporter roles that the bot gave on Discord stay until you remove them there.
- A limit only refuses the next feed. Nothing turns a feed off for being over it any more, and a feed that was turned off for that stays off until someone turns it on.
- Stored supporter, Patreon and payment records stay in the database, and give nobody anything. When someone deletes their account, the records under their Discord ID are deleted with it.
- Deleting a workspace or an account is no longer refused because of a subscription. It doesn't cancel the subscription in Paddle. The log gets a warning with the Paddle customer and subscription IDs, so you can find it there.
- The Discord bot no longer needs RabbitMQ or gives out supporter roles. `BOT_PRESENCE_RABBITMQ_URL` and `BOT_PRESENCE_SUPPORTER_GUILD_ID` do nothing any more and can be removed.
- Opening a feed's logs no longer requests a source that keeps failing while IceSignal is waiting to try it again. Before, each look at the logs sent a request and moved the next automatic attempt further away.
- A control panel tab that was open during the update can show errors until it is reloaded.
- The message preview shows the browser's own emoji. It used to load a picture of each one from `twemoji.maxcdn.com`.
