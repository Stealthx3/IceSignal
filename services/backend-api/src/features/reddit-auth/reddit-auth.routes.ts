import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  loginHandler,
  removeHandler,
  callbackHandler,
} from "./reddit-auth.handlers";
import { requireAuthHook } from "../../infra/auth";

// Connecting is refused while Reddit connections are off
// (BACKEND_API_ENABLE_REDDIT_ACCOUNTS). Removing a connection still works, so
// a grant stored before can be taken away.
async function requireRedditAccountsEnabled(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (!request.container.config.BACKEND_API_ENABLE_REDDIT_ACCOUNTS) {
    await reply
      .code(404)
      .send({ message: "Reddit account connections are turned off" });
  }
}

export async function redditAuthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/login", {
    preHandler: [requireRedditAccountsEnabled],
    handler: loginHandler,
  });
  app.get("/remove", { preHandler: [requireAuthHook], handler: removeHandler });
  app.get("/callback", {
    preHandler: [requireRedditAccountsEnabled, requireAuthHook],
    handler: callbackHandler,
  });
}
