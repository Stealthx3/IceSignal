# Vendored: discord-rest

This package is a copy of [synzen/discord-rest](https://github.com/synzen/discord-rest), which upstream MonitoRSS used from npm as `@synzen/discord-rest` 0.7.0-beta.17.

- **Source:** branch `dev` at `cf0d953a`, "Replace undici with @discordjs/rest (#2)" (21 Oct 2026). Its tree is identical to `feat/discordjs-rest` at `b1150c6`, and its `package.json` is version 0.7.0-beta.17, the version that was in IceSignal's lockfile.
- **Licence:** MIT, copyright (c) 2020 Michael T. The notice is in `LICENSE`, unchanged.
- **Copied unchanged:** `src/`, `test/`, `examples/`, `README.md`, `LICENSE`. The README still shows the npm name, because it is upstream's documentation.
- **Changed:**
  - `package.json` is renamed to `@icesignal/discord-rest` and marked private. It builds with `prepare` like the other packages, outputs to `build/` instead of `dist/`, and drops the lint script and its ESLint dependencies.
  - `tsconfig.json` and `tsconfig.test.json` use `build` in place of `dist`.
- **Left out:** `Dockerfile`, `docker-compose.test.yml`, `eslint.config.mjs`, `package-lock.json` (the root lockfile covers this workspace) and `.gitignore` (replaced by the one `packages/contracts` uses).

From here on, IceSignal changes this package in place. Note each change to upstream's code in this file.
