export enum FeedResponseRequestStatus {
  InternalError = "INTERNAL_ERROR",
  ParseError = "PARSE_ERROR",
  Success = "SUCCESS",
  BadStatusCode = "BAD_STATUS_CODE",
  FetchError = "FETCH_ERROR",
  FetchTimeout = "FETCH_TIMEOUT",
  MatchedHash = "MATCHED_HASH",
  InvalidSslCertificate = "INVALID_SSL_CERTIFICATE",
  RefusedLargeFeed = "REFUSED_LARGE_FEED",
}

interface FeedResponseInternalError {
  requestStatus: FeedResponseRequestStatus.InternalError;
}

interface FeedResponseMatchedHash {
  requestStatus: FeedResponseRequestStatus.MatchedHash;
}

interface FeedResponseInvalidSslCertificate {
  requestStatus: FeedResponseRequestStatus.InvalidSslCertificate;
}

interface FeedResponseRefusedLargeFeed {
  requestStatus: FeedResponseRequestStatus.RefusedLargeFeed;
}

interface FeedResponseFetchError {
  requestStatus: FeedResponseRequestStatus.FetchError;
}

interface FeedResponseBadStatusCodeError {
  requestStatus: FeedResponseRequestStatus.BadStatusCode;
  response: {
    statusCode: number;
  };
}

interface FeedResponseParseError {
  requestStatus: FeedResponseRequestStatus.ParseError;
  response: {
    statusCode: number;
  };
}

interface FeedResponseSuccess {
  requestStatus: FeedResponseRequestStatus.Success;
  response: {
    body: string;
    hash: string;
    statusCode: number;
  };
}

export type FeedResponse =
  | FeedResponseInternalError
  | FeedResponseParseError
  | FeedResponseSuccess
  | FeedResponseFetchError
  | FeedResponseBadStatusCodeError
  | FeedResponseMatchedHash
  | FeedResponseInvalidSslCertificate
  | FeedResponseRefusedLargeFeed;

export interface FeedRequestLookupDetails {
  key: string;
  url?: string;
  headers?: Record<string, string>;
}

export type FetchFeedResult =
  | { requestStatus: FeedResponseRequestStatus.MatchedHash }
  | {
      requestStatus: FeedResponseRequestStatus.Success;
      body: string;
      bodyHash: string;
    };
