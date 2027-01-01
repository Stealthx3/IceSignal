// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { Types } from "mongoose";
import type { UserFeedDisabledCode } from "../../src/repositories/shared/enums";
import type { AppTestContext } from "./test-context";

export async function disableFeeds(
  ctx: AppTestContext,
  feedIds: string[],
  disabledCode: UserFeedDisabledCode,
): Promise<void> {
  await ctx.connection
    .collection("userfeeds")
    .updateMany(
      { _id: { $in: feedIds.map((id) => new Types.ObjectId(id)) } },
      { $set: { disabledCode } },
    );
}
