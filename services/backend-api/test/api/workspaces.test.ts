import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import {
  createAppTestContext,
  type AppTestContext,
} from "../helpers/test-context";

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

interface WorkspaceResult {
  result: {
    id: string;
    name: string;
    slug: string;
    role?: string | null;
  };
}
interface WorkspaceListResult {
  result: Array<{
    id: string;
    name: string;
    slug: string;
    role: string;
  }>;
}
interface ErrorResult {
  code: string;
  message: string;
}

async function seedWorkspaceUser(
  ctx: AppTestContext,
  discordUserId: string,
  opts: { verified?: boolean; withFlag?: boolean } = {},
): Promise<string> {
  await ctx.container.userRepository.create({
    discordUserId,
    email: `${discordUserId}@example.com`,
  });

  const set: Record<string, unknown> = {};
  if (opts.withFlag !== false) {
    set["featureFlags.workspaces"] = true;
  }
  if (opts.verified !== false) {
    set.verifiedEmail = `verified-${discordUserId}@example.com`;
    set.verifiedEmailVerifiedAt = new Date();
  }

  if (Object.keys(set).length) {
    await ctx.connection
      .collection("users")
      .updateOne({ discordUserId }, { $set: set });
  }

  const id =
    await ctx.container.userRepository.findIdByDiscordId(discordUserId);
  return id as string;
}

