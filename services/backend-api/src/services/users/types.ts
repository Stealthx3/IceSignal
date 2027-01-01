import type {
  IUser,
  IUserPreferences,
  IUserExternalCredential,
} from "../../repositories/interfaces/user.types";
import type { UserExternalCredentialStatus } from "../../repositories/shared/enums";

export interface ExternalAccountInfo {
  type: "reddit";
  status: UserExternalCredentialStatus;
}

export interface GetUserByDiscordIdOutput {
  user: IUser;
  externalAccounts: ExternalAccountInfo[];
}

export interface UpdateUserPreferencesInput {
  alertOnDisabledFeeds?: boolean | null;
  dateFormat?: string | null;
  dateTimezone?: string | null;
  dateLocale?: string | null;
  feedListSort?: IUserPreferences["feedListSort"] | null;
  feedListColumnVisibility?:
    | IUserPreferences["feedListColumnVisibility"]
    | null;
  feedListColumnOrder?: IUserPreferences["feedListColumnOrder"] | null;
  feedListStatusFilters?: IUserPreferences["feedListStatusFilters"] | null;
  feedListCompactView?: boolean | null;
  feedListPageSize?: 50 | 100 | null;
  lastActiveWorkspaceSlug?: string | null;
}

export interface SetRedditCredentialsInput {
  userId: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}
