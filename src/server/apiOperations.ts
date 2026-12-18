import type { ApiContractOperations } from './apiContractDispatcher.js';
import { createJsonpTransport } from './jsonpTransport.js';
import { createSiuOperations } from './siuOperations.js';
import { createMobilibusClient, type MobilibusClient } from './mobilibusClient.js';
import { createCircuitBreaker } from './circuitBreaker.js';

const siuTransport = createJsonpTransport();
const siuBreaker = createCircuitBreaker('SIU Mobile');
const siuOperations = createSiuOperations({
  requestJsonp: (path, options) => siuBreaker.run(() => siuTransport.requestJsonp(path, options)),
});

export function createApiOperations(
  mobilibus: MobilibusClient = createMobilibusClient(),
): ApiContractOperations {
  return {
    ...siuOperations,
    searchMobilibusLines: mobilibus.searchLines,
    getMobilibusTimetable: mobilibus.getTimetable,
    getMobilibusStops: mobilibus.getStopsInTile,
    getMobilibusDepartures: mobilibus.getDepartures,
  };
}

export const defaultApiOperations = createApiOperations();
