import mongoose, { type Connection } from "mongoose";
import logger from "./logger";
import { supportsTransactions } from "./mongo-transactions";

export async function createMongoConnection(uri: string): Promise<Connection> {
  const connection = mongoose.createConnection(uri, {
    autoIndex: true,
  });

  await connection.asPromise();

  const maskedUri = new URL(uri);
  maskedUri.password = "****";
  logger.info(`Connected to MongoDB at ${maskedUri.host}`);

  if (!(await supportsTransactions(connection))) {
    logger.warn(
      "MongoDB is not running as a replica set, so it has no transactions. " +
        "Feed limits still hold as long as only one backend API process runs. " +
        "Workspaces need a replica set.",
    );
  }

  return connection;
}

export async function closeMongoConnection(
  connection: Connection,
): Promise<void> {
  await connection.close();
  logger.info("MongoDB connection closed");
}
