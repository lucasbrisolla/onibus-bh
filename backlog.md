# Backlog — Ônibus BH

## Produto e dados

- [ ] Avaliar se há histórico suficiente para estimar o horário de passagem por parada e implementar a estimativa se os dados permitirem.
- [ ] Salvar e exibir o histórico de alertas na tela existente.
- [ ] Definir e implementar o funcionamento das notificações web e móveis em segundo plano.
- [ ] Documentar o contrato das APIs compartilhadas entre a Vercel e o servidor local.
- [ ] Confirmar o fluxo de deploy em produção na Vercel.

## Mobilibus

- [ ] Completar a consulta de linhas e horários do projeto `501`: listar linhas, validar a `2890` com destino `Cidade Industrial` e comparar `timetable` com `timetable?v=2` antes de exibir a grade.
- [ ] Adicionar suporte ao projeto `603` e permitir escolher entre as fontes SIU, Mobilibus `501` e `603` no mapa.
- [ ] Evitar duplicidade visual entre paradas SIU e Mobilibus no centro de BH.

## Busca e navegação

- [ ] Incluir linhas municipais e metropolitanas na busca e mostrar as paradas no mapa ao selecionar uma linha.
- [ ] Priorizar paradas favoritas na busca, com endereço visível e acesso sem abrir a aba **Favoritos**.
- [ ] Renomear **Monitoramento** para **Mapa**, mover o mapa atual para **Mapa 2** e agrupar nele as seções antigas de monitoramento.
- [ ] Substituir a seleção de variante da `8350` por uma seleção múltipla dos tipos de monitoramento disponíveis para a linha.

## Interface

- [ ] Revisar cores e ícones com contraste WCAG AA. Definir o uso de teal, verde e laranja, os estados dos ônibus e as cores de **8350 Direto** e **Não Direto**.
- [ ] Diferenciar visualmente números de linhas e códigos de paradas.
