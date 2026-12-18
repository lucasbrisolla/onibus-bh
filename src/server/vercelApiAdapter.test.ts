import { describe, expect, it, vi } from 'vitest';

import { createRateLimiter } from './rateLimiter';
import { createVercelApiHandler } from './vercelApiAdapter';
import type { ApiContractOperations } from './apiContractDispatcher';

describe('createVercelApiHandler', () => {
  it('responde 429 com Retry-After sem chegar à fonte quando o cliente passa do limite', async () => {
    const getLines = vi.fn(async () => ({ lines: [] }));
    const handler = createVercelApiHandler(
      { getLines } as unknown as ApiContractOperations,
      createRateLimiter({ maxRequests: 1, now: () => 0 }),
    );
    const request = {
      method: 'GET',
      url: '/api/linhas',
      query: {},
      headers: { 'x-real-ip': '203.0.113.7' },
    };
    const statuses: number[] = [];
    const setHeader = vi.fn();
    const response = {
      setHeader,
      status(code: number) {
        statuses.push(code);
        return { json: () => {} };
      },
    };

    await handler(request, response);
    await handler(request, response);

    expect(statuses).toEqual([200, 429]);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '60');
    expect(getLines).toHaveBeenCalledTimes(1);
  });
});
