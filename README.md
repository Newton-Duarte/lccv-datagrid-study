# Cadastro de usuários com DataGrid

Este exemplo em React, Vite e TypeScript mostra como integrar `sbwb-ds-v2-aggrid` ao React Hook Form com validação Zod e componentes do Design System. A planilha usa português brasileiro e começa com 18 usuários fictícios. As alterações ficam na memória do navegador durante a sessão.

## Instalar e rodar o exemplo

O exemplo foi verificado com Node.js `22.23.3`. O `npm ci` instala as versões do [lockfile](package-lock.json), incluindo o DataGrid a partir do [tarball deste repositório](sbwb-ds-v2-aggrid-0.1.0.tgz). A [revisão atual](docs/reviews/2026-12-09-sbwb-ds-v2-aggrid-integration-review.md#artifact-and-scope) registra o SHA-256 do artefato, pois as duas versões avaliadas usam o identificador `0.1.0`.

No primeiro terminal, instale as dependências e inicie o servidor de desenvolvimento.

```bash
npm ci
npm run dev -- --host 127.0.0.1 --port 5187 --strictPort
```

Acesse [o exemplo local](http://127.0.0.1:5187/).

## Verificar o projeto

Em outro terminal, rode os testes Node, o lint, o build e a verificação de whitespace.

```bash
npm test
npm run lint
npm run build
git diff --check
```

### Regressão no Chromium

O `npm test` executa apenas os testes Node. Para a regressão de navegador, instale a versão do Playwright CLI usada na revisão e prepare o Chromium.

```bash
npm install --global @playwright/cli@0.1.22
playwright-cli install-browser chromium
```

Com o Vite rodando na porta `5187`, abra a sessão e rode o roteiro em outro terminal.

```bash
playwright-cli -s=users-refinements open http://127.0.0.1:5187/
playwright-cli -s=users-refinements run-code --filename=scripts/verify-users-browser.js
```

O [roteiro](scripts/verify-users-browser.js) usa a interface real e IDs de domínio estáveis. A regressão passa quando o resultado contém `"ok": true`.

## Ler a integração

1. Comece pelo [`UserGrid`](src/features/users/components/user-grid.tsx), pelas [colunas](src/features/users/grid/user-columns.tsx) e pelos [bindings](src/features/users/grid/user-bindings.ts). Veja como o host recebe as props do hook e como cada coluna separa o valor armazenado, a interpretação da entrada e a exibição.
2. Leia [`useUserSpreadsheet`](src/features/users/hooks/use-user-spreadsheet.ts). O adaptador publica alterações no formulário de forma síncrona pelo ID de domínio e repassa a confirmação da operação à planilha. `useWatch` fornece os dados para exibição.
3. Siga para [`useUsersForm`](src/features/users/hooks/use-users-form.ts). O formulário é dono dos valores aceitos, dos erros, das linhas adicionadas e da última versão salva. O estado público do editor acompanha o rascunho, e o [schema Zod](src/features/users/schema.ts) valida a planilha.
4. Consulte os editores de [Perfil](src/features/users/components/editors/role-editor.tsx) e [Data de nascimento](src/features/users/components/editors/date-editor.tsx) quando precisar de controles com popup.

Os botões da [página](src/features/users/components/users-page.tsx) usam funções de limpeza retornadas pelas refs, um recurso do React 19. Para React 18, consulte o exemplo de registro de ações por efeito em `node_modules/sbwb-ds-v2-aggrid/docs/consumer/editor-lifecycle.md` após instalar as dependências.

### Imports e estilos

O app usa a entrada pública de `sbwb-ds-v2-aggrid` para `DataGrid`, `useSpreadsheet`, o adaptador, os editores padrão e o parser numérico. Os tipos e hooks dos peers vêm de `ag-grid-community` e `ag-grid-react`, e a tradução `AG_GRID_LOCALE_PT_BR` vem de `@ag-grid-community/locale`. O host da grade tem altura definida, e [`src/main.tsx`](src/main.tsx) importa `sbwb-ds-v2-aggrid/styles/theme.css` uma vez.

## Editar, salvar e descartar

Ao confirmar uma edição, a planilha publica o valor aceito no formulário. O pacote gerencia seleção, cópia, colagem e preenchimento. Desfazer e Refazer operam sobre alterações aceitas nos dados. Um rascunho pendente ou uma mudança já aceita no formulário habilita **Salvar alterações** e **Descartar**.

- **Novo usuário** conclui a edição ativa antes de adicionar uma linha. Se a edição for rejeitada ou cancelada, a inclusão é interrompida. Ao adicionar, o formulário cria um ID, define o perfil `Visualizador` e deixa o salário vazio. A grade limpa filtros e ordenação para revelar a nova linha e abre o editor de Nome.
- **Salvar alterações** aguarda `finishEditing()`. Com resultado `applied` ou `unchanged`, valida uma cópia da planilha inteira. Só uma validação bem-sucedida atualiza a versão salva em memória e os valores padrão do formulário.
- **Descartar** cancela a edição ativa, restaura os valores e as linhas da última versão salva e limpa a seleção e o histórico. A grade fica montada e preserva filtros, ordenação e larguras. Recarregar a página restaura os dados de exemplo.

### Validação e formatos

A edição direta exige um nome com pelo menos um caractere que não seja espaço e um salário maior ou igual a zero. Operações em lote podem deixar nomes e salários em branco ou publicar salários negativos que passaram pelo parser. A validação da planilha bloqueia o salvamento enquanto esses valores existirem.

Uma tentativa rejeitada mantém o rascunho aberto e sinaliza o erro com borda vermelha. Ao corrigir o rascunho, a borda volta ao azul. `Esc` cancela só a edição da célula. O resumo e as descrições acessíveis usam os valores conferidos pelo resolver, identificados por linha e coluna.

As datas armazenadas em `AAAA-MM-DD` aparecem como `DD/MM/AAAA`, e os salários aparecem em reais. No celular, a grade tem rolagem horizontal própria. O seletor usa o calendário local do navegador, cujo `Date` não representa dias civis pulados pelo fuso, como `30/12/2011` em `Pacific/Apia`.

## Revisões e histórico do projeto

- [Revisão de integração de 9 de dezembro de 2026 (em inglês)](docs/reviews/2026-12-09-sbwb-ds-v2-aggrid-integration-review.md) documenta os resultados da migração, as verificações e as recomendações para a publicação interna.
- [Especificação da migração](context/features/datagrid-integration-migration-spec.md) e [plano de implementação](docs/superpowers/plans/2026-12-07-datagrid-integration-migration.md) registram os contratos públicos e as decisões da atualização.
- A [primeira revisão](docs/reviews/2026-12-02-sbwb-ds-v2-aggrid-integration-review.md) e o [design de novembro](docs/superpowers/specs/2026-11-26-users-refinements-design.md) são referências históricas da versão anterior.

### Prompt usado para criar o exemplo

```txt
Read `AGENTS.md` and follow all instructions to inspect our project docs and `sbwb-ds-v2-aggrid`'s bundled LLM documentation in `node_modules`.

First, summarize the exact Spreadsheet module props, column types, and `pt-BR` locale options you found in `sbwb-ds-v2-aggrid/docs`. Then, let's brainstorm the `Cadastro de Usuários` Excel-like screen with realistic Brazilian mock data
```
