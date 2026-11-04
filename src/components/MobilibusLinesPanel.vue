<script setup lang="ts">
import { Clock3, Search, Star } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type {
  MobilibusDeparture,
  MobilibusDeparturesStatus,
  MobilibusMapTile,
  MobilibusStop,
  MobilibusStopsStatus,
  MobilibusStopDepartures,
} from '../domain/mobilibusTypes';
import MobilibusMap from './MobilibusMap.vue';
import MobilePanelSheet from './MobilePanelSheet.vue';

// Acima disso, "em 485 min" deixa de ajudar; o horário programado basta.
const MAX_RELATIVE_DEPARTURE_MS = 3 * 60 * 60 * 1000;

interface DepartureGroup {
  key: string;
  shortName: string;
  lineColor: string | null;
  lineName: string;
  headsign: string;
  departures: MobilibusDeparture[];
}

const props = defineProps<{
  stops: MobilibusStop[];
  stopsStatus: MobilibusStopsStatus;
  stopsError: string | null;
  selectedStop: MobilibusStop | null;
  departuresStatus: MobilibusDeparturesStatus;
  departures: MobilibusStopDepartures | null;
  departuresError: string | null;
  isSelectedStopFavorite: boolean;
  themeMode: 'light' | 'dark';
  monochromeMap: boolean;
}>();

const departureFilter = ref('');
const currentTime = ref(Date.now());
let currentTimeInterval: number | null = null;

const emit = defineEmits<{
  requestMapTiles: [tiles: MobilibusMapTile[]];
  retryMap: [];
  selectStop: [stop: MobilibusStop];
  retryDepartures: [];
  toggleSelectedStopFavorite: [];
  toggleTheme: [];
}>();

onMounted(() => {
  currentTimeInterval = window.setInterval(() => {
    currentTime.value = Date.now();
  }, 30_000);
});

onBeforeUnmount(() => {
  if (currentTimeInterval !== null) {
    window.clearInterval(currentTimeInterval);
  }
});

function formatDepartureTime(departure: MobilibusDeparture): string {
  return departure.nextDay ? `${departure.scheduledTime} (+1)` : departure.scheduledTime;
}

function normalizeLineColor(color: string | null): string | null {
  const value = color?.trim() ?? '';
  return /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value) ? value : null;
}

function readableTextColor(background: string): '#000000' | '#FFFFFF' {
  const hex = background.slice(1);
  const expanded = hex.length === 3 ? [...hex].map(channel => channel + channel).join('') : hex;
  const channels = [0, 2, 4].map(
    index => Number.parseInt(expanded.slice(index, index + 2), 16) / 255,
  );
  const luminance = channels
    .map(channel => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);

  return luminance > 0.179 ? '#000000' : '#FFFFFF';
}

function compareDepartureTimes(left: MobilibusDeparture, right: MobilibusDeparture): number {
  if (left.nextDay !== right.nextDay) {
    return left.nextDay ? 1 : -1;
  }

  return left.scheduledTime.localeCompare(right.scheduledTime);
}

function relativeDepartureText(departure: MobilibusDeparture): string | null {
  const rawReferenceTime = props.departures?.referenceTime;
  const scheduleMatch = departure.scheduledTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (rawReferenceTime === null || rawReferenceTime === undefined || !scheduleMatch) {
    return null;
  }

  const referenceTime =
    rawReferenceTime < 1_000_000_000_000 ? rawReferenceTime * 1000 : rawReferenceTime;
  if (!Number.isFinite(referenceTime)) {
    return null;
  }

  const age = currentTime.value - referenceTime;
  if (age < -30_000 || age > 120_000) {
    return null;
  }

  const referenceDate = new Date(referenceTime);
  const hour = Number(scheduleMatch[1]);
  const minute = Number(scheduleMatch[2]);
  const second = Number(scheduleMatch[3] ?? 0);
  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const scheduledDate = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + (departure.nextDay ? 1 : 0),
    hour,
    minute,
    second,
  );
  const remaining = scheduledDate.getTime() - currentTime.value;
  if (remaining <= 0 || remaining > MAX_RELATIVE_DEPARTURE_MS) {
    return null;
  }

  return `em ${Math.max(1, Math.ceil(remaining / 60_000))} min`;
}

