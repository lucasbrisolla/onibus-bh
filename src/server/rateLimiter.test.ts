import { describe, expect, it } from 'vitest';

import { createRateLimiter } from './rateLimiter';

describe('createRateLimiter', () => {
  it('limita cada cliente separadamente e libera na janela seguinte', () => {
    let time = 0;
    const limiter = createRateLimiter({ maxRequests: 2, windowMs: 10_000, now: () => time });

    expect(limiter.check('a')).toBeNull();
    expect(limiter.check('a')).toBeNull();
    expect(limiter.check('a')).toBe(10);
    expect(limiter.check('b')).toBeNull();

    time = 10_000;
    expect(limiter.check('a')).toBeNull();
  });
});
