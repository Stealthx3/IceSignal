// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// Waits until Postgres accepts the credentials the services will use, before
// migrations run. It checks FEED_REQUESTS_POSTGRES_URI and
// USER_FEEDS_POSTGRES_URI (env.sh derives them from ICESIGNAL_POSTGRES_URI
// unless they are set), each server once, against its maintenance database:
// the services create their own databases. While Postgres is starting it
// retries; a refused password or user, or a URI that doesn't parse, fails at
// once with a message naming the variable.
"use strict";

const { createRequire } = require("node:module");
const appRequire = createRequire("/usr/src/app/package.json");
const { Client } = appRequire("pg");

const VARIABLES = ["FEED_REQUESTS_POSTGRES_URI", "USER_FEEDS_POSTGRES_URI"];
const deadline = Date.now() + Number(process.env.ICESIGNAL_POSTGRES_WAIT_MS || 180000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// 28P01 invalid_password, 28000 invalid_authorization_specification.
const FATAL = new Set(["28P01", "28000"]);

/** The same server, credentials and options, on the "postgres" database. */
function maintenanceUri(name, value) {
  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URI`);
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error(`${name} must start with postgres:// or postgresql://`);
  }

  url.pathname = "/postgres";

  return url.toString();
}

// One check per server: both services usually share one.
const targets = new Map();

for (const name of VARIABLES) {
  const value = process.env[name];

  if (!value) {
    console.error(`postgres-check: ${name} is not set`);
    process.exit(1);
  }

  let uri;

  try {
    uri = maintenanceUri(name, value);
  } catch (error) {
    console.error(`postgres-check: ${error.message}`);
    process.exit(1);
  }

  const names = targets.get(uri) ?? [];
  names.push(name);
  targets.set(uri, names);
}

async function check(uri, names) {
  const label = names.join(" and ");

  for (;;) {
    const client = new Client({ connectionString: uri, connectionTimeoutMillis: 5000 });

    try {
      await client.connect();
      await client.query("SELECT 1");
      await client.end();
      console.log(`postgres-check: Postgres for ${label} is ready`);

      return;
    } catch (error) {
      await client.end().catch(() => {});

      if (FATAL.has(error.code)) {
        console.error(
          `postgres-check: Postgres refused the credentials in ${label} (${error.message}). ` +
            "Check the user and password there (or in ICESIGNAL_POSTGRES_URI, which they " +
            "default from). With the bundled Postgres, check that its volume was created " +
            "with the generated password.",
        );
        process.exit(1);
      }

      if (Date.now() > deadline) {
        console.error(`postgres-check: giving up on ${label}: ${error.message}`);
        process.exit(1);
      }

      console.log(`postgres-check: waiting for Postgres for ${label} (${error.message})`);
      await sleep(3000);
    }
  }
}

(async () => {
  for (const [uri, names] of targets) {
    await check(uri, names);
  }
})();
