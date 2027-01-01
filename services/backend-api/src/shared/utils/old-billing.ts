// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import logger from "../../infra/logger";

// Settings of upstream's paid plans. They are not in the config any more, so
// their names are read from the environment here, and nothing else reads them.
const OLD_BILLING_SETTINGS = [
  "BACKEND_API_ENABLE_SUPPORTERS",
  "BACKEND_API_PADDLE_KEY",
  "BACKEND_API_PADDLE_URL",
  "BACKEND_API_PADDLE_WEBHOOK_SECRET",
];

// What an old record holds about a Paddle customer, as far as it is used here.
export interface StoredPaddleCustomer {
  customerId?: string;
  subscription?: { id?: string } | null;
}

// Paddle keeps charging people after an update, so an instance that still has
// these settings is told once at startup. Only the names are logged.
export function warnAboutOldBillingSettings(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const present = OLD_BILLING_SETTINGS.filter(
    (name) => env[name] && env[name] !== "false",
  );

  if (present.length === 0) {
    return;
  }

  logger.warn(
    `These settings do nothing any more: ${present.join(", ")}. If this instance took payments, Paddle keeps charging until the subscriptions are cancelled there: see "Before you update" in CHANGELOG.md.`,
  );
}

// Paddle keeps charging after a workspace or an account is deleted. These IDs
// are what an operator needs to find the subscription there. Never log a name
// or an address with them.
export function logPaddleIdsBeforeDeletion(
  deleted: "workspace" | "account",
  paddleCustomer: StoredPaddleCustomer | null | undefined,
): void {
  if (!paddleCustomer) {
    return;
  }

  logger.warn(
    `Deleting a record with Paddle IDs (${deleted}). Check in Paddle that the subscription is cancelled.`,
    {
      paddleCustomerId: paddleCustomer.customerId,
      paddleSubscriptionId: paddleCustomer.subscription?.id,
    },
  );
}
