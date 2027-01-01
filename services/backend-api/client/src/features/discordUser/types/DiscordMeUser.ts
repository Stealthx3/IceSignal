import { bool, InferType, number, object, string } from "yup";

export const DiscordMeUserSchema = object({
  id: string().required(),
  email: string(),
  username: string().required(),
  iconUrl: string().optional(),
  maxFeeds: number().required(),
  maxUserFeeds: number().required(),
  maxUserFeedsComposition: object({
    base: number().required(),
    legacy: number().required(),
  }),
  allowCustomPlaceholders: bool(),
});

export type DiscordMeUser = InferType<typeof DiscordMeUserSchema>;
