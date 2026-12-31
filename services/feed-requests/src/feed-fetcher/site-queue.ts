export class SiteBusyError extends Error {
  constructor(site: string) {
    super(`Too many pages of ${site} are waiting`);
    this.name = 'SiteBusyError';
  }
}

interface Site {
  running: number;
  waiting: Array<() => void>;
}

export interface SiteQueue {
  /** Runs `task` when it is its turn; throws SiteBusyError if that takes too long. */
  run<T>(site: string, task: () => Promise<T>): Promise<T>;
}

/**
 * Keeps article page requests polite: at most `maxAtOnce` pages of one site at
 * a time, across all feeds, with a pause after each one. It counts within this
 * process, and only the API process requests article pages.
 */
export function createSiteQueue({
  maxAtOnce = 2,
  pauseMs = 500,
  maxWaitMs = 20_000,
} = {}): SiteQueue {
  const sites = new Map<string, Site>();

  return {
    async run(name, task) {
      const site = sites.get(name) ?? { running: 0, waiting: [] };
      sites.set(name, site);

      if (site.running < maxAtOnce) {
        site.running++;
      } else {
        // The place passes from the page that is done to the first waiting one.
        await new Promise<void>((resolve, reject) => {
          const start = () => {
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(() => {
            site.waiting.splice(site.waiting.indexOf(start), 1);
            reject(new SiteBusyError(name));
          }, maxWaitMs);
          site.waiting.push(start);
        });
      }

      try {
        return await task();
      } finally {
        setTimeout(() => {
          const next = site.waiting.shift();

          if (next) {
            next();
          } else if (--site.running === 0) {
            sites.delete(name);
          }
        }, pauseMs);
      }
    },
  };
}
