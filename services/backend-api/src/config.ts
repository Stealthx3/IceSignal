import { z } from "zod";
import dotenv from "dotenv";
import { isHttpUrl } from "./shared/utils/instance-links";
import {
  sessionSaltSchema,
  sessionSecretSchema,
} from "./shared/utils/session-secrets";

dotenv.config();

// An optional link: empty means unset, and anything else must be http(s).
const optionalHttpUrl = z
  .string()
  .optional()
  .transform((val) => val?.trim() || undefined)
  .refine((val) => val === undefined || isHttpUrl(val), {
    message: "must start with http:// or https://",
  });

// A limit of the instance. Empty means unset. 0 is refused: it used to be the
// default for daily articles, and would stop every delivery.
const limitNumber = z.coerce
  .number({ error: "must be a whole number of 1 or more" })
  .int("must be a whole number of 1 or more")
  .min(1, "must be 1 or more (0 would allow nothing)");
const emptyAsUnset = (val: unknown) =>
  typeof val === "string" && val.trim() === "" ? undefined : val;

export enum Environment {
  Development = "development",
  Production = "production",
  Local = "local",
  Test = "test",
}

const configSchema = z.object({
  NODE_ENV: z.nativeEnum(Environment).default(Environment.Local),
  BACKEND_API_PORT: z.coerce.number().default(3000),

  // Discord OAuth
  BACKEND_API_DISCORD_BOT_TOKEN: z.string().min(1),
  BACKEND_API_DISCORD_CLIENT_ID: z.string().min(1),
  BACKEND_API_DISCORD_CLIENT_SECRET: z.string().min(1),
  BACKEND_API_DISCORD_REDIRECT_URI: z.string().min(1),
  BACKEND_API_LOGIN_REDIRECT_URI: z.string().min(1),
  BACKEND_API_DISCORD_API_BASE_URL: z
    .string()
    .url()
    .default("https://discord.com/api/v9"),

  // MongoDB
  BACKEND_API_MONGODB_URI: z.string().min(1),

  // Session
  BACKEND_API_SESSION_SECRET: sessionSecretSchema,
  BACKEND_API_SESSION_SALT: sessionSaltSchema,
  BACKEND_API_SESSION_COOKIE_SECURE: z
    .string()
    .default("false")
    .transform((val) => val === "true"),

  // RabbitMQ
  BACKEND_API_RABBITMQ_BROKER_URL: z.string().min(1),

  // Service APIs
  BACKEND_API_FEED_REQUESTS_API_HOST: z.string().min(1),
  BACKEND_API_FEED_REQUESTS_API_KEY: z.string().min(1),
  BACKEND_API_USER_FEEDS_API_HOST: z.string().min(1),
  BACKEND_API_USER_FEEDS_API_KEY: z.string().min(1),

  // Feed settings
  // Minimum refresh rate (seconds) for platform URLs served by provider
  // adapters. Reddit platform feeds are exempt: they fetch with the owner's
  // OAuth grant at the regular rates. 0 disables it.
  BACKEND_API_PREMIUM_FEEDS_MIN_REFRESH_RATE_SECONDS: z.coerce
    .number()
    .default(3600),
  // Cadence of the schedule emitter's maintenance loop (rates, limits and
  // lookup keys). Lower values are for dev/e2e only: each sweep aggregates
  // every active feed.
  BACKEND_API_MAINTENANCE_INTERVAL_MS: z.coerce.number().default(300000),

  // Defaults
  BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES: z.coerce.number().default(10),
  // The fastest refresh rate that can be chosen for a feed. Unset or empty, it
  // is the default refresh rate.
  BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES: z.preprocess(
    emptyAsUnset,
    z.coerce.number().min(1).optional(),
  ),
  // Feeds per Discord server, for the feeds from before the control panel.
  BACKEND_API_DEFAULT_MAX_FEEDS: z.coerce.number().default(5),
  // Feeds one person may have turned on.
  BACKEND_API_DEFAULT_MAX_USER_FEEDS: z.preprocess(
    emptyAsUnset,
    limitNumber.default(10000),
  ),
  // Feeds one workspace may have turned on. Unset or empty means unlimited.
  BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS: z.preprocess(
    emptyAsUnset,
    limitNumber.optional(),
  ),
  // Articles each feed may deliver per day.
  BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT: z.preprocess(
    emptyAsUnset,
    limitNumber.default(100000),
  ),
  BACKEND_API_DEFAULT_DATE_FORMAT: z
    .string()
    .default("ddd, D MMMM YYYY, h:mm A z"),
  BACKEND_API_DEFAULT_TIMEZONE: z.string().default("UTC"),
  BACKEND_API_DEFAULT_DATE_LANGUAGE: z.string().default("en"),

  // Reddit account connections (OAuth), off by default: an operator turns
  // them on after reading Reddit's current API terms (docs/sources/reddit.md).
  // Off, Reddit feeds need no connection and fetch Reddit's public .rss.
  BACKEND_API_ENABLE_REDDIT_ACCOUNTS: z
    .string()
    .default("false")
    .transform((val) => val === "true"),

  // SMTP
  BACKEND_API_SMTP_HOST: z.string().optional(),
  BACKEND_API_SMTP_USERNAME: z.string().optional(),
  BACKEND_API_SMTP_PASSWORD: z.string().optional(),
  BACKEND_API_SMTP_FROM: z.string().optional(),
  BACKEND_API_SMTP_FROM_DOMAIN: z.string().optional(),
  // Defaults target production SMTPS (implicit TLS on 465). Overridable so a
  // local/test mailer can run plain SMTP on another port.
  BACKEND_API_SMTP_PORT: z.coerce.number().optional(),
  BACKEND_API_SMTP_SECURE: z
    .string()
    .default("true")
    .transform((val) => val !== "false"),
  // Optional disclosures rendered in the shared email footer. Both are
  // omitted from the footer when unset, so a self-host instance sends no
  // legal boilerplate it has not configured. An operator can set the address
  // line here. BACKEND_API_PRIVACY_POLICY_URL below replaces the privacy
  // setting, which still works.
  BACKEND_API_EMAIL_PRIVACY_POLICY_URL: z.string().optional(),
  BACKEND_API_EMAIL_FOOTER_ADDRESS: z.string().optional(),

  // The operator's own pages, shown in the control panel's footer and in
  // emails (support: the account menu and the bot's /help). All optional;
  // nothing is shown for one that isn't set.
  BACKEND_API_PRIVACY_POLICY_URL: optionalHttpUrl,
  BACKEND_API_TERMS_URL: optionalHttpUrl,
  BACKEND_API_SUPPORT_URL: optionalHttpUrl,
  // Where this instance's source code is. Set it when running a modified
  // version. Unset or empty, it is IceSignal's repository, at the tag of the
  // release named by ICESIGNAL_VERSION.
  BACKEND_API_SOURCE_URL: optionalHttpUrl,
  ICESIGNAL_VERSION: z.string().optional(),

  // Legacy
  BACKEND_API_ALLOW_LEGACY_REVERSION: z
    .string()
    .default("false")
    .transform((val) => val === "true"),

  // Encryption
  BACKEND_API_ENCRYPTION_KEY_HEX: z
    .string()
    .length(64)
    .regex(/^[0-9a-fA-F]+$/)
    .optional(),

  // Reddit
  BACKEND_API_REDDIT_CLIENT_ID: z.string().optional(),
  BACKEND_API_REDDIT_CLIENT_SECRET: z.string().optional(),
  BACKEND_API_REDDIT_REDIRECT_URI: z.string().optional(),
  // Overridable so tests can point Reddit traffic at a mock server.
  BACKEND_API_REDDIT_API_BASE_URL: z
    .string()
    .default("https://www.reddit.com/api/v1"),
  BACKEND_API_REDDIT_AUTHENTICATED_FEED_BASE_URL: z
    .string()
    .default("https://oauth.reddit.com"),

  // Admin
  BACKEND_API_ADMIN_USER_IDS: z
    .string()
    .default("")
    .transform((val) =>
      val
        ? val
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean)
        : [],
    ),
})
  .refine(
    (cfg) => {
      const smtpConfigured = Boolean(
        cfg.BACKEND_API_SMTP_HOST &&
          cfg.BACKEND_API_SMTP_USERNAME &&
          cfg.BACKEND_API_SMTP_PASSWORD,
      );
      if (!smtpConfigured) {
        return true;
      }
      return Boolean(
        cfg.BACKEND_API_SMTP_FROM || cfg.BACKEND_API_SMTP_FROM_DOMAIN,
      );
    },
    {
      message:
        "When SMTP is configured, either BACKEND_API_SMTP_FROM or BACKEND_API_SMTP_FROM_DOMAIN must be set",
      path: ["BACKEND_API_SMTP_FROM_DOMAIN"],
    },
  )
  .refine(
    (cfg) =>
      cfg.BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES === undefined ||
      cfg.BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES <=
        cfg.BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES,
    {
      message:
        "must not be longer than BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES",
      path: ["BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES"],
    },
  );

export type Config = z.infer<typeof configSchema>;

export function loadConfig(): Config {
  const result = configSchema.safeParse(process.env);

  if (!result.success) {
    const formattedErrors = result.error.issues
      .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Config validation failed:\n${formattedErrors}`);
  }

  return result.data;
}
