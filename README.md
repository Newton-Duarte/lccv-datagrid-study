# Cadastro de Usuários — Spreadsheet Showcase

Aplicação local em React + Vite + TypeScript que demonstra uma planilha editável em `pt-BR` com `sbwb-ds-v2-aggrid`. Os 18 usuários são fictícios e vivem somente na memória do navegador.

## Comandos

```bash
npm install
npm run dev -- --host 127.0.0.1 --port 5187 --strictPort
npm test
npm run lint
npm run build
git diff --check
```

Para a regressão de navegador, mantenha o servidor acima em execução e use a sessão Playwright nomeada:

```bash
playwright-cli -s=users-refinements open http://127.0.0.1:5187/
playwright-cli -s=users-refinements run-code --filename=scripts/verify-users-browser.js
```

O script usa a UI real e IDs de domínio estáveis; ele não depende de uma API de depuração da aplicação.

## Limite público de integração

O app importa `DataGrid`, `useSpreadsheet`, `createImmutableDataAdapter`, editores, parser numérico e tipos apenas da entrada pública de `sbwb-ds-v2-aggrid`. Tipos `ColDef`, `GridApi` e editores reativos vêm dos peers públicos `ag-grid-community`/`ag-grid-react`; a tradução vem de `@ag-grid-community/locale`. O app sempre renderiza `DataGrid` e importa `sbwb-ds-v2-aggrid/styles/theme.css` uma vez em `src/main.tsx`.

## Propriedade dos dados

- `src/app.tsx` permanece um mount fino; `useUsersForm` é o único dono do formulário, baseline salvo, validação, feedback e transições.
- `src/features/users/types.ts`, `constants.ts`, `utils/user-record.ts` e `schema.ts` definem o domínio, IDs estáveis, drafts, clones e validação da planilha completa no Save.
- `src/utils/date.ts` e `src/utils/currency.ts` concentram conversões de calendário local, parsing `pt-BR` e formatação BRL.
- `src/features/users/grid/user-bindings.ts` conecta os IDs `name`, `role`, `birthDate` e `salary` a leitura, parsing e escrita imutável. O adaptador publica operações de Spreadsheet sincronamente pelo ID, nunca pelo índice visual.
- `useUserSpreadsheet` concentra o adaptador, a projeção, as colunas e o foco. `useUsersForm` observa o estado público do editor com `useSyncExternalStore` e usa `useFieldArray` para adicionar linhas. `UserGrid` renderiza o host e `DataGrid`.
- `users-header`, `users-footer` e `users-error-summary` compõem o shell ERP com componentes DS; o footer abriga atalhos, feedback de sessão e `Descartar`/`Salvar alterações`, e o Alert lista erros visíveis com IDs acessíveis.

## Edição e confirmação

Editar uma célula publica o valor aceito diretamente no formulário e mantém histórico local de seleção, copiar/colar, preenchimento, limpar, desfazer e refazer. Um rascunho alterado ainda em edição habilita as ações, mas abrir uma célula sem alterar não habilita nada. `Novo usuário` cria uma linha com ID novo, `Visualizador` e salário nulo; limpa filtros/ordenação para revelá-la e abre o editor de Nome.

`Salvar alterações` aguarda a conclusão do editor. Com edição aplicada ou valor inalterado, captura e valida um clone da planilha e atualiza o baseline em memória com `resetDefaultValues`. A edição de Nome exige texto com pelo menos um caractere diferente de espaço. A edição de Salário mensal exige um número maior ou igual a zero. A borda azul de edição passa a vermelha após uma tentativa rejeitada e volta a azul assim que o rascunho for corrigido. Um rascunho inválido permanece aberto para correção, e `Esc` cancela só a edição da célula. O resumo e as descrições acessíveis usam os valores conferidos pelo resolver, identificados por linha e coluna.

`Descartar` cancela o editor, restaura os valores e as linhas do último baseline e limpa o histórico de Desfazer e Refazer. A grade mantém filtros, ordenação e larguras. As ações de salvar e descartar ficam desabilitadas com a planilha limpa. Ao recarregar a página, os dados de exemplo voltam.

Todos os textos, mensagens de validação, datas (`DD/MM/AAAA`), filtros e valores monetários usam português brasileiro. No celular, o shell se reorganiza e a grade mantém rolagem horizontal própria.

A migração dos contratos públicos está descrita na [especificação de integração](context/features/datagrid-integration-migration-spec.md). O [design da tela](docs/superpowers/specs/2026-11-26-users-refinements-design.md) descreve o layout e as interações da planilha.

Limitação conhecida: `Date` local não consegue representar o dia civil que foi pulado em fusos com mudanças históricas de calendário, como `Pacific/Apia` em `30/12/2011`. A conversão de datas da tela permanece baseada no calendário local e não lança durante a renderização do seletor.

O [relatório da integração com sbwb-ds-v2-aggrid](docs/reviews/2026-12-02-sbwb-ds-v2-aggrid-integration-review.md) reúne os pontos positivos, os contornos da versão avaliada e as melhorias recomendadas para a biblioteca, o design system e este showcase.

### Prompt utilizado para criação desse app showcase

```txt
Read `AGENTS.md` and follow all instructions to inspect our project docs and `sbwb-ds-v2-aggrid`'s bundled LLM documentation in `node_modules`.

First, summarize the exact Spreadsheet module props, column types, and `pt-BR` locale options you found in `sbwb-ds-v2-aggrid/docs`. Then, let's brainstorm the `Cadastro de Usuários` Excel-like screen with realistic Brazilian mock data
```
