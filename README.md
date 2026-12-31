# MonitoRSS (formerly Discord.RSS)

Delivers highly-customized news feeds to Discord!

- [MonitoRSS (formerly Discord.RSS)](#monitorss-formerly-discordrss)
  - [Get Started](#get-started)
    - [Self Host](#self-host)
      - [Configure Feed Network Access](#configure-feed-network-access)
      - [Customize Site Domain](#customize-site-domain)
      - [Enable Email Notifications](#enable-email-notifications)
      - [Link to Your Own Pages](#link-to-your-own-pages)
      - [Enable Reddit Authorizations](#enable-reddit-authorizations)
      - [Updating](#updating)
        - [Major Version Updates](#major-version-updates)
  - [Migrating from v6](#migrating-from-v6)
    - [Converting Legacy Feeds](#converting-legacy-feeds)

## Get Started

### Self Host

Docker is required to easily coordinate and run multiple services at once.

> [!NOTE]
>  General knowledge of how Docker, Docker volumes, and docker compose works is highly recommended to avoid accidental data loss

> [!NOTE]
> Request history and delivery logs stored in PostgreSQL are not meant to be persistent forever. They may be removed when PostgreSQL versions are upgraded.

> [!IMPORTANT]
> IceSignal has no release yet, so there are no published images and the steps below can't finish: `docker compose up -d` needs a release version. To try IceSignal now, [build the all-in-one image yourself](docker/app/README.md#building-it-yourself).

1. Install [Docker Engine](https://docs.docker.com/engine/install/)
2. Install [Docker Compose](https://docs.docker.com/compose/install/)
3. Clone IceSignal's repository and enter its directory:

   ```sh
   git clone https://github.com/Stealthx3/IceSignal.git
   cd IceSignal
   ```

4. Create a Discord application through [Discord's developer portal](https://discord.com/developers/applications) if you do not already have one
5. Create a copy of `.env.example` and name it `.env`
6. Replace all relevant values in the `.env` file with your own values
   1. If you have your own MongoDB instance, set `BACKEND_API_MONGODB_URI` to your MongoDB URI. Workspaces need it to be a [replica set](#mongodb-replica-set)
   2. Add your email at the end of `FEED_REQUESTS_FEED_REQUEST_DEFAULT_USER_AGENT` for feed hosts to be able to contact you if you violate their usage policies. For example, `IceSignal [Self-Hosted]/1.0 you@example.com`.
   3. Replace all instances of "BOT_TOKEN_HERE" with your Discord bot application token
   4. Replace all instances of "BOT_CLIENT_ID_HERE" with your Discord bot application ID
   5. Replace all instances of "BOT_CLIENT_SECRET_HERE" with your Discord bot application secret
   6. Set `BACKEND_API_SESSION_SECRET` to the output of `openssl rand -hex 32`
   7. Set `BACKEND_API_SESSION_SALT` to the output of `openssl rand -hex 8`
   8. Add `http://localhost:8000/api/v1/discord/callback-v2` to the list of redirect URIs in your Discord application in the OAuth2 page
7. Run `docker compose up -d` (to use your own database password, [set it first](#database-password-and-ports)). Make sure all containers, except `mongo-replica-set` and those with "migration" in it, are running via `docker ps`.
   - If you run into issues with network timeouts, pass the parallel flag to only build 1 container at once: `docker compose --parallel 1 up -d`
   - `mongo-replica-set` and any containers ending in `-migration` finish and stop, so they do not need to be running
   - If it stops with `service "feed-requests-postgres-migration" didn't complete successfully` or a similar line, `docker compose logs feed-requests-postgres-migration` (with the name from your message) shows why. A wrong password or address in `.env` is the usual cause. Correct it and run `docker compose up -d` again
   - If any containers are failing to start, troubleshoot by getting the last few logs for the container with `docker logs <container_name or ID> --tail 100`
8. Access the control panel via http://localhost:8000

#### Database Password and Ports

The Compose files don't publish the ports of MongoDB, PostgreSQL, Redis or RabbitMQ, so only the other containers can reach them. **Never publish these ports** (don't add `ports:` to those services): their default passwords are public, and MongoDB and Redis have none.

To set your own PostgreSQL password on a new install, do it before the first start. Generate one with `openssl rand -hex 32`, then add these lines to `.env`, with your password in all three:

```env
POSTGRES_PASSWORD=YOUR_PASSWORD
FEED_REQUESTS_POSTGRES_URI=postgres://postgres:YOUR_PASSWORD@feed-requests-postgres-db:5432/feedrequests
USER_FEEDS_POSTGRES_URI=postgres://postgres:YOUR_PASSWORD@feed-requests-postgres-db:5432/userfeeds
```

PostgreSQL reads `POSTGRES_PASSWORD` only when it creates its data. On an existing install, changing these lines alone locks the services out.

#### MongoDB Replica Set

The Compose files run MongoDB as a replica set with one member, because workspaces need transactions and MongoDB has those only on a replica set. The `mongo-replica-set` container sets it up at every start, and changes nothing once it is in place. `docker compose logs mongo-replica-set` shows what it did.

**If you already have data**, it stays where it is, and you don't have to change your `.env`:

1. Back up your MongoDB data
2. Stop everything with `docker compose down` (without `-v`, which deletes your data)
3. Get the new Compose files and run `docker compose up -d`

**To go back to an older Compose file**, run `docker compose down` first, then start with the older file. Your data opens as before, but MongoDB no longer deletes expired records, such as old delivery records, until it runs as a replica set again.

If you use your own MongoDB instance without a replica set, IceSignal still runs, but nobody can create a workspace, and only one backend process may run or feed limits can be exceeded.

#### Configure Feed Network Access

By default, MonitoRSS can fetch public feeds but blocks addresses on private networks. To allow feeds on a private network, add its IP range to `.env`:

```env
FEED_REQUESTS_ALLOWED_FEED_IP_RANGES=10.20.0.0/16
```

Use the narrowest range that covers the feeds you need. Anyone who can submit a feed URL can request addresses in the allowed range.

Two additional settings are available:

- `FEED_REQUESTS_ALLOWED_EXTERNAL_IP_RANGES` allows MonitoRSS to fetch content from article-linked pages in the listed ranges.
- `FEED_REQUESTS_BLOCKED_IP_RANGES` blocks the listed ranges for both feeds and article-linked pages, even if they are otherwise allowed.

These settings accept comma-separated CIDR ranges. If your network uses public IP addresses for internal systems, add those ranges to the blocklist unless users should be able to reach them.

#### Limit the Size and Time of Requests

- `FEED_REQUESTS_MAX_FEED_SIZE_MB` (default `10`): a larger feed counts as a failing request, and the control panel names this setting from the first time on. Only a feed that stays too large for 14 days is turned off, like any other failing feed. Its owner can then re-enable it in the control panel.
- `FEED_REQUESTS_MAX_ARTICLE_PAGE_SIZE_MB` (default `5`): for pages that articles link to, which external properties read. The article is sent without the properties of a larger page.
- `FEED_REQUESTS_REQUEST_TIMEOUT_MS` (default `15000`): the total time for one request, the download included.

Both sizes count what is downloaded and what it unpacks to. The `feed-requests` service logs a warning for each refused feed or page, and for each article page it skips because a site's request limit is reached. Feeds and article pages share that limit, but today only two sites have one: `data.sec.gov` and `nasdaq.com`.

Article pages of every site are requested at most two at a time, across all feeds, with a pause of half a second after each one. A page that waits longer than 20 seconds is skipped with a warning, and its article is sent without the external properties. The site is the exact host name in the article's link; redirects aren't counted. Feeds don't wait for this.

##### Memory

Many requests run at the same time: with the default settings up to 75 scheduled feeds (3 batches of 25) and 500 article pages (100 deliveries of 5). If all of them had the largest size, their downloads alone would take about 3.2 GB, and several times that while they are processed. No compose file here sets a memory limit.

`FEED_REQUESTS_MAX_LARGE_BODIES_MB` (default `100`) therefore limits all feeds and pages over 256 KB together, while `feed-requests` downloads and stores them. Each counts with the largest size allowed for its kind, so by default 10 large feeds or 20 large pages run at once. The others wait, and the wait doesn't count towards their time limit. Expect up to about four times this value in memory at the worst moment, because a text exists in several forms while it is stored. Smaller feeds and pages don't wait; at the default settings they add at most about 150 MB, again up to four times. Lower the value on a small server.

The limit doesn't cover feeds that are read back from the cache for delivery, nor the memory `user-feeds` needs to read feeds and pages.

#### Customize Site Domain

1. Set up your domain to point to the server running the control panel on localhost
2. Update all references to `http://localhost:8000` in your `.env` to your desired domain. For example, `https://mynewdomain.com`.
3. Add `{DOMAIN_HERE}/api/v1/discord/callback-v2` to the list of redirect URIs in your Discord application in the OAuth2 page, replacing `{DOMAIN_HERE}` with the value you set in step 1

#### Enable Email Notifications

While email notifications are available so that you may get notified when feeds are disabled for various reasons (permission erorrs, request errors, etc), credentials must be set to be able to send them out. Set the three variables below with your email provider's SMTP settings in your env file:

- `BACKEND_API_SMTP_HOST`
- `BACKEND_API_SMTP_USERNAME`
- `BACKEND_API_SMTP_PASSWORD`

Plus exactly one of the following (config validation fails on boot if SMTP is configured without one of these):

- `BACKEND_API_SMTP_FROM_DOMAIN`: your sending domain only (e.g. `mydomain.com`). MonitoRSS will send from distinct per-purpose addresses on this domain such as `alerts@mydomain.com` (feed/connection alerts) and `noreply@mydomain.com` (email verification). Recommended.
- `BACKEND_API_SMTP_FROM`: a full RFC 5322 sender (e.g. `"MyService" <mail@mydomain.com>`). Used verbatim for every outbound email. Use this only if your SMTP provider restricts you to a single fixed sender address. Takes precedence over `BACKEND_API_SMTP_FROM_DOMAIN`.

Make sure to opt into email notifications in the control panel's user settings page afterwards.

#### Link to Your Own Pages

If you run IceSignal for other people, these optional settings in `.env` add links to the control panel's footer. Each must be an `http://` or `https://` URL.

- `BACKEND_API_PRIVACY_POLICY_URL` and `BACKEND_API_TERMS_URL`: also shown in emails.
- `BACKEND_API_SUPPORT_URL`: also shown in the account menu and the bot's `/help` reply.
- `BACKEND_API_SOURCE_URL`: where the "Source code" link goes. It defaults to IceSignal's repository. If you run a modified version, publish your source and set this to it: section 13 of the AGPL has you offer it to the people who use your instance.

#### Enable Reddit Authorizations

1. Create a Reddit application at https://www.reddit.com/prefs/apps as a "web app".
2. Add `{DOMAIN_HERE}/api/v1/reddit/callback` to the list of redirect URIs in your Reddit application settings, replacing `{DOMAIN_HERE}` with your domain that you're using to access the control panel.
3. Copy the redirect URI you just added and set it as `BACKEND_API_REDDIT_REDIRECT_URI` in your `.env` file.
4. Copy the Reddit application's client ID (under "web app" label) and set it as `BACKEND_API_REDDIT_CLIENT_ID` in your `.env` file.
5. Copy the Reddit application's secret and set it as `BACKEND_API_REDDIT_CLIENT_SECRET` in your `.env` file.
6. Set `BACKEND_API_ENCRYPTION_KEY_HEX` in your `.env` file to the output of `openssl rand -hex 32`. If you already have a key, you can keep it. Changing it makes the stored Reddit connections unreadable, so people would have to connect Reddit again.

#### Updating

Releases will follow [semantic versioning](https://semver.org/) and be published on the [Releases page](../../releases). There is none yet. Once there is, to update:

1. Back up your MongoDB data as a precaution (regular backups are a good idea regardless)
2. Stop containers with `docker compose rm --stop -f`
3. Run `git pull` to get the latest Compose files, review the release notes, and apply any required configuration changes to your own Compose file. Set the version to run in `.env` using `ICESIGNAL_VERSION` (e.g., `ICESIGNAL_VERSION=0.1.0`). It has no default, so Compose stops if it is unset. Coming from upstream MonitoRSS? Rename `MONITORSS_VERSION` to `ICESIGNAL_VERSION`; IceSignal's versions start again at 0.x.
4. Pull latest images with `docker compose pull`
5. Start containers with `docker compose up -d`

##### Major Version Updates

Breaking changes to the application and example Compose configuration may happen between major versions. Read the upgrade instructions in the [release notes](../../releases) before upgrading. The release example is a starting point: maintain your own configuration and apply relevant changes without overwriting local settings or volumes.

## Development

`docker-compose.dev.yml` runs every service from the source in this repository, with its own volumes. It uses the same ports and RabbitMQ container name as the self-hosted setup, so stop that first.

1. Copy `.env.example` to `.env.local` and replace the Discord values, as in the self-hosting steps above. In the Discord developer portal, add `http://localhost:8000/api/v1/discord/callback-v2` as a redirect
2. Run `docker compose -f docker-compose.dev.yml up -d --build`
3. Open http://localhost:3000. The API is on http://localhost:8000

To copy your changes into the running containers as you save, leave `docker compose -f docker-compose.dev.yml watch` running.

## Migrating from v6

If you've been using MonitoRSS v6 (used by the repo https://github.com/synzen/MonitoRSS-Clone), then these are instructions to migrate off of that repo to use the latest changes.

It's recommended that you don't delete your v6 files until you've confirmed that all your feeds are working as expected post-migration.

1. Follow the instructions above to self host. The old [clone repo](https://github.com/synzen/MonitoRSS-Clone) is no longer used or maintained.
2. In your `.env` file, set `BACKEND_API_MONGODB_URI` to your MongoDB URI
3. Run `docker compose --parallel 1 up -d`
   - If you run into issues with network timeouts, pass the parallel flag to only build 1 container at once: `docker compose --parallel 1 up -d`
4. Convert legacy feeds to personal feeds using the migration script below. Legacy feed articles will not be fetched/delivered until they are converted.
5. After verifying that all is working as expected, you may delete your v6 files.

### Converting Legacy Feeds

Legacy feeds must be converted to personal feeds before they will deliver articles. After starting up all containers, run the migration script:

```bash
# Enter the monolith container
docker compose exec monolith sh

# Dry run first to preview (replace YOUR_DISCORD_USER_ID)
node dist/scripts/migrate-all-legacy-feeds.js --user YOUR_DISCORD_USER_ID --guild "*" --dry-run

# Run the actual migration
node dist/scripts/migrate-all-legacy-feeds.js --user YOUR_DISCORD_USER_ID --guild "*"
```

| Option | Required | Description |
|--------|----------|-------------|
| `--user <id>` | Yes | Discord user ID to own all converted feeds |
| `--guild <ids>` | Yes | Comma-separated guild IDs, or `*` for all guilds |
| `--dry-run` | No | Preview without database changes |

## Licence

IceSignal is a fork of [MonitoRSS](https://github.com/synzen/MonitoRSS). It was forked on 27 December 2026 from upstream commit `b373a89`, and keeps MonitoRSS's history. IceSignal is licensed under the [GNU Affero General Public License v3.0 or later](LICENSE), copyright (c) 2026 IceSignal contributors. The code it inherited from MonitoRSS (copyright 2017–2026 MonitoRSS contributors) was released under the MIT License, and upstream's notice is kept in [`LICENSES/MIT.txt`](LICENSES/MIT.txt). The shared packages in `packages/` stay MIT. The IceSignal mark is IceSuite brand art under [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt) (credit: IceSuite). [`REUSE.toml`](REUSE.toml) records the licence of every file, and [`NOTICE`](NOTICE) has the details. Thanks to the MonitoRSS contributors.
