// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// Waits until Postgres accepts IceSignal's credentials, before migrations run.
// While Postgres is starting it retries; a refused password or user fails at
// once with a message that names the setting, instead of a long run of
// migration retries.
"use strict";

const { createRequire } = require("node:module");
const appRequire = createRequire("/usr/src/app/package.json");
const { Client } = appRequire("pg");

const base = process.env.ICESIGNAL_POSTGRES_URI;
if (!base) {
  console.error("postgres-check: ICESIGNAL_POSTGRES_URI is not set");
  process.exit(1);
}

// The maintenance database always exists; the services create their own.
const uri = `${base.replace(/\/+$/, "")}/postgres`;
const deadline = Date.now() + Number(process.env.ICESIGNAL_POSTGRES_WAIT_MS || 180000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// 28P01 invalid_password, 28000 invalid_authorization_specification.
const FATAL = new Set(["28P01", "28000"]);

(async () => {
  for (;;) {
    const client = new Client({ connectionString: uri, connectionTimeoutMillis: 5000 });
    try {
      await client.connect();
      await client.query("SELECT 1");
      await client.end();
      console.log("postgres-check: Postgres is ready");
      return;
    } catch (error) {
      await client.end().catch(() => {});
      if (FATAL.has(error.code)) {
        console.error(
          `postgres-check: Postgres refused the credentials (${error.message}). ` +
            "Check the password in ICESIGNAL_POSTGRES_URI, or, with the bundled " +
            "Postgres, that its volume was created with the generated password.",
        );
        process.exit(1);
      }
      if (Date.now() > deadline) {
        console.error(`postgres-check: giving up: ${error.message}`);
        process.exit(1);
      }
      console.log(`postgres-check: waiting for Postgres (${error.message})`);
      await sleep(3000);
    }
  }
})();
