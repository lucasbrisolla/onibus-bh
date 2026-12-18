import { BadGatewayError, GatewayTimeoutError, ServiceUnavailableError } from './errors.js';

export const BREAKER_FAILURE_THRESHOLD = 5;
export const BREAKER_OPEN_MS = 30_000;

export interface CircuitBreaker {
  run<T>(operation: () => Promise<T>): Promise<T>;
}

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  openMs?: number;
  now?: () => number;
}

/** Só queda ou lentidão da fonte conta; um 404 ou um pedido inválido não derrubam o circuito. */
function isSourceFailure(error: unknown): boolean {
  return error instanceof BadGatewayError || error instanceof GatewayTimeoutError;
}

/**
 * Depois de falhas seguidas, responde na hora sem chamar a fonte; passado o intervalo,
 * deixa uma única tentativa passar. O estado vive na memória de cada instância.
 */
export function createCircuitBreaker(
  sourceName: string,
  options: CircuitBreakerOptions = {},
): CircuitBreaker {
  const threshold = options.failureThreshold ?? BREAKER_FAILURE_THRESHOLD;
  const openMs = options.openMs ?? BREAKER_OPEN_MS;
  const now = options.now ?? Date.now;
  let failures = 0;
  let openedAt: number | null = null;
  let isProbing = false;

  return {
    async run(operation) {
      const isOpen = openedAt !== null;
      if (openedAt !== null && (isProbing || now() - openedAt < openMs)) {
        throw new ServiceUnavailableError(
          `${sourceName} está indisponível. Tente novamente em instantes.`,
        );
      }
      if (isOpen) isProbing = true;

      try {
        const result = await operation();
        failures = 0;
        openedAt = null;
        return result;
      } catch (error) {
        if (isSourceFailure(error)) {
          failures += 1;
          if (isOpen || failures >= threshold) openedAt = now();
        } else {
          failures = 0;
          openedAt = null;
        }
        throw error;
      } finally {
        if (isOpen) isProbing = false;
      }
    },
  };
}
