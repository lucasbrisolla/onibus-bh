# Arquitetura do Ônibus BH

## Objetivo

O **Ônibus BH** é um app web para acompanhar ônibus de Belo Horizonte usando a API do SIU Mobile BH. O fluxo principal é:

1. encontrar uma parada no mapa;
2. selecionar a parada;
3. ver endereço e código público;
4. consultar próximos ônibus;
5. acompanhar rota e posição do ônibus selecionado.

## Stack

- Vue 3
- Vite
- TypeScript
- Leaflet
- Vitest
- Vercel Functions em `api/`
- Node.js `24.x`

## Fluxo de dados

```text
UI Vue
  ↓
src/services/apiClient.ts
  ↓
/api/* ou middleware local do Vite
  ↓
src/server/siuOperations.ts
  ↓
src/server/jsonpTransport.ts
  ↓
SIU Mobile BH
  ↓
src/server/normalizers.ts
  ↓
tipos de domínio e UI
```

## Estrutura principal

```text
api/
  health.ts
  linhas.ts
  paradas/[cod]/previsoes.ts
  paradas/proximas.ts
  itinerarios/[cod]/index.ts
  itinerarios/[cod]/veiculos.ts

src/
  components/
  domain/
  server/
  services/
  App.vue
  style.css
```

## Camadas

### `src/domain/`

Regras puras e tipos compartilhados.

- `alertRules.ts`: lógica de disparo de alerta.
- `busVariant.ts`: classificação de variantes, com regra especial para a linha `8350`.
- `types.ts`: contratos internos.

### `src/server/`

Código server-side compartilhado entre Vercel e ambiente local.

- `siuOperations.ts`: constrói paths, codifica parâmetros e escolhe os normalizadores da SIU.
- `jsonpTransport.ts`: concentra URL-base, `fetch`, timeout, parsing JSONP e tradução de falhas upstream.
- `jsonp.ts`: parsing isolado de respostas JSONP.
- `siuClient.ts`: fachada de compatibilidade para os exports históricos do cliente SIU.
- `normalizers.ts`: adaptação dos dados SIU para tipos internos.
- `mobilibusNormalizers.ts`: conversão pura de payloads Mobilibus em linhas, horários planejados, pontos e partidas, sem transporte, relógio ou cache.
- `mobilibusClient.ts`: transporte, timeout, validação de parâmetros, busca e cache dos quatro recursos Mobilibus.
- `apiOperations.ts`: composição das operações por fonte. A instância padrão mantém um cliente Mobilibus por processo; os adapters local e Vercel compartilham essa composição.
- `localApiRouter.ts`: suporte a `/api/*` no `npm run dev`.
- `errors.ts`: tratamento padronizado de erro.

As operações SIU recebem um adapter `JsonpTransport`, o que permite testá-las com um fake sem mock global de rede. O transporte não conhece os tipos de domínio; as operações constroem os paths e encaminham cada payload ao normalizador correspondente. A consulta de previsões continua usando o `cod` interno, enquanto o normalizador de paradas preserva o `siu` público.

### `api/`

Funções serverless para produção.

O browser deve sempre consumir `/api/*`, nunca a SIU diretamente.

### `src/services/`

Serviços do frontend.

- `apiClient.ts`: cliente HTTP do app.
- `predictionMonitor.ts`: seleção de previsões, alertas, polling e política de consultas. Cada monitor possui seu próprio `QueryClient`, com refresh sempre consultando a fonte (`staleTime: 0`), sem retries e com retenção de cache por cinco minutos. O acesso HTTP padrão pode ser substituído por `fetchPredictions`; o componente raiz não configura queries. Encerrar o monitor desmonta e limpa esse cliente.
- `mobilibusCatalog.ts`: catálogo Ótimo/RMBH, cache por tile, deduplicação, concorrência, estados e seleção de ponto.
- `mapDataService.ts`: seleção de itinerário, rota, veículos e leitura do ônibus selecionado.
- `notificationService.ts`: Notification API.
- `favorites.ts`: aliases, edição, confirmação de remoção e limpeza de favoritos. Usa as listas e ações de `stopSelection.ts` e `mobilibusCatalog.ts`, preservando as identidades de cada rede.
- `preferences.ts`: tema, mapa monocromático, permissão de notificações e restauração dos dados salvos. Recebe as ações de reset de favoritos e alertas; o módulo raiz apenas conecta os serviços à apresentação.
- `settingsStore.ts`: persistência em `localStorage`.

### `src/components/`

Composição da interface.

- `AppShell.vue`: sidebar, topbar e navegação.
- `MapView.vue`: mapa Leaflet, marcadores e trajetória.
- `MonitoringPanel.vue`: monitoramento, previsões e status.
- `MobileBottomSheet.vue`: adapter do painel municipal para a experiência mobile.
- `MobilePanelSheet.vue`: gestos, encaixes, alturas, transições e apresentação compartilhados pelos painéis móveis; o conteúdo entra por slot.
- `PredictionCards.vue`: lista resumida de próximos ônibus.

## Regras de domínio importantes

### Paradas: `cod` e `siu`

A SIU retorna:

- `cod`: identificador interno usado em previsões;
- `siu`: código público mostrado ao usuário.

Regra:

- buscar previsões com `cod`;
- exibir `siu` e descrição na UI.

### Linha `8350`

A linha `8350` tem tratamento específico para classificação de variante, usado nas regras de monitoramento.

## Ambiente local

Durante `npm run dev`, o projeto depende de:

- `src/server/localApiRouter.ts`
- `vite.config.ts`

Esse middleware local não deve ser removido sem reposição equivalente.

## Mapa

O `MapView.vue` recebe:

