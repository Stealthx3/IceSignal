# Release checklist

Releases are the owner's: only the owner pushes a `v*` tag, publishes the draft release, or changes settings on GitHub. Anyone can work through the checks before that.

Pushing the tag starts [`release.yml`](../.github/workflows/release.yml). It builds and publishes the images first, then creates a **draft** release with the Compose and env files attached. So images are published before the draft is reviewed: finish *Before the tag* first.

## Before the tag

- [ ] Every check on the release commit in `main` has passed, the all-in-one image's smoke test and the e2e jobs included.
- [ ] **No release between two changes:** a release must not hold [#35](https://github.com/Stealthx3/IceSignal/pull/35) (the web app offers every feature to everyone) without the backend change that ends supporter plans. With supporters switched on and Paddle set up, the web app would offer webhook names and avatars, placeholders and external properties that the backend refuses or drops without a word. That backend change removes this line.
- [ ] A release candidate has run in the lab, updated from the previous release (if there is one).
- [ ] A fresh start with a custom PostgreSQL password works: set it before the first start as the README describes, then check that the migrations finish and the control panel opens.
- [ ] No secrets are published. Nothing in the repository, its history since the last release, the example files or the image holds a real token, password or key. The example session secret is refused at start-up.
- [ ] The README's install and update steps are ready for this version: the "no release yet" notes are gone (in `README.md` and `docker/app/README.md`), and the clone step checks out the new tag (`git clone --branch vX.Y.Z …`).
- [ ] The release notes say what an operator has to do before updating.
- [ ] Licence notices are complete (`reuse lint` passes), and the credit to MonitoRSS is still there.

## The tag

- [ ] The tag is `vX.Y.Z`, on the commit that was checked. **It exists before any image is published.** A release image's "Source code" link points to `/tree/vX.Y.Z`, which is how IceSignal offers its source under the AGPL. Never publish a release image by hand from an untagged commit.
- [ ] The workflow finished for all six images, on amd64 and arm64.

## Before publishing the draft

- [ ] Each image can be pulled without signing in. GitHub makes a new package private, so the owner may have to make each one public once.
- [ ] The attached `app-compose.yml` and `app-example.env` start a working instance with only the required settings filled in. So do `docker-compose.yml` and `example.env`.
- [ ] The "Source code" link in the control panel's footer opens the tag's page.
- [ ] The README, read at the tag, leads a new operator to this version.
- [ ] The generated release notes read well and name no upstream releases as IceSignal's.

## After publishing

- [ ] Follow the README on a clean machine, from the first step.
- [ ] Pull the image by its version and check that the control panel opens.
