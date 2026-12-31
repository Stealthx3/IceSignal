export class NoPlaceError extends Error {
  constructor() {
    super('No place came free in time');
    this.name = 'NoPlaceError';
  }
}

export interface Places {
  /**
   * Runs `task` once a place is free, in order of arrival. Throws NoPlaceError
   * if that takes longer than `maxWaitMs`.
   */
  run<T>(task: () => Promise<T>, maxWaitMs?: number): Promise<T>;
}

/** Lets `max` tasks run at once. A place stays taken for `pauseMs` afterwards. */
export function createPlaces(
  max: number,
  { pauseMs = 0, onEmpty }: { pauseMs?: number; onEmpty?: () => void } = {},
): Places {
  let taken = 0;
  const waiting: Array<() => void> = [];

  const giveBack = () => {
    const next = waiting.shift();

    // The place passes straight on, so nobody new can slip in between.
    if (next) {
      next();
    } else if (--taken === 0) {
      onEmpty?.();
    }
  };

  const take = async (maxWaitMs?: number) => {
    if (taken < max) {
      taken++;

      return;
    }

    await new Promise<void>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const start = () => {
        clearTimeout(timer);
        resolve();
      };

      if (maxWaitMs !== undefined) {
        timer = setTimeout(() => {
          waiting.splice(waiting.indexOf(start), 1);
          reject(new NoPlaceError());
        }, maxWaitMs);
      }

      waiting.push(start);
    });
  };

  return {
    async run(task, maxWaitMs) {
      await take(maxWaitMs);

      try {
        return await task();
      } finally {
        if (pauseMs) {
          setTimeout(giveBack, pauseMs);
        } else {
          giveBack();
        }
      }
    },
  };
}

// The defaults of FEED_REQUESTS_MAX_CONCURRENT_FEEDS and
// FEED_REQUESTS_MAX_CONCURRENT_ARTICLE_PAGES.
export const DEFAULT_FEED_PLACES = 25;
export const DEFAULT_PAGE_PLACES = 20;

export interface PagePlaces {
  /** `url` decides the site. Throws NoPlaceError if the wait is too long. */
  run<T>(url: string, task: () => Promise<T>): Promise<T>;
}

/**
 * Places for article pages: a few for each site, with a pause, so that no site
 * gets a burst, and a total for all sites. One time limit covers both waits.
 * It counts within this process, and only the API requests article pages.
 */
export function createPagePlaces({
  max = DEFAULT_PAGE_PLACES,
  maxPerSite = 2,
  pauseMs = 500,
  maxWaitMs = 20_000,
} = {}): PagePlaces {
  const total = createPlaces(max);
  const sites = new Map<string, Places>();

  return {
    async run(url, task) {
      const name = new URL(url).hostname.replace(/^www\./, '');
      const site =
        sites.get(name) ??
        createPlaces(maxPerSite, {
          pauseMs,
          onEmpty: () => sites.delete(name),
        });
      sites.set(name, site);

      const deadline = Date.now() + maxWaitMs;

      // The site comes first: pages that wait for a busy site must not take
      // places that other sites could use.
      return site.run(
        () => total.run(task, Math.max(deadline - Date.now(), 0)),
        maxWaitMs,
      );
    },
  };
}
