// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import type { Config } from "../../config";

const SOURCE_REPOSITORY_URL = "https://github.com/Stealthx3/IceSignal";
// A release version (0.1.0, 0.1.0-rc.1). Anything else, such as "dev" or a
// branch name, has no v* tag to link to.
const RELEASE_VERSION_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/**
 * Links the operator of this instance may set. The first three are undefined
 * unless set: IceSignal never falls back to another service's pages. The
 * source link always has a value, because the AGPL (section 13) has every
 * instance offer its source to the people who use it.
 */
export interface InstanceLinks {
  sourceUrl: string;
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

/**
 * This instance's source code: the operator's own link when they run a
 * modified version, or else IceSignal's repository, at the release's tag
 * when this is a release.
 */
function getSourceUrl(config: Config): string {
  if (config.BACKEND_API_SOURCE_URL) {
    return config.BACKEND_API_SOURCE_URL;
  }

  const version = config.ICESIGNAL_VERSION?.trim();

  return version && RELEASE_VERSION_RE.test(version)
    ? `${SOURCE_REPOSITORY_URL}/tree/v${version}`
    : SOURCE_REPOSITORY_URL;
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
    sourceUrl: getSourceUrl(config),
    termsUrl: config.BACKEND_API_TERMS_URL,
    supportUrl: config.BACKEND_API_SUPPORT_URL,
  };
}
