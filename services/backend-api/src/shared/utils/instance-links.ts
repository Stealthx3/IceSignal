// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import type { Config } from "../../config";

/**
 * Links the operator of this instance may set. Each is undefined unless set:
 * IceSignal never falls back to another service's pages.
 */
export interface InstanceLinks {
  privacyPolicyUrl?: string;
  termsUrl?: string;
  supportUrl?: string;
}

export function isHttpUrl(value: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function getInstanceLinks(config: Config): InstanceLinks {
  // The email footer's own setting came first and still works on its own.
  const emailPrivacyPolicyUrl =
    config.BACKEND_API_EMAIL_PRIVACY_POLICY_URL?.trim();

  return {
    privacyPolicyUrl:
      config.BACKEND_API_PRIVACY_POLICY_URL ??
      (emailPrivacyPolicyUrl && isHttpUrl(emailPrivacyPolicyUrl)
        ? emailPrivacyPolicyUrl
        : undefined),
    termsUrl: config.BACKEND_API_TERMS_URL,
    supportUrl: config.BACKEND_API_SUPPORT_URL,
  };
}
