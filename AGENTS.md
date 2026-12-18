# Instruções para agentes

## Comunicação

- Responder em PT-BR.
- Preservar acentuação gráfica em arquivos Markdown.
- Todo output direcionado ao usuário deve começar com `.`.
- Ser direto e sempre citar evidência concreta ao reportar progresso.

## Repositório

- Branch principal: `main`
- Antes de editar, confira `git status --short --branch` na raiz do checkout e preserve alterações preexistentes.

## Leitura inicial

- Leia `README.md` para contexto geral.
- Consulte `ARCHITECTURE.md` em mudanças de estrutura e `DESIGN.md` em mudanças de interface.

## Escopo deste arquivo

`AGENTS.md` deve conter apenas instruções operacionais para agentes.

Não duplicar aqui:

- arquitetura detalhada;
- decisões visuais;
- changelog da sessão;
- backlog extenso.

## Stack

- Vue 3
- Vite
- TypeScript
- Leaflet
- Vitest
- Vercel Functions em `api/`
- Node.js `24.x`

## Agent skills

### Issue tracker

Specs e tickets são arquivos Markdown locais em `.scratch/`. Consulte `docs/agents/issue-tracker.md`.

### Rótulos de triagem

Os skills usam o vocabulário padrão de triagem. Consulte `docs/agents/triage-labels.md`.

### Documentação de domínio

O projeto usa um único contexto de domínio. Consulte `docs/agents/domain.md`.

## Comandos úteis

```sh
npm install
npm run dev
npm run test:e2e
npm run test:e2e:performance
npm run check
```

`npm run check` roda lint, testes unitários e build; o hook de `pre-push` em `.githooks/` o executa antes de cada push.

Atualize dependências com `npm run deps:update`; use `npm run deps:update -- --dry-run` para pré-visualizar atualizações dentro das faixas declaradas.

Durante ajustes do benchmark de renderização do mapa, rode `npm run test:e2e:performance`.
Após concluir as mudanças, rode a suíte completa `npm run test:e2e`.

Validação final de trabalho relevante:

```sh
npm run check
npm run test:e2e
```

## Regras críticas

- Antes de alterar chamadas à SIU, rotas `/api/*`, middleware local ou identificação de paradas, consulte as regras correspondentes em `ARCHITECTURE.md`.
- Não desfazer a codificação de coordenadas em `fetchNearbyStops()` sem validar `npm run dev`.

## Referências rápidas

- Arquitetura: `ARCHITECTURE.md`
- Design e UX: `DESIGN.md`
