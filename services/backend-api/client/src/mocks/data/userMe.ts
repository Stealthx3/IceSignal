import { UserMe } from "@/features/discordUser";

const mockUserMe: UserMe = {
  id: "1",
  email: "email@email.com",
  // Set to undefined to inspect the verify-email step in the create-workspace flow.
  verifiedEmail: "email@email.com",
  preferences: {
    alertOnDisabledFeeds: true,
  },
  featureFlags: {
    externalProperties: true,
    workspaces: true,
  },
  capabilities: {
    workspaces: true,
    redditAccounts: true,
    emailVerification: true,
  },
};

export default mockUserMe;
