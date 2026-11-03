# Sessões dos mapas municipal e Ótimo/RMBH

A sessão compartilhada concentra a ligação entre Vue, ciclo de vida Leaflet e cena. Cada componente fornece um elemento, getters separados de dados e aparência e a definição da cena de sua rede. Os componentes não montam camadas nem registram listeners Leaflet.

## Comparação da coordenação

A referência anterior à extração é o commit `daf5a54`.

| Responsabilidade | Antes | Depois |
| --- | --- | --- |
| Mapa municipal | 804 linhas; três watchers; montagem, listeners, quatro grupos de camadas, renderização incremental e comandos de viewport no componente | 182 linhas; uma chamada de sessão; props, eventos e controles no componente |
| Mapa Ótimo/RMBH | 330 linhas; quatro watchers; montagem, camadas, listeners, tema e desmontagem no componente | 189 linhas; uma chamada à mesma sessão, com cena metropolitana própria |
| Ciclo de vida | Cada componente conecta montagem, listeners, tema, opção monocromática, atualização e destruição | A sessão conecta essas etapas uma vez e destrói recursos também se a inicialização falhar |
| Regras de cada rede | Coordenação misturada com apresentação | Cenas próprias; a sessão não recebe identificadores SIU ou Mobilibus |

A extração municipal passou em tipos, lint e cinco E2E de seleção, respostas fora de ordem e remontagem antes da migração metropolitana. A redução da coordenação permite seguir com o ticket 04. A decisão 17 registra a divisão de responsabilidades antes de seu uso pelo mapa metropolitano.

## Preservação dos comportamentos

O adapter municipal mantém cena, política de viewport, agrupamento de paradas, camadas incrementais e instrumentação do benchmark. A mudança de tema atualiza a rota para aplicar suas cores; atualizações de veículos continuam preservando as camadas inalteradas.

O adapter metropolitano mantém sua vista inicial, seleção de ponto, visibilidade de marcadores e emissão dos tiles visíveis. Cache, concorrência, estados de erro e retry continuam com o catálogo. A sessão não mistura identidades nem converte horários planejados em previsões.

## Reproduzir a validação

Execute na raiz do projeto com Node.js 24 e Chromium instalado no Playwright:

```sh
npm run lint
npm run build
npm run test:e2e:performance
npm run test:e2e
```

O benchmark existente compara renderização integral, incremental e a estratégia de produção. O JSON `medicao-atualizacao-cena.json` fica nos resultados de performance do Playwright. Para comparar revisões, preserve esse JSON antes de repetir o benchmark.

Os cenários de sessões percorrem três ciclos entre as redes em desktop e mobile. Eles verificam uma instância Leaflet por mapa, controles, atribuição, aparência e liberação de ResizeObserver e listeners de resize. Cada execução gera uma captura e anexa ao relatório o JSON com contagens de recursos e requisições. O relatório completo fica em `playwright-report/index.html`.

## Resultado da medição

O benchmark passou antes e depois da extração, mantendo a estratégia incremental. As quatro mudanças medidas mantêm a quantidade de renderers: um para veículo, itinerário ou paradas próximas, e dois para seleção com troca de itinerário. As camadas não alteradas continuam preservadas. Os JSONs anteriores e posteriores e a comparação ficam em `playwright-artifacts/map-session-comparison/`. Os tempos medidos variam entre execuções; essa comparação não estabelece ganho de velocidade causado pela extração.

Dados e aparência são observados separadamente. Trocar tema ou opção monocromática não recria marcadores metropolitanos nem fecha o popup ativo. Os E2E verificam esse comportamento e limitam a uma consulta as ações municipais de zoom e as consultas de partidas; a consulta metropolitana de uma área não repete URLs de tiles na mesma ação.
