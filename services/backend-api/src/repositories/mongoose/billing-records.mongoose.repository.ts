// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { Types, type Connection } from "mongoose";
import type { StoredPaddleCustomer } from "../../shared/utils/old-billing";

// Records that upstream's paid plans left behind, on an instance that had them
// or imported them. They give nobody anything, and stay until the account or
// workspace they belong to is deleted.
// Plain collections, not models: a model would create them on a new instance.
export class BillingRecordsMongooseRepository {
  constructor(private readonly connection: Connection) {}

  async findPaddleCustomerOfUser(
    discordUserId: string,
  ): Promise<StoredPaddleCustomer | undefined> {
    const record = await this.connection
      .collection<{ _id: string; paddleCustomer?: StoredPaddleCustomer }>(
        "supporters",
      )
      .findOne({ _id: discordUserId }, { projection: { paddleCustomer: 1 } });

    return record?.paddleCustomer;
  }

  async findPaddleCustomerOfWorkspace(
    workspaceId: string,
  ): Promise<StoredPaddleCustomer | undefined> {
    const record = await this.connection
      .collection<{ paddleCustomer?: StoredPaddleCustomer }>("workspaces")
      .findOne(
        { _id: new Types.ObjectId(workspaceId) },
        { projection: { paddleCustomer: 1 } },
      );

    return record?.paddleCustomer;
  }

  // Everything filed under the person's Discord ID.
  async deleteAllForUser(discordUserId: string): Promise<void> {
    // Without an ID, the queries below could match other people's records.
    if (!discordUserId) {
      throw new Error("A Discord ID is needed to delete billing records");
    }

    await this.connection
      .collection<{ _id: string }>("supporters")
      .deleteOne({ _id: discordUserId });
    await this.connection
      .collection("patrons")
      .deleteMany({ discord: discordUserId });
    await this.connection
      .collection("customers")
      .deleteMany({ "connections.discord.id": discordUserId });
  }
}
