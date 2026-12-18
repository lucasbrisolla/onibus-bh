export const RATE_LIMIT_MAX_REQUESTS = 300;
export const RATE_LIMIT_WINDOW_MS = 60_000;

export interface RateLimiter {
  /** Segundos a esperar, ou `null` quando o pedido pode seguir. */
  check(clientKey: string): number | null;
}

export interface RateLimiterOptions {
  maxRequests?: number;
  windowMs?: number;
  now?: () => number;
}

/**
 * Janela fixa por cliente, na memória da instância: segura rajadas e laços descontrolados,
 * mas não é uma cota global entre instâncias serverless.
 */
export function createRateLimiter(options: RateLimiterOptions = {}): RateLimiter {
  const maxRequests = options.maxRequests ?? RATE_LIMIT_MAX_REQUESTS;
  const windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
  const now = options.now ?? Date.now;
  const windows = new Map<string, { startedAt: number; count: number }>();
  let nextSweepAt = 0;

  return {
    check(clientKey) {
      const time = now();
      if (time >= nextSweepAt) {
        for (const [key, window] of windows) {
          if (time - window.startedAt >= windowMs) windows.delete(key);
        }
        nextSweepAt = time + windowMs;
      }

      let window = windows.get(clientKey);
      if (!window || time - window.startedAt >= windowMs) {
        window = { startedAt: time, count: 0 };
        windows.set(clientKey, window);
      }

      window.count += 1;
      return window.count > maxRequests
        ? Math.ceil((window.startedAt + windowMs - time) / 1000)
        : null;
    },
  };
}
