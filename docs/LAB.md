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

Measured in `lab-icesignal-main` (6 vCPUs, 12 GB of memory) on 31 Dec 2026, building the all-in-one image from `main` at `e02ff44`. The run used placeholder Discord values, and a fixtures container on the compose network served the feeds and stood in for Discord. Datastore images were already pulled, so the times don't include downloads.

| Measure | Result |
|---|---|
| Image size (`ghcr.io/stealthx3/icesignal`) | 460 MB |
| Clean image build | 171 s (93 s for a rebuild with warm layers) |
| Fresh `docker compose up -d` → app healthy | 31 s |
| `docker compose restart app` → healthy | 13 s |
| `down`, then `up` on the same volumes → healthy | 16–17 s |
| Memory at idle, app container (six services) | 339–360 MiB |
| Memory at idle, MongoDB / RabbitMQ / Postgres / Redis | 161 / 132–144 / 24–46 / 8–9 MiB |
| Memory at idle, whole stack | about 0.7 GiB |

The run checked:
- health and the control panel;
- that only `127.0.0.1:8000` is published;
- the secrets' file modes, and that Postgres sees only its password file;
- that secrets and data survive a restart and a down/up;
- an RSS feed, a JSON Feed and a GitHub releases feed, through to a test delivery reaching Discord's message endpoint;
- that missing or malformed settings stop start-up with a clear message.

The run also found the problems fixed in the lab-findings PR: adapters never saw rate-limit headers, a bad bot token crash-looped against Discord, malformed URLs were accepted, and a wrong Postgres password failed slowly.
