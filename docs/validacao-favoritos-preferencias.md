# Validar favoritos e preferências

Os cenários em `e2e/favorites-preferences.spec.ts` exercitam a aplicação no Chromium com Leaflet real. A fixture controla respostas da API interna, tiles e Notification API. Ela carrega dados persistidos apenas na primeira navegação, permitindo verificar alterações após recarregar a página.

Com Node.js 24, dependências instaladas e Chromium disponível no Playwright, execute na raiz do projeto:

```sh
npm run test:e2e -- e2e/favorites-preferences.spec.ts --workers=1
```

Os cenários verificam:

- favoritos municipais e metropolitanos com o mesmo identificador numérico, nomes separados e navegação pela rede correta;
- edição, cancelamento, limite de 40 caracteres, nome vazio e confirmação de remoção;
- persistência após recarregar e uso em memória quando o armazenamento está bloqueado;
- tema e mapa monocromático nas duas redes, mantendo cores dos marcadores e atribuição;
- permissões padrão, concedida, negada e não suportada, com solicitação apenas por ação da pessoa;
- cancelamento e confirmação da limpeza de dados, preservando a permissão do navegador.

O relatório fica em `playwright-report/index.html`. Cada cenário salva uma captura em `playwright-artifacts/test-results/` e a anexa ao relatório. Para abrir o relatório, execute:

```sh
npx playwright show-report
```

Para verificar a integração com os demais fluxos, execute:

```sh
npm run lint
npm run build
npm run test:e2e
```

Cada execução substitui os resultados anteriores do Playwright. Copie o relatório e os artefatos antes de executar novamente se precisar preservar uma comparação.
