import type { Connection } from "mongoose";

const supportByConnection = new WeakMap<Connection, Promise<boolean>>();

// MongoDB has transactions on a replica set or a sharded cluster, not on a
// server that runs on its own. Asked once for each connection.
export function supportsTransactions(connection: Connection): Promise<boolean> {
  const known = supportByConnection.get(connection);

  if (known) {
    return known;
  }

  const support = askServer(connection);

  supportByConnection.set(connection, support);
  // A failed question must not decide the answer for good.
  support.catch(() => supportByConnection.delete(connection));

  return support;
}

async function askServer(connection: Connection): Promise<boolean> {
  const hello = await connection.db!.admin().command({ hello: 1 });

  return !!hello.setName || hello.msg === "isdbgrid";
}
