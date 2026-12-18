# Ônibus BH

## Antes de mudar

- Estrutura, chamadas à SIU, rotas `/api/*`, middleware local ou identificação de paradas: leia as regras em `ARCHITECTURE.md`.
- Interface: leia `DESIGN.md`.
- `fetchNearbyStops()` codifica o ponto das coordenadas como `%2E`; só mude isso validando com `npm run dev`.

## Antes de concluir

Use o Node do `.nvmrc` e rode:

```sh
npm run check       # lint, testes unitários e build; também roda no pre-push
npm run test:e2e
```

Se mexer na renderização do mapa, rode também `npm run test:e2e:performance`.

## Agent skills

- Specs e tickets são Markdown em `.scratch/`: `docs/agents/issue-tracker.md`.
- Rótulos de triagem: `docs/agents/triage-labels.md`.
- Documentação de domínio (contexto único): `docs/agents/domain.md`.
