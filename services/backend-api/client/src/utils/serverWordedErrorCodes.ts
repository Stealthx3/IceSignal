// Errors whose text comes from the server, because only the server knows the
// numbers or the cause. Every other code gets its text from
// getStandardErrorCodeMessage.
const SERVER_WORDED_ERROR_CODES = ["FEED_LIMIT_REACHED", "WORKSPACES_NOT_SET_UP"];

export const isServerWordedErrorCode = (code?: string) =>
  !!code && SERVER_WORDED_ERROR_CODES.includes(code);
