import { useStorage } from '@vueuse/core';
import { computed, reactive } from 'vue';
import { loadThemeMode, type ThemeMode } from './settingsStore';
import { createNotificationService } from './notificationService';

interface PreferencesOptions {
  notifications: ReturnType<typeof createNotificationService>;
  resetFavorites(): void;
  resetAlerts(): void;
}

export function createPreferences(options: PreferencesOptions) {
  const themeMode = useStorage<ThemeMode>('onibus-bh-theme', loadThemeMode(), undefined, {
    writeDefaults: false,
    serializer: {
      read: value => (value === 'dark' ? 'dark' : 'light'),
      write: value => value,
    },
    onError: () => {
      // O tema continua funcionando em memória quando o storage não está disponível.
    },
  });
  const monochromeMap = useStorage<boolean>('onibus-bh-map-monochrome', false, undefined, {
    writeDefaults: false,
    serializer: {
      read: value => value === 'true',
      write: value => (value ? 'true' : 'false'),
    },
    onError: () => {
      // A preferência continua funcionando em memória quando o storage não está disponível.
    },
  });
  const state = reactive({
    themeMode,
    monochromeMap,
    permission: options.notifications.getPermission(),
  });
  const permissionLabel = computed(() => {
    if (state.permission === 'granted') return 'Permitida';
    if (state.permission === 'denied') return 'Bloqueada';
    if (state.permission === 'unsupported') return 'Indisponível';
    return 'Não solicitada';
  });

  async function requestPermission() {
    state.permission = await options.notifications.requestPermission();
    return state.permission;
  }

  function toggleTheme(): void {
    state.themeMode = state.themeMode === 'dark' ? 'light' : 'dark';
  }

  function clearSavedData(): void {
    if (
      !window.confirm(
        'Limpar alertas, favoritos, nomes e preferências salvos neste dispositivo? Essa ação não pode ser desfeita.',
      )
    )
      return;

    options.resetFavorites();
    options.resetAlerts();
    try {
      window.localStorage.removeItem('onibus-bh-theme');
      window.localStorage.removeItem('onibus-bh-map-monochrome');
      window.localStorage.removeItem('onibus-bh-selected-stop');
    } catch {
      // A recarga restaura os padrões também quando o armazenamento está indisponível.
    }
    window.location.reload();
  }

  return { state, permissionLabel, requestPermission, toggleTheme, clearSavedData };
}
