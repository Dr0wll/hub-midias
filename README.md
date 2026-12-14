# Hub de Mídias

Site pessoal (só o Pedro usa) para acompanhar o backlog de **jogos, audiovisual e leitura**:
fila, em andamento, pausados e concluídos, com notas, capas, coleções/sequências,
estatísticas, conquistas da Steam e troféus da PlayStation, parte social (amigos e reviews)
e sincronização entre PC e celular pelo Firebase.

É um site estático em HTML, CSS e JavaScript puro (sem framework e sem etapa de build),
publicado no GitHub Pages. Abrir o `index.html` num servidor local já roda o projeto;
publicar é commitar e dar push (o `commit_hub.ps1` ajuda nisso no Windows).

## Mapa do projeto

| Arquivo | O que faz |
|---|---|
| `index.html` | Estrutura da página, diálogos (configurações, detalhe da mídia, duelo…) e a ordem de carregamento dos scripts. |
| `css/base.css` | Layout geral, topbar, hero, toolbar, cards, diálogos. |
| `css/conquistas.css` | Aba de conquistas/troféus e o botão de sincronização universal. |
| `css/social.css` | Parte social: amigos, reviews, recomendações. |
| `css/temas.css` | Temas e cores das abas. |
| `css/extras.css` | Menu de páginas extras e página de diagnóstico. |
| `js/core.js` | Estado global, preferências, itens, status, capas, navegação entre categorias. |
| `js/catalogo.js` | Grade de mídias, filtros, busca, estatísticas do topo e o `render()` que despacha cada página. |
| `js/midias.js` | Adicionar/editar mídias, busca de capas e metadados (TMDB, IGDB, AniList, Open Library…). |
| `js/colecoes.js` | Coleções e sequências. |
| `js/concluidas.js` | Página "Concluídas por mês", estatísticas e backup (exportar/importar). |
| `js/conquistas.js` | Steam (pasta local no PC) e PlayStation (Worker), listas, vínculos com o catálogo e a sincronização universal. |
| `js/social.js` | Amigos, perfil, reviews e recomendações. |
| `js/firebase.js` | Login com Google, sincronização com o Firestore e preferências. |
| `js/extras.js` | Menu de páginas extras (Saúde, Concluídas, Conquistas, Diagnóstico) e a página de diagnóstico. |
| `js/ids.js` | IDs estáveis das mídias e migração das chaves antigas por título. |
| `js/syncmerge.js` | Mescla de sincronização por campo: vence a edição mais recente, conflitos ficam registrados. |
| `sw.js` | Service worker: o Hub abre offline e atualiza sozinho. Suba o número do `CACHE` ao publicar. |
| `testes/smoke.mjs` | Testes de fumaça (`node testes/smoke.mjs`); o `commit_hub.ps1` roda antes de publicar. |
| `js/app.js` | Ponto de entrada: chama os `iniciar*()` na ordem certa e faz o primeiro `render()`. |
| `psn-worker.js` | Worker da Cloudflare que busca jogos e troféus na PSN usando o cookie NPSSO. |
| `commit_hub.ps1` | Script de publicação no Windows: `.\commit_hub.ps1 -Message "..." -Files arquivo1,arquivo2` |

Os scripts são carregados em ordem e compartilham funções globais — a ordem no
`index.html` importa. Ao alterar um arquivo, suba a versão no `?v=` dele no
`index.html` para o navegador não usar a cópia em cache.

## Onde ficam os dados

- **Neste aparelho (localStorage):** edições, mídias adicionadas, capas, coleções,
  perfil, preferências e a versão sincronizável das conquistas.
- **Neste aparelho (IndexedDB):** listas completas de conquistas da Steam lidas da
  pasta local no PC (com ícones e desbloqueios).
- **Firebase (Firestore):** um documento por conta com edições, mídias, capas,
  coleções, perfil e conquistas resumidas/completas conforme o espaço — é o que
  faz PC e celular enxergarem os mesmos dados.
- **Chaves de API** (TMDB, IGDB etc.) ficam nas configurações de cada aparelho.
  Backup e sincronização não carregam chaves: elas ficam só no aparelho onde foram coladas.

## Páginas extras

O botão de pontinhos ao lado das configurações abre: **Saúde da biblioteca**
(sem capa, duplicados, pendências), **Concluídas por mês**, **Conquistas**
(se ativadas) e **Diagnóstico** (estado da sincronização, tamanho do documento
do Firebase por seção, contagens, últimas sincronizações Steam/PSN e avisos —
com exportação em JSON sem nenhuma chave).
