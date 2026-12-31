import { DiscordMeUser } from "@/features/discordUser";

const mockDiscordUserMe: DiscordMeUser = {
  id: "1",
  email: "email@email.com",
  username: "My name".padEnd(1000, "nasd"),
  iconUrl: undefined,
  maxFeeds: 10,
  maxUserFeeds: 5,
  allowCustomPlaceholders: true,
  maxUserFeedsComposition: {
    base: 10,
    legacy: 2,
  },
};

export default mockDiscordUserMe;
