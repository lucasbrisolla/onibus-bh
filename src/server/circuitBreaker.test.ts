import { describe, expect, it, vi } from 'vitest';

import { createCircuitBreaker } from './circuitBreaker';
import { BadGatewayError, NotFoundError, ServiceUnavailableError } from './errors';

const down = () => Promise.reject(new BadGatewayError('fora'));

describe('createCircuitBreaker', () => {
  it('para de chamar a fonte depois de falhas seguidas', async () => {
    const breaker = createCircuitBreaker('SIU', { failureThreshold: 2, now: () => 0 });
    const operation = vi.fn(down);

    await expect(breaker.run(operation)).rejects.toBeInstanceOf(BadGatewayError);
    await expect(breaker.run(operation)).rejects.toBeInstanceOf(BadGatewayError);
    await expect(breaker.run(operation)).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('testa a fonte uma vez depois do intervalo e fecha quando ela volta', async () => {
    let time = 0;
    const breaker = createCircuitBreaker('SIU', {
      failureThreshold: 1,
      openMs: 1000,
      now: () => time,
    });
    await expect(breaker.run(down)).rejects.toBeInstanceOf(BadGatewayError);

    time = 1000;
    await expect(breaker.run(down)).rejects.toBeInstanceOf(BadGatewayError);
    await expect(breaker.run(down)).rejects.toBeInstanceOf(ServiceUnavailableError);

    time = 2000;
    await expect(breaker.run(async () => 'ok')).resolves.toBe('ok');
    await expect(breaker.run(async () => 'ok')).resolves.toBe('ok');
  });

  it('não abre por recurso inexistente', async () => {
    const breaker = createCircuitBreaker('Mobilibus', { failureThreshold: 1 });
    const missing = () => Promise.reject(new NotFoundError('não há'));

    await expect(breaker.run(missing)).rejects.toBeInstanceOf(NotFoundError);
    await expect(breaker.run(missing)).rejects.toBeInstanceOf(NotFoundError);
  });
});
