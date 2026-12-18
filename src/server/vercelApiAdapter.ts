import type { VercelRequest } from '@vercel/node';
import {
  dispatchApiRequest,
  type ApiContractOperations,
  type ApiContractRequest,
  type ApiContractResponse,
} from './apiContractDispatcher.js';
import { defaultApiOperations } from './apiOperations.js';
import { createRateLimiter, type RateLimiter } from './rateLimiter.js';

export type VercelApiRequest = Pick<VercelRequest, 'method' | 'url' | 'query'> &
  Partial<Pick<VercelRequest, 'headers'>>;

export interface VercelApiResponse {
  setHeader?(name: string, value: string): unknown;
  status(statusCode: number): {
    json(body: unknown): unknown;
  };
}

function toContractRequest(request: VercelApiRequest): ApiContractRequest {
  return {
    method: request.method,
    url: request.url,
    query: request.query,
  };
}

export function resolveVercelApiRequest(
  request: VercelApiRequest,
  operations: ApiContractOperations = defaultApiOperations,
): Promise<ApiContractResponse | null> {
  return dispatchApiRequest(toContractRequest(request), operations);
}

const defaultRateLimiter = createRateLimiter();

// Na Vercel o `x-real-ip` é preenchido pela própria plataforma, não pelo cliente.
function clientKey(request: VercelApiRequest): string {
  const realIp = request.headers?.['x-real-ip'];
  return (Array.isArray(realIp) ? realIp[0] : realIp) ?? 'desconhecido';
}

export function createVercelApiHandler(
  operations: ApiContractOperations = defaultApiOperations,
  rateLimiter: RateLimiter = defaultRateLimiter,
) {
  return async function handleVercelApiRequest(
    request: VercelApiRequest,
    response: VercelApiResponse,
  ): Promise<void> {
    const retryAfterSeconds = rateLimiter.check(clientKey(request));
    if (retryAfterSeconds !== null) {
      response.setHeader?.('Retry-After', String(retryAfterSeconds));
      response.status(429).json({
        error: {
          code: 'too_many_requests',
          message: 'Muitas consultas em pouco tempo. Aguarde um instante.',
        },
      });
      return;
    }

    const result = await resolveVercelApiRequest(request, operations);
    if (!result) {
      return;
    }

    response.status(result.status).json(result.body);
  };
}