- parada monitorada;
- paradas próximas;
- estado de exibição das paradas próximas;
- rota atual;
- veículos do itinerário;
- localização do usuário;
- ônibus selecionado.

Comportamentos arquiteturais relevantes:

- clicar em parada troca a parada monitorada;
- clicar em card de previsão seleciona um ônibus específico;
- quando há seleção, o mapa prioriza somente o ônibus selecionado;
- o usuário pode ocultar paradas próximas sem ocultar a parada monitorada;
- o ajuste automático de viewport não deve ocorrer a cada polling.
- a política de mapa-base centraliza provedor, estilos, atribuição e credencial pública;
- com VITE_CARTO_API_KEY, o modo claro usa CartoDB Voyager e o modo escuro usa CartoDB Dark Matter;
- sem a chave CARTO, os dois temas usam OpenStreetMap, com uma transformação visual no modo escuro;
- a atribuição do provedor permanece visível nos dois mapas.
- `useMapSession.ts` conecta os dados reativos e a aparência ao ciclo de vida e à cena, com observações separadas e limpeza na desmontagem;
- `mapLifecycle.ts` permanece interno à sessão e centraliza montagem, camada-base, controle de zoom, resize, troca de tema, listeners e desmontagem;
- `municipalMapScene.ts` e `mobilibusMapScene.ts` mantêm renderização, eventos e políticas de viewport específicos de cada rede;
- `MapView.vue` e `MobilibusMap.vue` conectam props e eventos à sessão e apresentam os controles. Não acessam diretamente a instância Leaflet.
- a rota é renderizada em duas camadas Leaflet: base roxa contínua e traço interno sutil animado.

## Interface mobile

O `MobilePanelSheet.vue` concentra os três estados internos:

- `peek`: alça recolhida;
- `half`: painel intermediário;
- `full`: painel expandido.

Gestos verticais movem o painel um nível por vez. O mesmo shell atende o painel municipal e o painel Ótimo/RMBH; cada um fornece seu próprio conteúdo. O mapa também expõe controles compactos para mostrar/ocultar pontos e alternar o modo escuro no mobile.

## Catálogo Ótimo/RMBH

O `mobilibusCatalog.ts` recebe o adapter de transporte e concentra:

- tiles visíveis e cache de pontos por tile;
- deduplicação de tiles e requisições pendentes;
- versões para descartar respostas de áreas anteriores;
- estados inicial, carregando, conteúdo, vazio e erro;
- retry da área visível e seleção do ponto.

O `MobilibusLinesPanel.vue` recebe estado e emite ações. Partidas e favoritos são coordenados por `src/services/mobilibusCatalog.ts`; o módulo raiz apenas conecta o catálogo à navegação e à apresentação.

## Normalização visual de textos

Alguns textos vindos da SIU chegam em caixa alta. A normalização visual para caixa normal acontece na camada de apresentação, sem alterar os dados brutos usados por seleção, polling ou regras de domínio.

## Deploy

O deploy é orientado a Vercel com build Vite.

Ponto importante:

- imports server-side usados no runtime ESM da Vercel devem permanecer compatíveis com Node.js moderno.

## Referência complementar

Para decisões estáveis de produto e comportamento, consultar:

```text
docs/decisions.md
```

## Validar os contratos Mobilibus

Execute `npm run test:e2e -- e2e/mobilibus-contract.spec.ts --workers=1` para verificar os quatro recursos com payloads brutos na fronteira de transporte. A fixture usa servidores HTTP locais com a composição real de operações e os adapters local e Vercel. O navegador encaminha as consultas internas para esses servidores e usa o cliente HTTP real; não recebe respostas normalizadas previamente na fixture.

Os cenários verificam identidades, registros inválidos, campos opcionais, classificação de partidas, envelopes de erro, deduplicação e expiração dos quatro TTLs. Também percorrem seleção de ponto e apresentação de partidas na interface. As capturas ficam em `playwright-artifacts/test-results/`; cada cenário anexa ao relatório HTML o JSON com respostas normalizadas e requisições upstream.

## Validar o monitor de previsões

Execute `npm run test:e2e -- e2e/prediction-monitor.spec.ts --workers=1`. As fixtures controlam as respostas de `/api/paradas/:cod/previsoes`, a permissão de notificações e o relógio do navegador. Os cenários verificam isolamento entre instâncias, refresh explícito, agrupamento de refreshes durante uma consulta, polling, encerramento, pausa e retomada de alertas, regra da linha 8350 e descarte de sucesso ou falha de uma parada anterior. O código público aparece na interface; as requisições usam o identificador interno.

O relatório em `playwright-report/index.html` inclui anexos JSON com requisições, resultados e notificações. As capturas da parada atual ficam em `playwright-artifacts/test-results/`.

## Quando a fonte falha

- **Previsão antiga:** `predictionMonitor` mantém a última previsão da mesma parada por até 3 minutos, marcada com o horário em `staleSince`. Depois disso ela é descartada. Previsão antiga não dispara alerta.
- **Recuo no cliente:** a cada falha seguida o intervalo de consulta dobra, com jitter, até 60 segundos; o primeiro sucesso volta aos 10 segundos.
- **Circuit breaker:** 5 falhas seguidas do SIU Mobile ou da Mobilibus fazem a API responder `503` sem chamar a fonte por 30 segundos; depois, uma tentativa de teste decide.
- **Limite de requisições:** as Functions da Vercel aceitam 300 pedidos por minuto por IP e respondem `429` com `Retry-After`.
- **Tela quebrada:** `ErrorBoundary` contém o erro na seção atual; o menu continua funcionando.

O breaker e o limite vivem na memória de cada instância serverless: seguram rajadas, mas não são uma cota global. Uma cota global exigiria o firewall da Vercel ou um armazenamento compartilhado.
