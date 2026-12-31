export class NoPlaceError extends Error {
  constructor() {
    super('No place came free in time');
    this.name = 'NoPlaceError';
  }
}

interface PlaceOptions {
  maxWaitMs?: number;
  /** Goes ahead of everyone who isn't first, up to `maxFirst` at a time. */
  first?: boolean;
}

export interface Places {
  /**
   * Runs `task` once a place is free, in order of arrival. Throws NoPlaceError
   * if that takes longer than `maxWaitMs`.
   */
  run<T>(task: () => Promise<T>, options?: PlaceOptions): Promise<T>;
}

interface PlacesOptions {
  maxFirst?: number;
  pauseMs?: number;
  onEmpty?: () => void;
}

/** Lets `max` tasks run at once. A place stays taken for `pauseMs` afterwards. */
export function createPlaces(
  max: number,
  { maxFirst = max, pauseMs = 0, onEmpty }: PlacesOptions = {},
): Places {
  const createLine = (limit: number) => ({
    limit,
    taken: 0,
    waiting: [] as Array<() => void>,
  });
  const firstLine = createLine(maxFirst);
  const line = createLine(max);
  const taken = () => firstLine.taken + line.taken;

  const startWaiting = () => {
    while (taken() < max) {
      const next = [firstLine, line].find(
        (l) => l.waiting.length && l.taken < l.limit,
      );

      if (!next) {
        return;
      }

      next.taken++;
      next.waiting.shift()!();
    }
  };

  return {
    async run(task, { maxWaitMs, first = false } = {}) {
      const ownLine = first ? firstLine : line;

      await new Promise<void>((resolve, reject) => {
        let timer: NodeJS.Timeout | undefined;
        const start = () => {
          clearTimeout(timer);
          resolve();
        };

        if (maxWaitMs !== undefined) {
          timer = setTimeout(() => {
            const index = ownLine.waiting.indexOf(start);

            // Not in line means it has a place already.
            if (index !== -1) {
              ownLine.waiting.splice(index, 1);
              reject(new NoPlaceError());
            }
          }, maxWaitMs);
        }

        ownLine.waiting.push(start);
        startWaiting();
      });

      const giveBack = () => {
        ownLine.taken--;
        startWaiting();

        if (!taken()) {
          onEmpty?.();
        }
      };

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
const DEFAULT_FEED_PLACES = 25;
const DEFAULT_PAGE_PLACES = 20;

/**
 * Places for feeds. Lookups go first, because a person waits for them, but hold
 * at most a fifth of the places, so that they can't starve the schedule.
 */
export const createFeedPlaces = (max = DEFAULT_FEED_PLACES) =>
  createPlaces(max, { maxFirst: Math.max(Math.floor(max / 5), 1) });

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
      const runInTotal = () =>
        total.run(task, { maxWaitMs: Math.max(deadline - Date.now(), 0) });

      return site.run(runInTotal, { maxWaitMs });
    },
  };
}
