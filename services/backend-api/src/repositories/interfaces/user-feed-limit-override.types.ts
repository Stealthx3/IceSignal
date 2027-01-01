export interface IUserFeedLimitOverride {
  id: string;
  additionalUserFeeds: number;
}

export interface IUserFeedLimitOverrideRepository {
  findById(id: string): Promise<IUserFeedLimitOverride | null>;
  deleteAll(): Promise<void>;
  deleteById(id: string): Promise<void>;
  upsertIncrement(
    id: string,
    incrementAmount: number,
  ): Promise<IUserFeedLimitOverride>;
}