function formatDepartureDetails(departure: MobilibusDeparture): string | null {
  const details = [
    departure.vehicleId ? `Ônibus ${departure.vehicleId}` : null,
    formatPositionAge(departure.positionAge),
    formatDelay(departure.delay),
  ].filter((value): value is string => value !== null);

  return details.length > 0 ? details.join(' · ') : null;
}

function formatPositionAge(positionAge: number | null): string | null {
  if (positionAge === null) {
    return null;
  }

  if (positionAge < 60) {
    return `Atualização há ${Math.round(positionAge)}s`;
  }

  return `Atualização há ${Math.round(positionAge / 60)}min`;
}

function formatDelay(delay: number | null): string | null {
  if (delay === null || delay === 0) {
    return null;
  }

  const value = Math.abs(Math.round(delay));
  const unit = value < 60 ? `${value}s` : `${Math.round(value / 60)}min`;
  return delay > 0 ? `Atraso informado: ${unit}` : `Adiantado: ${unit}`;
}

const filteredDepartureGroups = computed<DepartureGroup[]>(() => {
  const departures = props.departures?.departures ?? [];
  const query = departureFilter.value.trim().toLocaleLowerCase('pt-BR');
  const groups = new Map<string, DepartureGroup>();

  for (const departure of departures) {
    const key = `${departure.routeId}:${departure.headsign.trim().toLocaleLowerCase('pt-BR')}`;
    const group = groups.get(key);
    if (group) {
      group.departures.push(departure);
      group.lineColor ??= normalizeLineColor(departure.color);
      continue;
    }

    groups.set(key, {
      key,
      shortName: departure.shortName,
      lineColor: normalizeLineColor(departure.color),
      lineName: departure.lineName,
      headsign: departure.headsign,
      departures: [departure],
    });
  }

  return [...groups.values()]
    .map(group => {
      const groupMatches = [group.shortName, group.lineName, group.headsign].some(value =>
        value.toLocaleLowerCase('pt-BR').includes(query),
      );
      const matchingDepartures =
        groupMatches || !query
          ? group.departures
          : group.departures.filter(departure =>
              departure.vehicleId?.toLocaleLowerCase('pt-BR').includes(query),
            );

      return {
        ...group,
        departures: [...matchingDepartures].sort(compareDepartureTimes),
      };
    })
    .filter(group => group.departures.length > 0)
    .sort((left, right) => compareDepartureTimes(left.departures[0], right.departures[0]));
});

watch(
  () => props.selectedStop?.stopId,
  () => {
    departureFilter.value = '';
  },
);
</script>

