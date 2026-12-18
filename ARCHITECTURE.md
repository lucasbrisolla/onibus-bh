# Arquitetura

## Fluxo de dados

```text
UI Vue → src/services → /api/* (Functions da Vercel em api/; middleware do Vite em desenvolvimento)
       → src/server → SIU Mobile (JSONP) ou Mobilibus (JSON)
```

O navegador consome só `/api/*`, nunca as fontes direto. O middleware local (`src/server/localApiRouter.ts`, ligado em `vite.config.ts`) não pode sair sem substituto. Imports server-side precisam funcionar no runtime ESM da Vercel.

## Camadas

- `src/domain/`: regras puras e tipos.
- `src/server/`: código compartilhado entre Vercel e ambiente local. `apiOperations.ts` compõe as operações das duas fontes; os adapters local e Vercel usam a mesma composição. As operações SIU recebem um `JsonpTransport`, substituível por um fake nos testes. `mobilibusNormalizers.ts` é puro: transporte, relógio e cache ficam em `mobilibusClient.ts`.
- `src/services/`: estado e acesso à API no frontend.
- `src/components/` e `src/composables/`: apresentação.

## Onde cada responsabilidade fica

- `predictionMonitor.ts`: polling, seleção de previsões e alertas. Cada monitor tem seu `QueryClient` (`staleTime: 0`, sem retries).
- `mobilibusCatalog.ts`: tiles visíveis, cache por tile, deduplicação, descarte de respostas de áreas anteriores, estados e seleção de ponto. `MobilibusLinesPanel.vue` só recebe estado e emite ações.
- `favorites.ts` e `preferences.ts`: favoritos das duas redes e preferências do dispositivo.
- `useMapSession.ts` e `mapLifecycle.ts`: montagem, camada-base, zoom, resize, tema e desmontagem do Leaflet. `municipalMapScene.ts` e `mobilibusMapScene.ts` fazem a renderização de cada rede. `MapView.vue` e `MobilibusMap.vue` não acessam o Leaflet direto.
- `MobilePanelSheet.vue`: o painel móvel das duas redes, com os estados `peek`, `half` e `full`.

## Regras de domínio

- A SIU devolve `cod` (identificador interno, usado nas previsões) e `siu` (código público, mostrado na tela).
- A linha `8350` tem classificação própria de variante (`busVariant.ts`), usada nos alertas.
- Textos da fonte em caixa alta são normalizados só na apresentação; seleção, polling e regras usam o dado bruto.

## Mapa

- Clicar numa parada troca a monitorada; clicar num card de previsão seleciona o ônibus, e o mapa mostra só ele.
- Ocultar paradas próximas não oculta a monitorada.
- O enquadramento não muda a cada polling.
- A atribuição do provedor fica sempre visível. Provedores e cores estão em `DESIGN.md`.

## Quando a fonte falha

- **Previsão antiga:** `predictionMonitor` mantém a última previsão da mesma parada por até 3 minutos, marcada com o horário em `staleSince`. Depois disso ela é descartada. Previsão antiga não dispara alerta.
- **Recuo no cliente:** a cada falha seguida o intervalo de consulta dobra, com jitter, até 60 segundos; o primeiro sucesso volta aos 10 segundos.
- **Circuit breaker:** 5 falhas seguidas do SIU Mobile ou da Mobilibus fazem a API responder `503` sem chamar a fonte por 30 segundos; depois, uma tentativa de teste decide.
- **Limite de requisições:** as Functions da Vercel aceitam 300 pedidos por minuto por IP e respondem `429` com `Retry-After`.
- **Tela quebrada:** `ErrorBoundary` contém o erro na seção atual; o menu continua funcionando.

O breaker e o limite vivem na memória de cada instância serverless: seguram rajadas, mas não são uma cota global. Uma cota global exigiria o firewall da Vercel ou um armazenamento compartilhado.