describe("Workspaces API", { concurrency: true }, () => {
  let ctx: AppTestContext;

  before(async () => {
    ctx = await createAppTestContext();
  });

  after(async () => {
    await ctx.teardown();
  });

  it("creates a workspace and lists it with the creator as owner", async () => {
    const discordId = randomUUID();
    await seedWorkspaceUser(ctx, discordId);
    const user = await ctx.asUser(discordId);

    const slug = `my-workspace-${discordId.slice(0, 8)}`;
    const createRes = await user.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "My Workspace", slug }),
    });
    assert.strictEqual(createRes.status, 201);
    const created = await readJson<WorkspaceResult>(createRes);
    assert.strictEqual(created.result.name, "My Workspace");
    assert.strictEqual(created.result.slug, slug);
    assert.ok(created.result.id);

    const listRes = await user.fetch("/api/v1/workspaces");
    assert.strictEqual(listRes.status, 200);
    const list = await readJson<WorkspaceListResult>(listRes);
    assert.strictEqual(list.result.length, 1);
    assert.strictEqual(list.result[0]?.slug, slug);
    assert.strictEqual(list.result[0]?.role, "owner");
  });

  it("rejects workspace creation without a verified email", async () => {
    const discordId = randomUUID();
    await seedWorkspaceUser(ctx, discordId, { verified: false });
    const user = await ctx.asUser(discordId);

    const res = await user.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "X", slug: "valid-slug" }),
    });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(
      (await readJson<ErrorResult>(res)).code,
      "EMAIL_NOT_VERIFIED",
    );
  });

  it("is available to every user without a feature flag", async () => {
    const discordId = randomUUID();
    await seedWorkspaceUser(ctx, discordId, { withFlag: false });
    const user = await ctx.asUser(discordId);

    const res = await user.fetch("/api/v1/workspaces");
    assert.strictEqual(res.status, 200);
  });

  it("returns 400 for an invalid slug format", async () => {
    const discordId = randomUUID();
    await seedWorkspaceUser(ctx, discordId);
    const user = await ctx.asUser(discordId);

    for (const badSlug of [
      "-starts-with-hyphen",
      "ends-with-hyphen-",
      "double--hyphen",
      "HAS_CAPITALS",
      "x",
    ]) {
      const res = await user.fetch("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: "Test", slug: badSlug }),
      });
      assert.strictEqual(res.status, 400, `Expected 400 for slug: ${badSlug}`);
    }
  });

  it("rejects reserved slugs", async () => {
    const discordId = randomUUID();
    await seedWorkspaceUser(ctx, discordId);
    const user = await ctx.asUser(discordId);

    // Reserved slugs pass the format regex but are rejected by the denylist,
    // surfacing as a 409 WORKSPACE_SLUG_RESERVED so the client can show a
    // friendly slug-field error.
    for (const reserved of ["new", "settings", "api", "workspaces"]) {
      const res = await user.fetch("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: "Test", slug: reserved }),
      });
      assert.strictEqual(
        res.status,
        409,
        `Expected 409 for reserved slug: ${reserved}`,
      );
      assert.strictEqual(
        (await readJson<ErrorResult>(res)).code,
        "WORKSPACE_SLUG_RESERVED",
        `Expected WORKSPACE_SLUG_RESERVED for reserved slug: ${reserved}`,
      );
    }
  });

  it("rejects a duplicate slug with 409 WORKSPACE_SLUG_TAKEN", async () => {
    const id1 = randomUUID();
    const id2 = randomUUID();
    await seedWorkspaceUser(ctx, id1);
    await seedWorkspaceUser(ctx, id2);
    const user1 = await ctx.asUser(id1);
    const user2 = await ctx.asUser(id2);

    const slug = `shared-slug-${id1.slice(0, 8)}`;

    const first = await user1.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "First", slug }),
    });
    assert.strictEqual(first.status, 201);

    const second = await user2.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "Second", slug }),
    });
    assert.strictEqual(second.status, 409);
    assert.strictEqual(
      (await readJson<ErrorResult>(second)).code,
      "WORKSPACE_SLUG_TAKEN",
    );
  });

  // The HTTP test above is caught by the service's pre-check. This drives the
  // repository directly to exercise the unique-index race path that the
  // pre-check cannot cover, asserting it surfaces as WorkspaceSlugTakenError
  // (which the service maps to 409) rather than a raw Mongo 11000 (500).
  it("maps a unique-index slug collision to WorkspaceSlugTakenError", async () => {
    const ownerId = new Types.ObjectId().toHexString();
    const slug = `race-slug-${randomUUID().slice(0, 8)}`;

    await ctx.container.workspaceRepository.createWorkspaceWithOwner({
      name: "First",
      slug,
      ownerUserId: ownerId,
    });

    await assert.rejects(
      () =>
        ctx.container.workspaceRepository.createWorkspaceWithOwner({
          name: "Second",
          slug,
          ownerUserId: new Types.ObjectId().toHexString(),
        }),
      (err: Error) => err.name === "WorkspaceSlugTakenError",
    );
  });

  it("maps a unique-index slug collision on rename to WorkspaceSlugTakenError", async () => {
    const ownerId = new Types.ObjectId().toHexString();
    const takenSlug = `taken-${randomUUID().slice(0, 8)}`;
    const otherSlug = `other-${randomUUID().slice(0, 8)}`;

    await ctx.container.workspaceRepository.createWorkspaceWithOwner({
      name: "Taken",
      slug: takenSlug,
      ownerUserId: ownerId,
    });
    const toRename =
      await ctx.container.workspaceRepository.createWorkspaceWithOwner({
        name: "ToRename",
        slug: otherSlug,
        ownerUserId: new Types.ObjectId().toHexString(),
      });

    await assert.rejects(
      () =>
        ctx.container.workspaceRepository.updateSlug(toRename.id, takenSlug),
      (err: Error) => err.name === "WorkspaceSlugTakenError",
    );
  });

  it("scopes access to members; both owner and admin members can rename", async () => {
    const ownerId = randomUUID();
    await seedWorkspaceUser(ctx, ownerId);
    const owner = await ctx.asUser(ownerId);

    const slug = `scope-test-${ownerId.slice(0, 8)}`;
    const created = await readJson<WorkspaceResult>(
      await owner.fetch("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: "T", slug }),
      }),
    );
    const workspaceSlug = created.result.slug;

    const getOwner = await owner.fetch(`/api/v1/workspaces/${workspaceSlug}`);
    assert.strictEqual(getOwner.status, 200);
    assert.strictEqual(
      (await readJson<WorkspaceResult>(getOwner)).result.role,
      "owner",
    );

    const outsiderId = randomUUID();
    await seedWorkspaceUser(ctx, outsiderId);
    const outsider = await ctx.asUser(outsiderId);
    const getOutsider = await outsider.fetch(
      `/api/v1/workspaces/${workspaceSlug}`,
    );
    assert.strictEqual(getOutsider.status, 404);

    const ownerRename = await owner.fetch(
      `/api/v1/workspaces/${workspaceSlug}`,
      {
        method: "PATCH",
        body: JSON.stringify({ name: "T2" }),
      },
    );
    assert.strictEqual(ownerRename.status, 200);
    assert.strictEqual(
      (await readJson<WorkspaceResult>(ownerRename)).result.name,
      "T2",
    );

    // A non-owner admin member can also change settings (no read-only tier).
    const adminId = randomUUID();
    const adminInternalId = await seedWorkspaceUser(ctx, adminId);
    await ctx.connection.collection("workspacememberships").insertOne({
      workspaceId: new Types.ObjectId(created.result.id),
      userId: new Types.ObjectId(adminInternalId),
      role: "admin",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const adminMember = await ctx.asUser(adminId);

    const getAdmin = await adminMember.fetch(
      `/api/v1/workspaces/${workspaceSlug}`,
    );
    assert.strictEqual(getAdmin.status, 200);
    assert.strictEqual(
      (await readJson<WorkspaceResult>(getAdmin)).result.role,
      "admin",
    );

    const adminRename = await adminMember.fetch(
      `/api/v1/workspaces/${workspaceSlug}`,
      {
        method: "PATCH",
        body: JSON.stringify({ name: "T3" }),
      },
    );
    assert.strictEqual(adminRename.status, 200);
    assert.strictEqual(
      (await readJson<WorkspaceResult>(adminRename)).result.name,
      "T3",
    );
  });

  it("returns 404 for an unknown slug", async () => {
    const discordId = randomUUID();
    await seedWorkspaceUser(ctx, discordId);
    const user = await ctx.asUser(discordId);

    const res = await user.fetch(
      "/api/v1/workspaces/slug-that-does-not-exist",
    );
    assert.strictEqual(res.status, 404);
    assert.strictEqual(
      (await readJson<ErrorResult>(res)).code,
      "WORKSPACE_NOT_FOUND",
    );
  });

  it("owner can update slug; old slug returns 404 and new slug returns 200", async () => {
    const discordId = randomUUID();
    await seedWorkspaceUser(ctx, discordId);
    const user = await ctx.asUser(discordId);

    const oldSlug = `old-slug-${discordId.slice(0, 8)}`;
    const newSlug = `new-slug-${discordId.slice(0, 8)}`;

    await user.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "Slug Rename", slug: oldSlug }),
    });

    const renameRes = await user.fetch(`/api/v1/workspaces/${oldSlug}`, {
      method: "PATCH",
      body: JSON.stringify({ slug: newSlug }),
    });
    assert.strictEqual(renameRes.status, 200);
    const renamed = await readJson<WorkspaceResult>(renameRes);
    assert.strictEqual(renamed.result.slug, newSlug);

    const oldRes = await user.fetch(`/api/v1/workspaces/${oldSlug}`);
    assert.strictEqual(oldRes.status, 404);

    const newRes = await user.fetch(`/api/v1/workspaces/${newSlug}`);
    assert.strictEqual(newRes.status, 200);
  });

  it("returns 409 WORKSPACE_SLUG_TAKEN when patching to an existing slug", async () => {
    const id1 = randomUUID();
    const id2 = randomUUID();
    await seedWorkspaceUser(ctx, id1);
    await seedWorkspaceUser(ctx, id2);
    const user1 = await ctx.asUser(id1);
    const user2 = await ctx.asUser(id2);

    const slug1 = `patch-slug1-${id1.slice(0, 8)}`;
    const slug2 = `patch-slug2-${id1.slice(0, 8)}`;

    await user1.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "Workspace1", slug: slug1 }),
    });
    await user2.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "Workspace2", slug: slug2 }),
    });

    const res = await user2.fetch(`/api/v1/workspaces/${slug2}`, {
      method: "PATCH",
      body: JSON.stringify({ slug: slug1 }),
    });
    assert.strictEqual(res.status, 409);
    assert.strictEqual(
      (await readJson<ErrorResult>(res)).code,
      "WORKSPACE_SLUG_TAKEN",
    );
  });

  it("returns 404 when a non-member tries to rename a workspace", async () => {
    const ownerId = randomUUID();
    await seedWorkspaceUser(ctx, ownerId);
    const owner = await ctx.asUser(ownerId);

    const slug = `outsider-test-${ownerId.slice(0, 8)}`;
    await owner.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "T", slug }),
    });

    const outsiderId = randomUUID();
    await seedWorkspaceUser(ctx, outsiderId);
    const outsider = await ctx.asUser(outsiderId);
    const res = await outsider.fetch(`/api/v1/workspaces/${slug}`, {
      method: "PATCH",
      body: JSON.stringify({ name: "hijack" }),
    });
    assert.strictEqual(res.status, 404);
    assert.strictEqual(
      (await readJson<ErrorResult>(res)).code,
      "WORKSPACE_NOT_FOUND",
    );
  });

  it("lets a site admin read a workspace they do not belong to, with role null", async () => {
    const adminUserId = new Types.ObjectId().toHexString();
    const adminDiscordId = randomUUID();

    const adminCtx = await createAppTestContext({
      configOverrides: { BACKEND_API_ADMIN_USER_IDS: [adminUserId] },
    });

    try {
      await adminCtx.connection.collection("users").insertOne({
        _id: new Types.ObjectId(adminUserId),
        discordUserId: adminDiscordId,
      });

      const ownerId = randomUUID();
      await seedWorkspaceUser(adminCtx, ownerId);
      const owner = await adminCtx.asUser(ownerId);
      const slug = `admin-read-${ownerId.slice(0, 8)}`;
      await owner.fetch("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: "Owned Elsewhere", slug }),
      });

      const admin = await adminCtx.asUser(adminDiscordId);
      const res = await admin.fetch(`/api/v1/workspaces/${slug}`);
      assert.strictEqual(res.status, 200);
      const body = await readJson<WorkspaceResult>(res);
      assert.strictEqual(body.result.slug, slug);
      assert.strictEqual(body.result.role, null);
    } finally {
      await adminCtx.teardown();
    }
  });

  it("lets a site admin list members and invites of a workspace they do not belong to", async () => {
    const adminUserId = new Types.ObjectId().toHexString();
    const adminDiscordId = randomUUID();

    const adminCtx = await createAppTestContext({
      configOverrides: { BACKEND_API_ADMIN_USER_IDS: [adminUserId] },
    });

    try {
      await adminCtx.connection.collection("users").insertOne({
        _id: new Types.ObjectId(adminUserId),
        discordUserId: adminDiscordId,
      });

      const ownerId = randomUUID();
      const ownerInternalId = await seedWorkspaceUser(adminCtx, ownerId);
      const owner = await adminCtx.asUser(ownerId);
      const slug = `admin-roster-${ownerId.slice(0, 8)}`;
      const created = await readJson<WorkspaceResult>(
        await owner.fetch("/api/v1/workspaces", {
          method: "POST",
          body: JSON.stringify({ name: "Roster Elsewhere", slug }),
        }),
      );

      // Insert the invite directly to avoid the SMTP dependency of the create
      // endpoint; this test is about the admin read bypass, not invite creation.
      await adminCtx.connection.collection("workspaceinvites").insertOne({
        workspaceId: new Types.ObjectId(created.result.id),
        email: "pending-invitee@example.com",
        role: "admin",
        invitedByUserId: new Types.ObjectId(ownerInternalId),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const admin = await adminCtx.asUser(adminDiscordId);

      const membersRes = await admin.fetch(
        `/api/v1/workspaces/${slug}/members`,
      );
      assert.strictEqual(membersRes.status, 200);
      const members = await readJson<{ result: Array<{ userId: string }> }>(
        membersRes,
      );
      assert.ok(members.result.some((m) => m.userId === ownerInternalId));

      const invitesRes = await admin.fetch(
        `/api/v1/workspaces/${slug}/invites`,
      );
      assert.strictEqual(invitesRes.status, 200);
      const invites = await readJson<{ result: Array<{ email: string }> }>(
        invitesRes,
      );
      assert.ok(
        invites.result.some((i) => i.email === "pending-invitee@example.com"),
      );
    } finally {
      await adminCtx.teardown();
    }
  });

  it("denies a site admin every mutation on a workspace they do not belong to", async () => {
    const adminUserId = new Types.ObjectId().toHexString();
    const adminDiscordId = randomUUID();

    const adminCtx = await createAppTestContext({
      configOverrides: { BACKEND_API_ADMIN_USER_IDS: [adminUserId] },
    });

    try {
      await adminCtx.connection.collection("users").insertOne({
        _id: new Types.ObjectId(adminUserId),
        discordUserId: adminDiscordId,
      });

      const ownerId = randomUUID();
      const ownerInternalId = await seedWorkspaceUser(adminCtx, ownerId);
      const owner = await adminCtx.asUser(ownerId);
      const slug = `admin-nomutate-${ownerId.slice(0, 8)}`;
      await owner.fetch("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: "Hands Off", slug }),
      });

      const admin = await adminCtx.asUser(adminDiscordId);

      // Rename: the admin read bypass must not open the mutation path.
      const renameRes = await admin.fetch(`/api/v1/workspaces/${slug}`, {
        method: "PATCH",
        body: JSON.stringify({ name: "Hijacked" }),
      });
      assert.strictEqual(renameRes.status, 404);

      // Removing another member is owner-gated and equally closed to the admin.
      const removeRes = await admin.fetch(
        `/api/v1/workspaces/${slug}/members/${ownerInternalId}`,
        { method: "DELETE" },
      );
      assert.strictEqual(removeRes.status, 404);

      // Delete the whole workspace: also closed.
      const deleteRes = await admin.fetch(`/api/v1/workspaces/${slug}`, {
        method: "DELETE",
      });
      assert.strictEqual(deleteRes.status, 404);

      // The workspace is untouched: still named "Hands Off", owner still a member.
      const ownerView = await readJson<WorkspaceResult>(
        await owner.fetch(`/api/v1/workspaces/${slug}`),
      );
      assert.strictEqual(ownerView.result.name, "Hands Off");
    } finally {
      await adminCtx.teardown();
    }
  });

  it("rejects an oversized workspace name with 400", async () => {
    const discordId = randomUUID();
    await seedWorkspaceUser(ctx, discordId);
    const user = await ctx.asUser(discordId);

    const res = await user.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "x".repeat(101), slug: "valid-slug" }),
    });
    assert.strictEqual(res.status, 400);
  });

});

describe("Workspaces API without a replica set", () => {
  let ctx: AppTestContext;

  before(async () => {
    ctx = await createAppTestContext();
    ctx.container.workspaceRepository.canCreateWorkspaces = async () => false;
  });

  after(async () => {
    await ctx.teardown();
  });

  it("names the cause instead of failing with an internal error", async () => {
    const discordId = randomUUID();
    await seedWorkspaceUser(ctx, discordId);
    const user = await ctx.asUser(discordId);

    const res = await user.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({
        name: "Newsroom",
        slug: `newsroom-${discordId.slice(0, 8)}`,
      }),
    });

    assert.strictEqual(res.status, 503);
    const body = await readJson<ErrorResult>(res);
    assert.strictEqual(body.code, "WORKSPACES_NOT_SET_UP");
    assert.match(body.message, /database isn't set up for workspaces yet/);
    assert.match(body.message, /"MongoDB Replica Set"/);
  });
});
