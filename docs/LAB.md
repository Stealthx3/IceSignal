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
