export const DEFAULT_MONGODB_URI = "mongodb://localhost:27017/backendapi_test";

export function getBaseUri(): string {
  return process.env.BACKEND_API_MONGODB_URI || DEFAULT_MONGODB_URI;
}

// A MongoDB without a replica set. Tests that need one skip when it is not set.
export const STANDALONE_MONGODB_URI =
  process.env.BACKEND_API_TEST_STANDALONE_MONGODB_URI;

export function getTestDbUri(dbName: string, baseUri = getBaseUri()): string {

  // Handle both standard mongodb:// and mongodb+srv:// URIs
  try {
    const url = new URL(baseUri);
    url.pathname = `/${dbName}`;
    return url.toString();
  } catch {
    // Fallback for URIs that can't be parsed as URL
    // Replace the database name after the last /
    const lastSlashIndex = baseUri.lastIndexOf("/");
    if (lastSlashIndex !== -1) {
      const queryIndex = baseUri.indexOf("?", lastSlashIndex);
      if (queryIndex !== -1) {
        return (
          baseUri.substring(0, lastSlashIndex + 1) +
          dbName +
          baseUri.substring(queryIndex)
        );
      }
      return baseUri.substring(0, lastSlashIndex + 1) + dbName;
    }
    return baseUri + "/" + dbName;
  }
}
