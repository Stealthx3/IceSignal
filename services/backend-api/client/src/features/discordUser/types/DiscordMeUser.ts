import { InferType, number, object, string } from "yup";

export const DiscordMeUserSchema = object({
  id: string().required(),
  email: string(),
  username: string().required(),
  iconUrl: string().optional(),
  maxFeeds: number().required(),
  maxUserFeeds: number().required(),
  maxDailyArticles: number().required(),
});

export type DiscordMeUser = InferType<typeof DiscordMeUserSchema>;
