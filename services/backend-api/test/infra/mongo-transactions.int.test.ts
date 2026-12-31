import { after, before, describe, it } from "node:test";
import assert from "node:assert";
import { supportsTransactions } from "../../src/infra/mongo-transactions";
import { STANDALONE_MONGODB_URI } from "../helpers/test-constants";
import {
  createServiceTestContext,
  type ServiceTestContext,
} from "../helpers/test-context";

const servers = [
  { name: "a replica set", uri: undefined, expected: true, skip: false },
  {
    name: "a server without a replica set",
    uri: STANDALONE_MONGODB_URI,
    expected: false,
    skip: !STANDALONE_MONGODB_URI,
  },
];

for (const { name, uri, expected, skip } of servers) {
  describe(`supportsTransactions on ${name}`, { skip }, () => {
    let ctx: ServiceTestContext;

    before(async () => {
      ctx = await createServiceTestContext(uri);
    });
    after(() => ctx.teardown());

    it(`is ${expected}`, async () => {
      assert.strictEqual(await supportsTransactions(ctx.connection), expected);
    });
  });
}