<template>
  <section
    class="section-page mobilibus-page mobilibus-lines-page tw:grid tw:min-h-[calc(100vh-79px)] tw:content-start tw:gap-5 tw:overflow-hidden tw:bg-white tw:p-0 tw:dark:bg-bh-surface-2 tw:dark:text-[#e5e7eb] tw:max-[920px]:min-h-[calc(100vh-62px)]"
    aria-label="Mapa e pontos do Ótimo"
  >
    <div
      class="mobilibus-lines-map-layout tw:relative tw:grid tw:min-h-[calc(100vh-79px)] tw:grid-cols-[360px_minmax(0,1fr)] tw:max-[920px]:min-h-[calc(100vh-62px)] tw:max-[920px]:grid-cols-1"
    >
      <div
        class="mobilibus-lines-map-stage tw:isolate tw:relative tw:col-start-2 tw:row-start-1 tw:min-w-0 tw:max-[920px]:col-start-1 tw:max-[920px]:row-start-1"
      >
        <MobilibusMap
          :stops="stops"
          :status="stopsStatus"
          :error="stopsError"
          :theme-mode="themeMode"
          :monochrome-map="monochromeMap"
          :selected-stop-id="selectedStop?.stopId ?? null"
          @request-tiles="emit('requestMapTiles', $event)"
          @retry="emit('retryMap')"
          @select-stop="emit('selectStop', $event)"
          @toggle-theme="emit('toggleTheme')"
        />
      </div>

      <MobilePanelSheet
        class="mobilibus-mobile-bottom-sheet"
        panel-name="do Ótimo"
        placement="map"
        :theme-mode="themeMode"
      >
        <aside
          class="mobilibus-lines-control-panel tw:relative tw:z-[1] tw:col-start-1 tw:row-start-1 tw:grid tw:min-h-[calc(100vh-79px)] tw:min-w-0 tw:max-h-[calc(100vh-79px)] tw:content-start tw:gap-4 tw:overflow-y-auto tw:rounded-none tw:border-r tw:border-bh-border tw:bg-white tw:p-[18px] tw:shadow-none tw:backdrop-blur-none tw:dark:border-[#1f4a47] tw:dark:bg-bh-surface-2 tw:dark:text-[#e5e7eb] tw:max-[920px]:z-auto tw:max-[920px]:col-auto tw:max-[920px]:row-auto tw:max-[920px]:min-h-0 tw:max-[920px]:flex-1 tw:max-[920px]:h-[calc(100%-34px)] tw:max-[920px]:max-h-[calc(100%-34px)] tw:max-[920px]:gap-3 tw:max-[920px]:border-0 tw:max-[920px]:bg-transparent tw:max-[920px]:p-[6px_14px_10px]"
          aria-label="Detalhes do ponto do Ótimo"
        >
          <template v-if="selectedStop">
            <header
              class="selected-stop-card mobilibus-selected-stop-card tw:flex tw:items-center tw:gap-3"
              aria-labelledby="selected-mobilibus-stop"
            >
              <div class="tw:grid tw:min-w-0 tw:flex-1 tw:gap-0.5">
                <h3
                  id="selected-mobilibus-stop"
                  class="tw:m-0 tw:text-bh-title tw:text-[1.05rem] tw:leading-[1.3] tw:dark:text-[#f9fafb]"
                >
                  {{ selectedStop.name }}
                </h3>
                <p
                  v-if="selectedStop.address || selectedStop.code"
                  class="mobilibus-selected-stop-address tw:m-0 tw:text-[0.8rem] tw:leading-[1.35] tw:text-bh-muted tw:dark:text-[#9eb7b4]"
                >
                  {{
                    [selectedStop.address, selectedStop.code && `Código ${selectedStop.code}`]
                      .filter(Boolean)
                      .join(' · ')
                  }}
                </p>
              </div>
              <button
                type="button"
                class="favorite-stop-button tw:grid tw:size-11 tw:shrink-0 tw:place-items-center tw:rounded-full tw:border tw:border-[var(--bh-accent-16)] tw:bg-[var(--bh-accent-08)] tw:p-0 tw:text-bh-accent tw:transition-colors tw:duration-[160ms] tw:hover:bg-[var(--bh-accent-16)] tw:dark:border-[var(--bh-focus-16)] tw:dark:bg-[var(--bh-mint-08)] tw:dark:text-[#5eead4] tw:dark:hover:bg-[var(--bh-mint-16)]"
                :class="
                  isSelectedStopFavorite
                    ? 'tw:border-[#d97706] tw:bg-[#fff7ed] tw:text-[#d97706] tw:dark:border-[#fbbf24] tw:dark:bg-[#3b2410] tw:dark:text-[#fbbf24]'
                    : ''
                "
                :aria-label="
                  isSelectedStopFavorite
                    ? 'Remover ponto Ótimo dos favoritos'
                    : 'Salvar ponto Ótimo'
                "
                :title="
                  isSelectedStopFavorite
                    ? 'Remover ponto Ótimo dos favoritos'
                    : 'Salvar ponto Ótimo'
                "
                :data-active="isSelectedStopFavorite"
                @click="emit('toggleSelectedStopFavorite')"
              >
                <Star
                  class="tw:size-4"
                  :class="isSelectedStopFavorite ? 'tw:fill-current' : ''"
                  aria-hidden="true"
                />
              </button>
            </header>

            <section
              class="mobilibus-stop-departures-section tw:grid tw:gap-3"
              aria-label="Ônibus neste ponto"
            >
              <label
                class="mobilibus-stop-filter tw:relative tw:block"
                for="mobilibus-stop-filter-input"
              >
                <span class="tw:sr-only">Filtrar linha ou ônibus</span>
                <Search
                  class="tw:pointer-events-none tw:absolute tw:left-3 tw:top-1/2 tw:size-4 tw:-translate-y-1/2 tw:text-bh-muted"
                  aria-hidden="true"
                />
                <input
                  id="mobilibus-stop-filter-input"
                  v-model="departureFilter"
                  type="search"
                  inputmode="numeric"
                  autocomplete="off"
                  placeholder="Filtrar por número da linha"
                  class="tw:w-full tw:min-w-0 tw:pl-9 tw:dark:border-[#28514d] tw:dark:bg-bh-surface-inset tw:dark:text-[#e5e7eb]"
                />
              </label>

              <div
                v-if="departuresStatus === 'loading'"
                class="mobilibus-state tw:grid tw:gap-3"
                role="status"
                aria-live="polite"
              >
                <span class="tw:sr-only">Carregando partidas do ponto</span>
                <span
                  v-for="placeholder in 3"
                  :key="placeholder"
                  class="tw:grid tw:gap-2 tw:border-b tw:border-bh-border tw:pb-3 tw:dark:border-[#1f4a47]"
                  aria-hidden="true"
                >
                  <span
                    class="tw:h-5 tw:w-2/3 tw:animate-pulse tw:rounded tw:bg-[#e4e7ec] tw:dark:bg-[#28514d]"
                  ></span>
                  <span
                    class="tw:h-7 tw:w-1/2 tw:animate-pulse tw:rounded-lg tw:bg-[#f2f4f7] tw:dark:bg-[#1f4a47]"
                  ></span>
                </span>
              </div>
              <p
                v-else-if="departuresStatus === 'empty'"
                class="mobilibus-state tw:m-0 tw:text-[0.88rem] tw:leading-[1.45] tw:text-bh-muted tw:dark:text-[#c7d7d4]"
                role="status"
              >
                Nenhuma partida foi informada para este ponto agora.
              </p>
              <div
                v-else-if="departuresStatus === 'error'"
                class="mobilibus-state mobilibus-state--error tw:flex tw:items-center tw:justify-between tw:gap-3 tw:rounded-lg tw:border tw:border-[#fda29b] tw:bg-[#fff5f5] tw:p-3 tw:text-[0.86rem] tw:leading-[1.4] tw:text-[#b42318] tw:dark:border-[#7f1d1d] tw:dark:bg-[#3b1717] tw:dark:text-[#fecaca]"
                role="alert"
              >
                <span>{{ departuresError ?? 'Não foi possível consultar este ponto.' }}</span>
                <button
                  type="button"
                  class="primary tw:shrink-0 tw:border-bh-primary tw:bg-bh-primary tw:px-2.5 tw:py-2 tw:text-[.76rem] tw:text-bh-on-primary tw:dark:border-[#2dd4bf] tw:dark:bg-[#2dd4bf]"
                  @click="emit('retryDepartures')"
                >
                  Tentar novamente
                </button>
              </div>
              <p
                v-else-if="departures && filteredDepartureGroups.length === 0"
                class="mobilibus-state tw:m-0 tw:text-[0.88rem] tw:leading-[1.45] tw:text-bh-muted tw:dark:text-[#c7d7d4]"
                role="status"
              >
                Nenhum ônibus corresponde ao número informado.
              </p>
              <template v-else-if="departures">
                <p
                  class="mobilibus-departure-legend tw:m-0 tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-1 tw:text-[0.74rem] tw:font-semibold tw:text-bh-muted tw:dark:text-[#9eb7b4]"
                >
                  <span class="tw:inline-flex tw:items-center tw:gap-1.5">
                    <span
                      class="tw:size-1.5 tw:rounded-full tw:bg-[#16a34a] tw:dark:bg-[#4ade80]"
                      aria-hidden="true"
                    ></span>
                    Em tempo real
                  </span>
                  <span class="tw:inline-flex tw:items-center tw:gap-1.5">
                    <Clock3 class="tw:size-3.5" aria-hidden="true" />
                    Programado
                  </span>
                </p>

                <div class="mobilibus-departure-list tw:grid" aria-live="polite">
                  <article
                    v-for="group in filteredDepartureGroups"
                    :key="group.key"
                    class="mobilibus-departure-group mobilibus-departure-card tw:grid tw:gap-2.5 tw:border-t tw:border-bh-border tw:py-3.5 tw:first:border-t-0 tw:dark:border-[#1f4a47]"
                  >
                    <div class="tw:flex tw:items-start tw:gap-3">
                      <strong
                        class="tw:inline-flex tw:min-w-[3.25rem] tw:shrink-0 tw:items-center tw:justify-center tw:rounded-lg tw:px-2 tw:py-1.5 tw:text-[0.98rem] tw:font-extrabold tw:leading-none tw:tabular-nums"
                        :class="
                          group.lineColor
                            ? ''
                            : 'tw:bg-bh-highlight tw:text-bh-primary-hover tw:dark:bg-[#134e4a] tw:dark:text-[#99f6e4]'
                        "
                        :style="
                          group.lineColor
                            ? {
                                backgroundColor: group.lineColor,
                                color: readableTextColor(group.lineColor),
                              }
                            : undefined
                        "
                        >{{ group.shortName }}</strong
                      >
                      <div class="tw:grid tw:min-w-0 tw:gap-0.5">
                        <span
                          class="tw:break-words tw:text-[0.9rem] tw:font-bold tw:leading-[1.3] tw:text-bh-text tw:dark:text-[#e5e7eb]"
                          >{{ group.headsign }}</span
                        >
                        <small
                          v-if="group.lineName && group.lineName !== group.shortName"
                          class="tw:break-words tw:text-[0.74rem] tw:leading-[1.3] tw:text-bh-muted tw:dark:text-[#9eb7b4]"
                          >{{ group.lineName }}</small
                        >
                      </div>
                    </div>

                    <ul
                      class="mobilibus-departure-times tw:m-0 tw:flex tw:list-none tw:flex-wrap tw:gap-1.5 tw:p-0"
                    >
                      <li
                        v-for="(departure, departureIndex) in group.departures"
                        :key="`${departure.routeId}-${departure.scheduledTime}-${departure.vehicleId ?? departureIndex}`"
                        class="mobilibus-departure-chip tw:inline-flex tw:items-center tw:gap-1.5 tw:rounded-full tw:border tw:px-2.5 tw:py-1 tw:text-[0.82rem] tw:font-bold tw:tabular-nums"
                        :class="
                          departure.realtime
                            ? 'tw:border-[#a7f3d0] tw:bg-[#f0fdf4] tw:text-[#166534] tw:dark:border-[#1f6651] tw:dark:bg-[#153a2c] tw:dark:text-[#86efac]'
                            : 'tw:border-[#d0d5dd] tw:bg-[#f9fafb] tw:text-[#475467] tw:dark:border-[#28514d] tw:dark:bg-bh-surface-inset tw:dark:text-[#c7d7d4]'
                        "
                        :aria-label="`${departure.realtime ? 'Em tempo real' : 'Programado'}, às ${formatDepartureTime(departure)}${relativeDepartureText(departure) ? `, ${relativeDepartureText(departure)} pelo horário informado` : ''}`"
                        :title="formatDepartureDetails(departure) ?? undefined"
                      >
                        <span
                          v-if="departure.realtime"
                          class="tw:size-1.5 tw:shrink-0 tw:animate-pulse tw:rounded-full tw:bg-[#16a34a] tw:dark:bg-[#4ade80]"
                          aria-hidden="true"
                        ></span>
                        <Clock3 v-else class="tw:size-3 tw:shrink-0" aria-hidden="true" />
                        <time>{{ formatDepartureTime(departure) }}</time>
                        <span v-if="relativeDepartureText(departure)" class="tw:font-semibold">
                          · {{ relativeDepartureText(departure) }}
                        </span>
                      </li>
                    </ul>
                  </article>
                </div>
                <small
                  v-if="
                    filteredDepartureGroups.some(group =>
                      group.departures.some(departure => relativeDepartureText(departure)),
                    )
                  "
                  class="tw:text-[0.7rem] tw:leading-[1.35] tw:text-bh-muted tw:dark:text-[#9eb7b4]"
                  >Tempo calculado a partir do horário informado na consulta.</small
                >
              </template>
            </section>
          </template>

          <div
            v-else
            class="mobilibus-stop-empty tw:grid tw:gap-1 tw:rounded-lg tw:bg-[#f9fafb] tw:p-3.5 tw:text-bh-text tw:dark:bg-bh-surface-inset tw:dark:text-[#e5e7eb]"
            role="status"
          >
            <strong class="tw:text-[0.95rem]">Selecione um ponto no mapa</strong>
            <span class="tw:text-bh-muted tw:text-[0.82rem] tw:dark:text-[#9eb7b4]"
              >Os horários dos ônibus aparecerão aqui.</span
            >
          </div>
        </aside>
      </MobilePanelSheet>
    </div>
  </section>
</template>
