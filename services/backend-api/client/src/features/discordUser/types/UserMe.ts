import { InferType, array, bool, number, object, string } from "yup";

export const UserMeSchema = object({
  id: string().required(),
  email: string(),
  verifiedEmail: string(),
  preferences: object({
    alertOnDisabledFeeds: bool().default(false),
    dateFormat: string().nullable(),
    dateLocale: string().nullable(),
    dateTimezone: string().nullable(),
    feedListSort: object({
      key: string().required(),
      direction: string().oneOf(["asc", "desc"]).required(),
    })
      .nullable()
      .optional(),
    feedListColumnVisibility: object({
      computedStatus: bool().optional(),
      title: bool().optional(),
      url: bool().optional(),
      createdAt: bool().optional(),
      ownedByUser: bool().optional(),
      refreshRateSeconds: bool().optional(),
    }).optional(),
    feedListColumnOrder: object({
      columns: array(string().required()).required(),
    }).optional(),
    feedListStatusFilters: object({
      statuses: array(string().required()).required(),
    }).optional(),
    feedListCompactView: bool().optional(),
    feedListPageSize: number().oneOf([50, 100]).optional(),
    lastActiveWorkspaceSlug: string().nullable().optional(),
  }).default({}),
  featureFlags: object({
    externalProperties: bool(),
    workspaces: bool(),
  }),
  capabilities: object({
    workspaces: bool(),
    redditAccounts: bool().optional(),
    emailVerification: bool().optional(),
  }).optional(),
  externalAccounts: array(
    object({
      type: string().required(),
      status: string().oneOf(["REVOKED", "ACTIVE"]).required(),
    }),
  ),
});

export type UserMe = InferType<typeof UserMeSchema>;
