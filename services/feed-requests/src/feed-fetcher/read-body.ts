import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import type { Readable } from 'node:stream';
import { RequestStatus } from './types';

export class ResponseTooLargeError extends Error {
  // Read by the platform-providers router, which maps failures by this field.
  readonly requestStatus = RequestStatus.REFUSED_LARGE_FEED;

  constructor(readonly maxBytes: number) {
    super(`Response is larger than the limit of ${maxBytes} bytes`);
    this.name = 'ResponseTooLargeError';
  }
}

interface ReadBodyOptions {
  gzip: boolean;
  maxBytes: number;
  reserve: () => Promise<void>;
}

// Bodies up to this size are read without asking for room. Most feeds and
// pages are smaller, so they never wait for a large one.
export const SMALL_BODY_BYTES = 256 * 1024;

/**
 * Reads a response body into memory, at most `maxBytes` of it. The limit holds
 * for what is downloaded and for what it unpacks to, and is checked while
 * reading: a small file that unpacks to a large one never gets that far.
 * Passing the limit destroys the body, which ends the download.
 *
 * Past SMALL_BODY_BYTES it waits for `reserve`, once, before it reads on.
 */
export async function readBody(
  body: Readable,
  { gzip, maxBytes, reserve }: ReadBodyOptions,
): Promise<Buffer> {
  let reserved: Promise<void> | undefined;

  const limited = async function* (source: AsyncIterable<Buffer>) {
    let size = 0;

    for await (const chunk of source) {
      size += chunk.length;

      if (size > maxBytes) {
        throw new ResponseTooLargeError(maxBytes);
      }

      if (size > SMALL_BODY_BYTES) {
        await (reserved ??= reserve());
      }

      yield chunk;
    }
  };

  const chunks: Buffer[] = [];
  const collect = async (source: AsyncIterable<Buffer>) => {
    for await (const chunk of limited(source)) {
      chunks.push(chunk);
    }
  };

  if (gzip) {
    await pipeline(body, limited, createGunzip(), collect);
  } else {
    await pipeline(body, collect);
  }

  return Buffer.concat(chunks);
}
