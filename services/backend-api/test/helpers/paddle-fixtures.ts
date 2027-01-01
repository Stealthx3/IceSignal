import { generateTestId } from "./test-id";
import { createTestHttpServer, type TestHttpServer } from "./test-http-server";
import type { MockApi } from "./mock-apis";
import {
  SubscriptionProductKey,
  SubscriptionStatus,
} from "../../src/repositories/shared/enums";
import type { IPaddleCustomer } from "../../src/repositories/interfaces/supporter.types";

// Shared Paddle fixtures for app-context tests.

export function createMockPaddleApi(): MockApi & { server: TestHttpServer } {
  const server = createTestHttpServer();

  return {
    server,
    configKey: "BACKEND_API_PADDLE_URL",
    intercept() {
      return generateTestId();
    },
    async stop() {
      await server.stop();
    },
  };
}

export function buildPaddleCustomer(overrides: {
  subscriptionId: string;
  customerId?: string;
  productKey?: SubscriptionProductKey;
  cancellationDate?: Date | null;
  updatedAt?: Date;
}): IPaddleCustomer {
  return {
    customerId: overrides.customerId ?? generateTestId(),
    email: "owner-billing@example.com",
    lastCurrencyCodeUsed: "USD",
    subscription: {
      id: overrides.subscriptionId,
      productKey: overrides.productKey ?? SubscriptionProductKey.Tier2,
      status: SubscriptionStatus.Active,
      currencyCode: "USD",
      billingPeriodStart: new Date(),
      billingPeriodEnd: new Date(),
      billingInterval: "month",
      benefits: {
        maxUserFeeds: 70,
        allowWebhooks: true,
        dailyArticleLimit: 1000,
        refreshRateSeconds: 120,
      },
      cancellationDate: overrides.cancellationDate ?? null,
      createdAt: new Date(),
      updatedAt: overrides.updatedAt ?? new Date(),
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}
