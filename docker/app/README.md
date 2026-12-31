# The all-in-one app image

`ghcr.io/stealthx3/icesignal` runs every IceSignal Node service in one
container under [s6-overlay](https://github.com/just-containers/s6-overlay):

| s6 service | What it is |
|---|---|
| `init-icesignal` | One-time startup: checks settings, generates secrets, sets up MongoDB's replica set, runs the Postgres migrations |
| `svc-backend-api` | The control panel and its API, on port 8000 |
| `svc-schedule-emitter` | Schedules feed refreshes |
| `svc-feed-requests` | Fetches feeds (internal port 5001) |
| `svc-user-feeds` | Parses feeds and delivers articles (internal port 5000) |
| `svc-discord-rest-listener` | Sends queued requests to Discord |
| `svc-bot-presence` | The bot's Discord presence |

MongoDB, Postgres, Redis and RabbitMQ run in their own containers.
[`compose.yml`](compose.yml) runs all five containers together.

## Running it

1. Copy [`example.env`](example.env) to `.env` next to `compose.yml`.
2. Fill in the six values: `ICESIGNAL_VERSION` plus the five settings:
   - `ICESIGNAL_DISCORD_BOT_TOKEN`
   - `ICESIGNAL_DISCORD_CLIENT_ID`
   - `ICESIGNAL_DISCORD_CLIENT_SECRET`
   - `ICESIGNAL_DOMAIN`
   - `ICESIGNAL_CONTACT_EMAIL`
3. In the Discord developer portal, add
   `https://<domain>/api/v1/discord/callback-v2` as an OAuth2 redirect.
4. Run `docker compose up -d`. Serve port 8000 through your HTTPS proxy.
   Compose publishes it on `127.0.0.1` only; set `ICESIGNAL_BIND=0.0.0.0` if
   the proxy runs on another machine.

### Building it yourself

There is no release yet, so there is no published image either. To run
IceSignal from the source, build the image from the repository root:

```sh
docker buildx build --load --build-arg ICESIGNAL_VERSION=local \
  -t icesignal:local -f docker/app/Dockerfile .
```

Then follow the steps above in `docker/app/`, with these two lines in `.env`:

```env
ICESIGNAL_IMAGE=icesignal
ICESIGNAL_VERSION=local
```

`main` changes daily and may break between commits. Don't use it for an
instance other people depend on.

### Release files

Each release attaches this compose file and env file with that release's
version already written in (`app-compose.yml` and `app-example.env`).

## Settings

[`/etc/icesignal/env.sh`](rootfs/etc/icesignal/env.sh) turns the five settings
into the variables each service reads. Every service variable from the
separate-service setup (`BACKEND_API_*`, `FEED_REQUESTS_*`, `USER_FEEDS_*` and
so on) can still be set in `.env`. A value you set always wins over the
derived one.

| Optional setting | Default |
|---|---|
| `ICESIGNAL_PUBLIC_URL` | `https://$ICESIGNAL_DOMAIN`. Session cookies are marked secure when it starts with `https://` |
| `ICESIGNAL_MONGODB_URI` | `mongodb://mongo:27017/rss?replicaSet=dbrs` |
| `ICESIGNAL_POSTGRES_URI` | `postgres://postgres:<generated>@postgres:5432`, with no database name; the services add `/feedrequests` and `/userfeeds` before any query string, so `…:5432?sslmode=require` works. That mode also checks the server's certificate: for one signed by a private CA, mount the CA file and set `NODE_EXTRA_CA_CERTS` to it. `sslmode=no-verify` encrypts without checking |
| `ICESIGNAL_REDIS_URI` | `redis://redis:6379` |
| `ICESIGNAL_RABBITMQ_URI` | `amqp://guest:guest@rabbitmq:5672` |
| `ICESIGNAL_PRIVACY_URL`, `ICESIGNAL_TERMS_URL` | not set. Your own privacy policy and terms, shown in the control panel's footer and in emails |
| `ICESIGNAL_SUPPORT_URL` | not set. Your own support page or Discord invite, shown in the footer, the account menu and the bot's `/help` reply |
| `ICESIGNAL_SOURCE_URL` | IceSignal's repository, at this release's tag. The footer's "Source code" link. **Set it if you run a modified version:** see below |
| `BACKEND_API_SMTP_*` | not set. Your email provider's settings, [listed in the main README](../../README.md#enable-email-notifications). Without them nobody can verify an email address, which creating or joining a workspace needs |
| `ICESIGNAL_PORT` | `8000`, the published host port (compose only) |
| `ICESIGNAL_BIND` | `127.0.0.1`, the host address the port is published on (compose only) |

Feed requests go out with the user-agent
`IceSignal/<version> (+<public URL>; <contact email>)`.

### If you change IceSignal's code

IceSignal is licensed under the AGPL. If you run a modified version and other
people use it, section 13 of the licence has you offer them the source of your
version. Publish it and set `ICESIGNAL_SOURCE_URL` to where it is. The
"Source code" link in the footer can point elsewhere, but it can't be removed
with an empty value.

## Secrets

Nothing secret ships in the env file. On first start,
[`icesignal-init-secrets`](rootfs/usr/local/bin/icesignal-init-secrets)
generates the following and keeps them in the `icesignal-data` volume under
`/data/secrets`:

- the session secret and salt;
- the encryption key;
- the two internal API keys;
- the Postgres password.

Later starts reuse them. Compose runs it as the `secrets` service before
Postgres starts, and it also writes a copy of the Postgres password into the
`postgres-secret` volume. That volume is the only one Postgres mounts
(`POSTGRES_PASSWORD_FILE`), so Postgres can't read the other secrets.

Back the `icesignal-data` volume up with the databases. Losing it loses the
encryption key, and with it anything stored encrypted with that key (such as
connected Reddit accounts' tokens), which then has to be connected again. It
also signs everyone out, and you'd have to reset the Postgres password by
hand.

The datastores have no published ports and are reachable only on the compose
network. MongoDB, Redis and RabbitMQ run without passwords there, as in the
separate-service setup.

The services inside the app container run as root, as upstream's images do.
The container holds only IceSignal's own processes and publishes one port;
running each service as its own user is a later hardening step.

## Health and logs

The container is healthy when the control panel's API, `user-feeds` and
`feed-requests` all answer (`icesignal-healthcheck`). The datastores have
their own health checks, and the app waits for them. Logs from every service
go to the container's output (`docker compose logs app`).

If a service exits, s6 restarts it. A service that keeps failing at once (a
wrong Discord bot token, for example) waits longer before each restart: 2, 4,
8 seconds and so on, up to 5 minutes, so it doesn't flood Discord with
invalid requests. The log says how long it waits.

If the startup step fails, the container stops and the reason is in its log.
That covers a missing or malformed setting (a public URL without `http://` or
`https://`, a domain with a scheme or path, a contact address without `@`, a
Discord client ID that isn't digits), a database that never came up, and a
Postgres password that Postgres refuses.

## Moving existing data in

Keep the MongoDB database name `rss` and the RabbitMQ queue names. With them
unchanged, an existing MonitoRSS install moves over by swapping images, with
no data migration:

- **Point at the existing datastores.** Set `ICESIGNAL_MONGODB_URI` and
  `ICESIGNAL_POSTGRES_URI`, or reuse their volumes in `compose.yml`.
- **Make MongoDB a replica set.** It has to run as one (`--replSet dbrs`); the
  app initiates a single-node set on first start if it isn't one yet. A URI
  that names several hosts, or a `mongodb+srv://` URI, is taken to be a set
  you already run, and is left alone.

For IceRSS, rehearse in a lab guest against a copy of its databases first. The
production cutover is the owner's step.

## Development

Development keeps one container per service: see
[Development](../../README.md#development) in the main README. To build this
image yourself, see [Building it yourself](#building-it-yourself).

CI's `App image` workflow builds the image, starts the whole compose stack
with placeholder Discord values and waits for it to turn healthy, including
after a restart.
