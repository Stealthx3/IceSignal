import dayjs from "dayjs";
import type { Config } from "../../config";
import type {
  IUserRepository,
  IUser,
} from "../../repositories/interfaces/user.types";
import type { IUserFeedRepository } from "../../repositories/interfaces/user-feed.types";
import type { ISupporterRepository } from "../../repositories/interfaces/supporter.types";
import type { PaddleService } from "../paddle/paddle.service";
import type { RedditApiService } from "../reddit-api/reddit-api.service";
import { decrypt } from "../../shared/utils/decrypt";
import { UserExternalCredentialType } from "../../repositories/shared/enums";
import { encrypt } from "../../utils/encrypt";
import { reconcileFeedLookupKeys } from "../../shared/utils/reconcile-feed-lookup-keys";
import { isBillingEnabled } from "../../shared/utils/billing";
import logger from "../../infra/logger";
import type {
  GetUserByDiscordIdOutput,
  UpdateUserPreferencesInput,
  SetRedditCredentialsInput,
} from "./types";

export interface UsersServiceDeps {
  config: Config;
  userRepository: IUserRepository;
  userFeedRepository: IUserFeedRepository;
  supporterRepository: ISupporterRepository;
  paddleService: PaddleService;
  redditApiService: RedditApiService;
}

export class UsersService {
  private encryptionKeyHex?: string;

  constructor(private readonly deps: UsersServiceDeps) {
    this.encryptionKeyHex = deps.config.BACKEND_API_ENCRYPTION_KEY_HEX;
  }

  async initDiscordUser(
    discordUserId: string,
    data?: { email?: string },
  ): Promise<IUser> {
    const found = await this.deps.userRepository.findByDiscordId(discordUserId);

    if (!found) {
      return this.deps.userRepository.create({
        discordUserId,
        email: data?.email,
      });
    }

    if (data?.email && (!found.email || found.email !== data.email)) {
      const updated = await this.deps.userRepository.updateEmailByDiscordId(
        discordUserId,
        data.email,
      );

      if (found.email !== data.email) {
        const supporter =
          await this.deps.supporterRepository.findById(discordUserId);

        if (
          supporter?.paddleCustomer?.customerId &&
          isBillingEnabled(this.deps.config)
        ) {
          try {
            await this.deps.paddleService.updateCustomer(
              supporter.paddleCustomer.customerId,
              { email: data.email },
            );
          } catch (e) {
            logger.error(
              "Failed to update paddle customer email after email change",
              { error: (e as Error).stack },
            );
          }
        }
      }

      return updated!;
    }

    return found;
  }

  async getOrCreateUserByDiscordId(discordUserId: string): Promise<IUser> {
    const user = await this.deps.userRepository.findByDiscordId(discordUserId);

    if (!user) {
      return this.initDiscordUser(discordUserId);
    }

    return user;
  }

  async getIdByDiscordId(discordUserId: string): Promise<string | null> {
    return this.deps.userRepository.findIdByDiscordId(discordUserId);
  }

  async getByDiscordId(
    discordUserId: string,
  ): Promise<GetUserByDiscordIdOutput | null> {
    const user = await this.getOrCreateUserByDiscordId(discordUserId);

    const externalAccounts =
      user.externalCredentials?.map((c) => ({
        type: c.type as "reddit",
        status: c.status,
      })) || [];

    return { user, externalAccounts };
  }

  async getEmailsForAlerts(discordUserIds: string[]): Promise<string[]> {
    return this.deps.userRepository.findEmailsByDiscordIdsWithAlertPreference(
      discordUserIds,
    );
  }

  async updateUserByDiscordId(
    discordUserId: string,
    data: { preferences?: UpdateUserPreferencesInput },
  ): Promise<GetUserByDiscordIdOutput | null> {
    if (!data.preferences || Object.keys(data.preferences).length === 0) {
      return this.getByDiscordId(discordUserId);
    }

    await this.getOrCreateUserByDiscordId(discordUserId);

    await this.deps.userRepository.updatePreferencesByDiscordId(
      discordUserId,
      data.preferences,
    );

    return this.getByDiscordId(discordUserId);
  }

  async setRedditCredentials(input: SetRedditCredentialsInput): Promise<void> {
    if (!this.encryptionKeyHex) {
      throw new Error("Encryption key not set while encrypting object values");
    }

    const expireAt = dayjs().add(input.expiresIn, "second").toDate();

    const encryptedData = this.encryptObjectValues({
      accessToken: input.accessToken,
      refreshToken: input.refreshToken,
    });

    await this.deps.userRepository.setExternalCredential(input.userId, {
      type: UserExternalCredentialType.Reddit,
      data: encryptedData,
      expireAt,
    });
  }

  async getRedditCredentials(userId: string) {
    return this.deps.userRepository.getExternalCredentials(
      userId,
      UserExternalCredentialType.Reddit,
    );
  }

  async removeRedditCredentials(userId: string): Promise<void> {
    await this.deps.userRepository.removeExternalCredentials(
      userId,
      UserExternalCredentialType.Reddit,
    );
  }

  async revokeRedditCredentials(
    userId: string,
    credentialId: string,
  ): Promise<void> {
    await this.deps.userRepository.revokeExternalCredential(
      userId,
      credentialId,
    );
  }

  // Revokes the user's personal Reddit grant at Reddit, drops the stored
  // credential, and resyncs feed lookup keys so feeds stop fetching with the
  // dead token. Idempotent: a user with no reddit credential is a no-op.
  // Returns true when a credential was present and disconnected.
  async disconnectReddit(userId: string): Promise<boolean> {
    const credential = await this.getRedditCredentials(userId);

    if (!credential?.data.refreshToken) {
      return false;
    }

    if (!this.encryptionKeyHex) {
      throw new Error("Encryption key not set while disconnecting reddit");
    }

    await this.deps.redditApiService.revokeRefreshToken(
      decrypt(credential.data.refreshToken, this.encryptionKeyHex),
    );

    await this.removeRedditCredentials(userId);

    await this.syncLookupKeys({ userIds: [userId] });

    return true;
  }

  // Hard-deletes the user document, removing the email, verifiedEmail,
  // discordUserId, preferences, and the embedded reddit tokens in one
  // operation. Account erasure calls this last.
  async deleteUser(userId: string): Promise<void> {
    await this.deps.userRepository.deleteById(userId);
  }

  async syncLookupKeys(data?: {
    feedIds?: string[];
    userIds?: string[];
  }): Promise<void> {
    await reconcileFeedLookupKeys({
      feedsWithActiveCredentials:
        this.deps.userRepository.aggregateUsersWithActiveRedditCredentials({
          userIds: data?.userIds,
          feedIds: data?.feedIds,
        }),
      feedsWithDeadCredentials:
        this.deps.userRepository.aggregateUsersWithExpiredOrRevokedRedditCredentials(
          { userIds: data?.userIds, feedIds: data?.feedIds },
        ),
      bulkUpdateLookupKeys: (ops) =>
        this.deps.userFeedRepository.bulkUpdateLookupKeys(ops),
    });
  }

  private encryptObjectValues(
    input: Record<string, string>,
  ): Record<string, string> {
    if (!this.encryptionKeyHex) {
      throw new Error("Encryption key not set while encrypting object values");
    }

    return Object.entries(input).reduce(
      (acc, [key, value]) => {
        acc[key] = encrypt(value, this.encryptionKeyHex!);
        return acc;
      },
      {} as Record<string, string>,
    );
  }
}
