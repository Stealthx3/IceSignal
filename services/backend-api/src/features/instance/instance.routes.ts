// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import type { FastifyInstance } from "fastify";
import { getInstanceLinks } from "../../shared/utils/instance-links";

export async function instanceRoutes(app: FastifyInstance): Promise<void> {
  // Public: the footer shows these links to signed-out visitors too.
  app.get("/", async (request) => {
    const { privacyPolicyUrl, termsUrl, supportUrl } = getInstanceLinks(
      request.container.config,
    );

    return {
      result: {
        privacyPolicyUrl: privacyPolicyUrl ?? null,
        termsUrl: termsUrl ?? null,
        supportUrl: supportUrl ?? null,
      },
    };
  });
}
