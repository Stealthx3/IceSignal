# Lab

IceSignal is built, run and tested only inside a libvirt lab guest (VM Lab Standard v1.4), never on the host. `scripts/lab.sh` is a shim for icesuite-devkit's `icesuite lab`, at the version pinned in `.icesuite.json`.

## The guest

`lab.env` describes it: `lab-icesignal-main`, a Debian 13 overlay in the `VMDisks` storage pool (never libvirt's `default` pool), with 6 vCPUs, 12 GB of memory and a 40 GB disk. The builds need the memory: the control panel and backend-api compile in one image.

## Use

```sh
scripts/lab.sh doctor          # check the host
scripts/lab.sh up              # create or start the guest
scripts/lab.sh run 'npm ci'    # push the working tree (without .git), then run a command in it
scripts/lab.sh exec 'docker compose ps'
scripts/lab.sh down            # shut it down at the end of each work unit
```

Machine-specific values (base volumes, network, SSH key, the guest limit) come from the machine's own configuration outside the repository. IceSuite allows at most three of its own guests running at once.

## Inside the guest

The guest needs Node 24, which the Dockerfiles use, and Docker with the Compose plugin for image builds, `test.sh` suites and the stack. Install Node from the official nodejs.org tarball and check its `SHASUMS256.txt`. Install Docker from Debian's packages.

The all-in-one image builds with BuildKit, so the guest also needs Debian's `docker-buildx` package. If `docker buildx` or `docker compose` reports "is not a docker command", check that `~/.docker` belongs to the lab user: the CLI skips its plugins when it can't read that directory.

## Results to compare with

Measured in `lab-icesignal-main` (6 vCPUs, 12 GB of memory) on 31 Dec 2026 with the all-in-one image. The runs used placeholder Discord values, and a fixtures container on the compose network served the feeds and stood in for Discord. Datastore images were already pulled, so the times don't include downloads.

| Measure | Run 1, `main` at `e02ff44` | Run 2, `main` at `b49e192` |
|---|---|---|
| Image size (`ghcr.io/stealthx3/icesignal`) | 460 MB | 460 MB |
| Clean image build | 171 s | not measured (cached layers) |
| Fresh `docker compose up -d` → app healthy | 31 s | 33 s |
| `docker compose restart app` → healthy | 13 s, not counting the stop | 27 s, with a stop of about 10 s |
| `down`, then `up` on the same volumes → healthy | 16–17 s | 31 s |
| `docker stop`, default 10 s limit | not measured | 10.6 s, killed (exit 137) |
| Memory at idle, app container (six services) | 339–360 MiB | 333 MiB |
| Memory at idle, MongoDB / RabbitMQ / Postgres / Redis | 161 / 132–144 / 24–46 / 8–9 MiB | 135 / 128 / 23 / 8 MiB |
| Memory at idle, whole stack | about 0.7 GiB | about 0.6 GiB |

The `up` times aren't strictly comparable. Run 1 started its clock on the later `up`s after the command returned, which is after the datastores are healthy; run 2 counts from the start of the command.

Run 1 checked:
- health and the control panel;
- that only `127.0.0.1:8000` is published;
- the secrets' file modes, and that Postgres sees only its password file;
- that secrets and data survive a restart and a down/up;
- an RSS feed, a JSON Feed and a GitHub releases feed, through to a test delivery reaching Discord's message endpoint;
- that missing or malformed settings stop start-up with a clear message.

It found that adapters never saw rate-limit headers, a bad bot token crash-looped against Discord, malformed URLs were accepted, and a wrong Postgres password failed slowly. #25 fixed those.

Run 2 checked #25's last changes:
- **Postgres settings**, against an external server that accepts only TLS connections: the two per-service URIs with no bundled Postgres, a base URI with `?sslmode=require`, a wrong password in one service's URI (named in the message) and a URI that doesn't parse.
- **Restart backoff:** a service that exits 0 at once waits 2, 4, 8, 16, then 32 s. A SIGKILL counts as a failure, an s6 stop or restart doesn't, and a run of over two minutes resets the count. A stop during the wait takes 0.05 s and leaves no `sleep` behind.

It found that every container stop ran into Docker's 10 s limit. The services had all stopped within about 0.3 s, but `S6_KILL_GRACETIME` then waited a fixed 10 s. With it at 1 s, `docker stop` takes 1.5 s and exits 0.
