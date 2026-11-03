import { useStorage } from '@vueuse/core';
import { reactive } from 'vue';
import type { FavoriteStop } from '../domain/types';
import type { MobilibusStop } from '../domain/mobilibusTypes';
import type { StopSelection } from './stopSelection';
import type { MobilibusCatalog } from './mobilibusCatalog';

export function siuFavoriteKey(stop: FavoriteStop): string {
  return `siu:${stop.code}`;
}

export function mobilibusFavoriteKey(stop: MobilibusStop): string {
  return `otimo:${stop.projectId}:${stop.stopId}`;
}

const lowercaseAddressWords = new Set([
  'a',
  'as',
  'ao',
  'aos',
  'com',
  'da',
  'das',
  'de',
  'do',
  'dos',
  'e',
  'em',
  'na',
  'nas',
  'no',
  'nos',
  'para',
  'por',
]);

export function formatAddressTitle(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('pt-BR')
    .split(' ')
    .map((word, index) => {
      if (index > 0 && lowercaseAddressWords.has(word)) {
        return word;
      }

      return word.replace(
        /(^|[-'.])([a-záàâãéêíóôõúüç])/gu,
        (_match, separator: string, letter: string) =>
          `${separator}${letter.toLocaleUpperCase('pt-BR')}`,
      );
    })
    .join(' ');
}

export function createFavorites(siu: StopSelection, mobilibus: MobilibusCatalog) {
  const aliases = useStorage<Record<string, string>>('onibus-bh-favorite-aliases', {}, undefined, {
    writeDefaults: false,
    onError: () => {
      // Os nomes personalizados continuam disponíveis em memória.
    },
  });
  const state = reactive({
    aliases,
    editingKey: null as string | null,
    aliasDraft: '',
    pendingRemovalKey: null as string | null,
  });

  function displayName(key: string, address: string): string {
    return state.aliases[key] || formatAddressTitle(address);
  }

  function cancelRename(): void {
    state.editingKey = null;
    state.aliasDraft = '';
  }

  function beginRename(key: string): void {
    state.pendingRemovalKey = null;
    state.editingKey = key;
    state.aliasDraft = state.aliases[key] ?? '';
  }

  function saveAlias(key: string): void {
    const alias = state.aliasDraft.trim().slice(0, 40);
    if (alias) state.aliases[key] = alias;
    else delete state.aliases[key];
    cancelRename();
  }

  function askToRemove(key: string): void {
    cancelRename();
    state.pendingRemovalKey = key;
  }

  function cancelRemoval(): void {
    state.pendingRemovalKey = null;
  }

  function confirmRemoveMunicipal(stop: FavoriteStop): void {
    if (state.pendingRemovalKey !== siuFavoriteKey(stop)) return;
    siu.removeFavorite(stop.code);
    delete state.aliases[siuFavoriteKey(stop)];
    cancelRemoval();
  }

  function confirmRemoveMetropolitan(stop: MobilibusStop): void {
    if (state.pendingRemovalKey !== mobilibusFavoriteKey(stop)) return;
    mobilibus.removeFavoriteStop(stop);
    delete state.aliases[mobilibusFavoriteKey(stop)];
    cancelRemoval();
  }

  function toggleMunicipal(): void {
    siu.toggleFavorite();
  }

  function toggleMetropolitan(): void {
    mobilibus.toggleSelectedStopFavorite();
  }

  function clear(): void {
    for (const stop of [...siu.state.favoriteStops]) siu.removeFavorite(stop.code);
    for (const stop of [...mobilibus.state.favoriteStops]) mobilibus.removeFavoriteStop(stop);
    state.aliases = {};
    cancelRename();
    cancelRemoval();
  }

  return {
    state,
    displayName,
    beginRename,
    cancelRename,
    saveAlias,
    askToRemove,
    cancelRemoval,
    confirmRemoveMunicipal,
    confirmRemoveMetropolitan,
    toggleMunicipal,
    toggleMetropolitan,
    clear,
  };
}
