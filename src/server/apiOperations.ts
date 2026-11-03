import type { ApiContractOperations } from './apiContractDispatcher.js';
import { createJsonpTransport } from './jsonpTransport.js';
import { createSiuOperations } from './siuOperations.js';
import { createMobilibusClient, type MobilibusClient } from './mobilibusClient.js';

const siuOperations = createSiuOperations(createJsonpTransport());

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
