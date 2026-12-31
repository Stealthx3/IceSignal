// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// Makes sure MongoDB runs as a replica set, which the backend's transactions
// need. A single-node set named in the URI (replicaSet=dbrs by default) is
// initiated once, with the URI's host as its only member; an existing set is
// left alone. Retries while MongoDB is still starting.
"use strict";

const { createRequire } = require("node:module");
const appRequire = createRequire("/usr/src/app/package.json");
const { MongoClient } = appRequire("mongodb");

const uri = process.env.BACKEND_API_MONGODB_URI;
if (!uri) {
  console.error("mongo-replica-set: BACKEND_API_MONGODB_URI is not set");
  process.exit(1);
}

// WHATWG URL rejects MongoDB's multi-host form (mongodb://a:1,b:2/db), so
// split the URI by hand: scheme, credentials, hosts, path, query.
const match = /^(mongodb(?:\+srv)?:\/\/)(?:([^@/]*)@)?([^/?]*)(\/[^?]*)?(?:\?(.*))?$/.exec(uri);
if (!match) {
  console.error("mongo-replica-set: BACKEND_API_MONGODB_URI is not a MongoDB URI");
  process.exit(1);
}
const [, scheme, credentials, hostList, path, query] = match;
const params = new URLSearchParams(query || "");
const setName = params.get("replicaSet");
const hosts = hostList.split(",");
const host = hosts[0];
const isSrv = scheme === "mongodb+srv://";
const deadline = Date.now() + Number(process.env.ICESIGNAL_MONGO_WAIT_MS || 180000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function attempt() {
  // A set given by several hosts or by SRV already exists: managing it is
  // the operator's job, so only check that it answers.
  if (isSrv || hosts.length > 1) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    try {
      await client.connect();
      await client.db("admin").command({ ping: 1 });
      console.log("mongo-replica-set: a multi-host or SRV URI, leaving the set alone");
    } finally {
      await client.close();
    }
    return;
  }
  // Connect to the one host directly: the set may not exist yet.
  const directParams = new URLSearchParams(params);
  directParams.delete("replicaSet");
  directParams.set("directConnection", "true");
  const direct = `${scheme}${credentials ? `${credentials}@` : ""}${host}${path || "/"}?${directParams}`;
  const client = new MongoClient(direct, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    const admin = client.db("admin");
    if (!setName) {
      await admin.command({ ping: 1 });
      console.log("mongo-replica-set: no replicaSet in the URI, nothing to do");
      return;
    }
    try {
      const status = await admin.command({ replSetGetStatus: 1 });
      console.log(`mongo-replica-set: replica set ${status.set} is up`);
      return;
    } catch (error) {
      // 94 NotYetInitialized: the set needs initiating.
      if (error.code !== 94) throw error;
    }
    await admin.command({
      replSetInitiate: { _id: setName, members: [{ _id: 0, host }] },
    });
    console.log(`mongo-replica-set: initiated ${setName} with member ${host}`);
  } finally {
    await client.close();
  }
}

(async () => {
  for (;;) {
    try {
      await attempt();
      return;
    } catch (error) {
      if (Date.now() > deadline) {
        console.error(`mongo-replica-set: giving up: ${error.message}`);
        process.exit(1);
      }
      console.log(`mongo-replica-set: waiting for MongoDB (${error.message})`);
      await sleep(3000);
    }
  }
})();
