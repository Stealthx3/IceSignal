// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { createHash } from "node:crypto";
import { z } from "zod";

// SHA-256 of the session secret and salt that .env.example used to ship.
// Anyone can read those, so an instance that uses them accepts sign-ins
// anyone can forge.
const PUBLISHED_SECRET_SHA256 =
  "ed487c01c5a987d814d9595928fbefb1ddaf76ca9059b387ea48a5b308db3a13";
const PUBLISHED_SALT_SHA256 =
  "15e0f3522ef52fb3856575e375d74f378c37df821a79058fcfd7ccf5fda16990";

// What @fastify/secure-session accepts.
const SECRET_MIN_BYTES = 32;
const SALT_BYTES = 16;

const SIGN_IN_AGAIN = "Everyone signs in again once after a change.";
const SECRET_HELP = `Make a new one with: openssl rand -hex 32. ${SIGN_IN_AGAIN}`;
const SALT_HELP = `Make a new one with: openssl rand -hex 8. ${SIGN_IN_AGAIN}`;

const isPublished = (value: string, publishedSha256: string) =>
  createHash("sha256")
    // Some ways of loading an env file keep the quotes around a value.
    .update(value.trim().replace(/^(["'])(.*)\1$/, "$2"))
    .digest("hex") === publishedSha256;

export const sessionSecretSchema = z
  .string()
  .default("")
  .superRefine((value, ctx) => {
    if (!value) {
      ctx.addIssue({ code: "custom", message: `is not set. ${SECRET_HELP}` });
    } else if (isPublished(value, PUBLISHED_SECRET_SHA256)) {
      ctx.addIssue({
        code: "custom",
        message: `is the example value published with the source code, so anyone can forge sign-ins. ${SECRET_HELP}`,
      });
    } else if (Buffer.byteLength(value) < SECRET_MIN_BYTES) {
      ctx.addIssue({
        code: "custom",
        message: `is too short: it needs at least ${SECRET_MIN_BYTES} characters. ${SECRET_HELP}`,
      });
    }
  });

export const sessionSaltSchema = z
  .string()
  .default("")
  .superRefine((value, ctx) => {
    if (!value) {
      ctx.addIssue({ code: "custom", message: `is not set. ${SALT_HELP}` });
    } else if (isPublished(value, PUBLISHED_SALT_SHA256)) {
      ctx.addIssue({
        code: "custom",
        message: `is the example value published with the source code. ${SALT_HELP}`,
      });
    } else if (Buffer.byteLength(value) !== SALT_BYTES) {
      ctx.addIssue({
        code: "custom",
        message: `must be exactly ${SALT_BYTES} characters. ${SALT_HELP}`,
      });
    }
  });
