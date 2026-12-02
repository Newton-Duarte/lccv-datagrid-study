# Avaliação da integração com sbwb-ds-v2-aggrid

O showcase demonstra uma integração consistente de planilha editável com React Hook Form, Zod e o design system. O pacote entrega seleção, clipboard, preenchimento e histórico sem exigir que a aplicação implemente esses mecanismos. O maior custo ficou na ligação entre editores, rascunhos, formulário, validação acessível e componentes com popup.

Minha avaliação: o projeto pode ser compartilhado como **referência avançada de integração local**, acompanhado das decisões e dos contornos descritos abaixo. Para virar um modelo que o time copia para cada tela, vale reduzir a dependência do DOM, automatizar a regressão de navegador e distinguir melhor o caminho mínimo das adaptações deste exemplo.

## Escopo e versões

Revisão de 02/12/2026 sobre o código do app no commit `5f87464`. O objeto é a experiência de consumir a biblioteca neste projeto; a análise do pacote considera o artefato instalado e sua documentação distribuída, não outra versão do repositório da biblioteca.

| Item | Versão instalada |
| --- | --- |
| `sbwb-ds-v2-aggrid` | `0.1.0`, instalado pelo tarball versionado neste repositório |
| `ag-grid-community`, `ag-grid-react`, `@ag-grid-community/locale` | `36.3.0` |
| React / React DOM | `19.3.1` |
| React Hook Form / resolvers / Zod | `7.92.0` / `7.0.9` / `4.6.7` |
| `@sbwb-design-system/ui-core` | `1.0.0-alpha.14` |

O tarball avaliado é `sbwb-ds-v2-aggrid-0.1.0.tgz`, SHA-256 `0583b670c8006fa54a900009c5b4a8139917fd08d7dbc7f29c6e8b0a792f0181`. Isso permite identificar o conteúdo mesmo se outro artefato receber o mesmo número de versão.

Os achados distinguem **defeito reproduzido**, **limitação da API**, **decisão da aplicação** e **recomendação**. Não houve avaliação de backend, persistência remota ou desempenho com grandes volumes; o exemplo tem 18 registros e armazenamento em memória.

## O que funcionou bem

### A propriedade dos dados ficou clara

O formulário é o dono dos valores aceitos. Os editores mantêm rascunhos locais; o baseline salvo é uma cópia separada. O grid recebe a projeção dos dados e não se transforma em um segundo formulário.

O adaptador é criado uma vez, publica alterações de forma síncrona e devolve o acknowledgment correspondente. As escritas encontram a linha pelo ID de domínio e só então usam seu índice no formulário. Isso evita gravar na pessoa errada depois de ordenar ou filtrar a grade. São decisões importantes para copiar para outros projetos.

Evidências: [publicação do adaptador](../../src/features/users/hooks/use-user-spreadsheet.ts#L107), [bindings](../../src/features/users/grid/user-bindings.ts), [Save e baseline](../../src/features/users/hooks/use-users-form.ts#L107).

```mermaid
flowchart LR
  E[Editor com rascunho local] -->|commit| S[Spreadsheet e bindings]
  S --> A[Adaptador estável]
  A -->|setValue síncrono| F[React Hook Form]
  F -->|projeção e acknowledgment| G[DataGrid]
  F -->|snapshot e validação| B[Baseline salvo em memória]
  B -->|Descartar e sincronizar| F
```

### O núcleo de planilha trouxe valor real

Seleção por intervalo, copiar/colar, limpar, preencher, edição em lote e desfazer/refazer usam a infraestrutura do pacote. Não criamos um mecanismo paralelo de histórico nem dependemos das funcionalidades Enterprise do AG Grid para esse fluxo.

Os contratos de bindings também mantêm parsing e escrita consistentes entre operações. O parser numérico distingue valor armazenado, representação editável e exibição monetária: o salário aparece como BRL, mas o clipboard numérico preserva precisão sem depender do texto formatado da célula.

Evidências: [configuração de Spreadsheet](../../src/features/users/hooks/use-user-spreadsheet.ts#L302), [parser do salário](../../src/features/users/grid/user-bindings.ts#L23), [formatação](../../src/utils/currency.ts).

### A fronteira pública foi respeitada

O app renderiza `DataGrid`, importa os recursos de Spreadsheet pela entrada pública e usa tipos/hooks dos peers públicos nos pontos previstos. Não importa a implementação privada do pacote. O CSS de tema é importado uma vez e o host recebe altura definida.

Os imports públicos de `ag-grid-community` e `ag-grid-react` são parte da integração documentada. Não há motivo para exigir que a biblioteca reexporte todos esses tipos apenas para esconder seus peers.

### A separação de responsabilidades do app melhorou

O domínio está em `features/users`, utilitários de calendário e moeda ficam fora da feature, e `UserGrid` é um componente pequeno. Os wrappers `AppSelect` e `AppDatePicker` permitem reutilizar a composição do design system sem misturar regras de usuário nos controles.

A validação tem resumo com `Alert`, identificação estável dos erros, descrições acessíveis e foco no primeiro campo inválido. As regressões verificam a correção e a remoção dessas descrições, além do comportamento visual.

### A documentação distribuída ajudou a implementar corretamente

`llms.txt`, as regras para consumidores, o exemplo de RHF e a referência da API explicam requisitos que seriam fáceis de errar: estabilidade do adaptador, publicação síncrona, acknowledgment, `readOnlyEdit`, edição ativa antes de salvar e sincronização após substituição externa dos dados.

Essa documentação foi especialmente útil para evitar APIs inventadas, como um preset de coluna de data que o pacote não oferece.

## Defeitos confirmados no pacote instalado

### P1 — O editor de texto perde a tecla que inicia a edição

**Responsável: biblioteca. Contorno atual: `FirstKeyTextEditor`.**

Reprodução isolada, sem o wrapper do app: configurar uma coluna editável com `SpreadsheetTextEditor`, selecionar a célula com valor `Ana` e pressionar `X`. O editor abre mostrando `Ana`; o esperado para a interação de planilha é iniciar com `X`.

O código distribuído inicializa o texto apenas a partir de `props.value`. O editor numérico do mesmo pacote já considera `cellStartedEdit` e `eventKey`. Nosso wrapper faz esse trabalho no editor de texto e publica a tecla inicial por `onValueChange`.

Recomendo corrigir o editor fornecido e adicionar regressões para tecla imprimível, F2, duplo clique, Escape e composição de texto. Depois da correção, o app pode retirar o contorno relacionado à primeira tecla.

Evidências: [contorno no app](../../src/features/users/components/editors/first-key-text-editor.tsx#L10); pacote instalado, `dist/index.es.js`, implementação de `SpreadsheetTextEditor` a partir da linha 3602 e de `SpreadsheetNumberEditor` a partir da linha 3651. O contrato de `eventKey` e a edição iniciada por digitação estão na [documentação oficial de editores](https://www.ag-grid.com/react-data-grid/cell-editors/) e de [início da edição](https://www.ag-grid.com/react-data-grid/cell-editing-start-stop/).

### P1 — O handle de preenchimento depende de haver conteúdo na célula

**Responsável: biblioteca. Contorno atual: altura mínima do conteúdo renderizado pelo app.**

Reprodução isolada usando o renderer padrão do pacote e uma string vazia: a célula tinha `41px` de altura, mas o elemento `[data-sbwb-cell]` tinha `0px`. O handle, posicionado em relação a esse elemento, aparecia acima da área útil da célula.

Medição: célula entre `y=100` e `y=141`; conteúdo com altura zero em `y=101`; handle entre `y=94` e `y=102`. O problema acontece sem erro de validação e sem renderer customizado. A validação apenas tornou o caso mais visível no showcase.

O app agora usa `display: block; min-height: 1lh` no conteúdo. Isso mantém a altura útil em `39px` sem inserir espaços artificiais nem modificar o valor copiado.

Recomendo que `SpreadsheetCell` mantenha a geometria necessária independentemente dos filhos. Os testes da biblioteca devem cobrir `''`, `null`, conteúdo customizado vazio, alturas diferentes de linha e seleção de células vazias.

Evidências: [conteúdo do app](../../src/features/users/components/user-cell-content.tsx), [contorno de altura](../../src/features/users/users.css#L149); pacote instalado, `dist/index.es.js`, região `spreadsheet-cell.tsx`, e `dist/theme.css`, regras de `.sbwb-spreadsheet-cell` e `.sbwb-cell-handle`.

## Onde a integração exigiu código demais

| Necessidade | O que fizemos | O que poderia melhorar |
| --- | --- | --- |
| Saber se há rascunho alterado antes do commit | Captura de eventos de input, leitura de valores e identificação da célula pelo DOM | Estado público observável do editor ativo no pacote |
| Confirmar a última célula antes de salvar | Espera por `cellEditingStopped`, interpretação de `valueChanged` e coordenação com o formulário | Helper de conclusão da edição com resultado explícito |
| Manter erros acessíveis em células e editores | Busca de elementos, `MutationObserver`, timers e atualização manual de atributos | Contrato genérico de metadados de validação por endereço de célula |
| Usar Select e calendário com popup | Ponte de draft, raízes de popup, Tab/Enter/Escape, cancelamento e restauração de foco | Receita completa de editores e helper opcional de ciclo de vida |
| Uniformizar a aparência dentro das células | Densidade `cell`, dimensões e supressão de efeitos de foco sobrepostos | Receita de estilo e composição de estados documentada |
| Integrar formulário e histórico | Versionamento, acknowledgment, escrita por ID e reset externo | Exemplo mínimo mais progressivo e eventual adaptador opcional para RHF |

### Rascunho ativo precisa ser observável

`usePendingGridDraft` tem cerca de 160 linhas para habilitar Salvar/Descartar enquanto o usuário ainda está digitando. Ele identifica linhas e colunas por seletores do AG Grid e precisa distinguir inputs de edição, filtros e popups.

A biblioteca já oferece `registerEditor` e `EditorDraftBridge`, mas o contrato publicado da ponte contém `getDraft`, `cancel` e `ownsTarget`; a integração não recebe uma assinatura pública de mudanças do draft. Ter a ponte é um ponto positivo. Falta torná-la suficiente para consumidores que precisam reagir ao estado da edição.

Uma evolução possível seria expor endereço, alteração pendente e validade por callback ou store com assinatura. É uma proposta de API, não um recurso disponível hoje. Ela deve funcionar com os editores fornecidos e com editores customizados, sem exigir RHF.

Evidências: [detecção de draft](../../src/features/users/hooks/use-pending-grid-draft.ts#L25), [captura no host](../../src/features/users/components/user-grid.tsx); documentação instalada, `consumer/api-reference.md`, seções `EditorDraftBridge`, `ActiveEditor` e `EditorRegistry`.

### Salvar está correto, mas o protocolo é trabalhoso

O app instala o listener antes de chamar `stopEditing(false)` e aguarda o evento antes de capturar e validar o formulário. Isso segue a orientação do pacote e evita salvar o valor anterior da célula.

Ainda precisamos interpretar um booleano de mudança junto com um estado externo de draft para distinguir uma edição rejeitada de uma edição sem mudança. Um resultado explícito de conclusão — por exemplo, alterada, sem alteração, rejeitada ou cancelada — reduziria essa coordenação. O helper também deveria definir o comportamento de uma desmontagem durante a espera.

Não foi demonstrado um defeito de Save nesta revisão. Os cenários atuais passam; normalização adiada e desmontagem durante a conclusão merecem testes específicos antes de generalizar o padrão.

Evidências: [espera pela edição](../../src/features/users/hooks/use-user-spreadsheet.ts#L176), [Save](../../src/features/users/hooks/use-users-form.ts#L107).

### Validação visual e acessível precisa de uma conexão menos dependente do DOM

As regras Zod e a visibilidade de erros por campo pertencem à aplicação. O custo evitável é transportar seus resultados até as células e os editores: o hook busca o primeiro `.user-grid-host` no documento, percorre células, observa a subárvore e agenda sincronizações em microtasks e timers de `0/50ms`.

Esse código atende a tela atual, mas pressupõe uma única instância. Uma segunda grade pode fazer um hook atualizar o host da outra. A aplicação pode melhorar isso usando referências locais de host; a biblioteca pode oferecer uma integração genérica de atributos/erros identificados por `rowId` e `columnId`, que sobreviva à virtualização e preserve erros locais do editor.

O AG Grid já possui `getValidationErrors` e `getValidationElement` para editores. Uma solução do pacote deve aproveitar esses contratos, não criar uma segunda validação incompatível. Eles não eliminam, por si só, a necessidade de representar os erros do formulário nas células fora de edição.

Evidências: [sincronização acessível](../../src/features/users/hooks/use-user-spreadsheet.ts#L72), [observer e refresh](../../src/features/users/hooks/use-user-spreadsheet.ts#L329), [validação oficial de editores](https://www.ag-grid.com/react-data-grid/cell-editing-validation/).

## O que pertence ao design system

O `AppDatePicker` tem aproximadamente 287 linhas, além das 148 linhas do editor de data. Esse volume não deve ser atribuído integralmente ao datagrid.

Na versão instalada do `ui-core`, `DatePicker` controla um `Date`, mas `DatePickerInputProps` omite `value` e `defaultValue`. O input mantém seu próprio texto. Para suportar draft incompleto, pai que rejeita uma mudança, atualização adiada, limpar/restaurar e foco estável, nosso wrapper precisou de reconciliação, chaves de remontagem e referências para restaurar foco.

Recomendo ao time do **ui-core** avaliar um contrato público de texto/draft controlado e eventos de commit/cancelamento, mantendo separado o valor de calendário aceito. Isso beneficiaria formulários comuns também. É uma limitação de composição do controle nesta versão, não prova de que todos os seus usos sejam defeituosos.

Para o **datagrid**, seria útil fornecer uma receita ou integração opcional com esse controle: cadastro de draft, posse do popup, tratamento de teclado, entrega do valor antes de encerrar a edição e foco de retorno. A biblioteca principal pode continuar independente do `ui-core`; não é necessário tornar o design system uma dependência obrigatória para todo consumidor.

Evidências: [reconciliação do wrapper](../../src/components/app-datepicker.tsx#L100), [editor de data](../../src/features/users/components/editors/date-editor.tsx), [editor de perfil](../../src/features/users/components/editors/role-editor.tsx), [ponte reutilizável](../../src/features/users/hooks/use-editor-draft.ts). No `ui-core` instalado: `dist/index.d.ts`, interfaces `DatePickerInputProps` e `DatePickerProps`, e `dist/index.js`, implementação de `DatePickerInput` a partir da linha 15350.

## Onde nossas próprias decisões criaram dificuldade

1. **Foco aplicado de forma ampla.** A regra de página para todo `input`/`button` alcançava editores internos e somava seu anel aos estilos do AG Grid. Parte da duplicação visual veio do app. A correção limita o anel ao shell e usa variáveis públicas de tema nas células.
2. **Controles de formulário dentro de células.** Select e DatePicker têm altura, padding e efeitos adequados a formulários. Ajustá-los para uma linha de grade é uma responsabilidade de composição compartilhada. O modo `cell` foi uma boa decisão; uma receita oficial evitaria repetir a descoberta em cada tela.
3. **Restrição inicial de imports excessiva.** A proibição de qualquer import dos peers contrariava os exemplos documentados. Corrigimos a regra do projeto para permitir os contratos públicos necessários. Isso não era um problema da biblioteca.
4. **Reset com remontagem completa.** Descarta-se o draft, restaura-se o baseline e sincroniza-se o adaptador; depois, a chave do grid também muda. A remontagem garante uma instância nova, mas reinicializa estado de visualização, como ordenação e larguras redimensionadas. Pode ser uma política aceitável, porém deve ser ensinada como decisão deste app, não requisito universal de RHF ou Spreadsheet.

Evidências: [estilos atuais](../../src/features/users/users.css#L137), [densidade dos controles](../../src/components/controls.css), [fronteira pública do projeto](../../AGENTS.md), [Discard](../../src/features/users/hooks/use-users-form.ts#L146), [grid com chave](../../src/features/users/components/users-page.tsx#L15).

## Documentação e experiência de desenvolvimento da biblioteca

O material distribuído já é uma base forte. As próximas melhorias mais úteis seriam:

- **Um percurso progressivo:** grid mínimo → Spreadsheet → formulário → validação → editores com popup. O leitor deve conseguir identificar o acréscimo exigido por cada recurso.
- **Um guia dedicado a editores customizados:** exemplos executáveis de Select e data, Enter/Tab/Escape, primeira tecla, IME, seleção da opção atual, popup portaled, foco e rejeição de valores. Hoje há referência da ponte e guias de renderer, mas a composição dos editores exige juntar várias fontes.
- **Uma receita de estados visuais:** seleção, edição, erro e foco do controle interno devem coexistir. A correção atual usa variáveis públicas e um indicador de erro independente do shadow de seleção; não deveria ser necessário descobrir isso apenas pela inspeção do DOM.
- **Atualização do locale:** o guia distribuído `consumer/locale.md` e o bundle ainda usam `AG_GRID_LOCALE_BR`, alias depreciado no peer instalado. O app já usa `AG_GRID_LOCALE_PT_BR`. Atualizar import e exemplos elimina uma orientação desatualizada; o alias não está quebrando a tradução atual.
- **Matriz de versões testadas:** os peers do AG Grid aceitam `>=34.0.0`, enquanto o guia cita exemplos em 36.2 e este app usa 36.3. O intervalo declarado não comprova que todas as combinações foram exercitadas. Documentar e testar combinações suportadas ajuda a avaliar upgrades.
- **Tema base reutilizável:** avaliar exportar um criador/tema base, preservando tokens ao personalizar parâmetros. Hoje o tema interno não é exportado; CSS variables já resolvem muitos ajustes, portanto isso é conveniência, não bloqueio.

## Desempenho e tamanho do bundle

O build desta revisão gerou um chunk JavaScript de **2.206,27 kB minificado / 629,52 kB gzip** e CSS de **110,54 kB / 17,53 kB gzip**. O Vite emite o aviso de chunk grande. Esses números são do app completo, incluindo AG Grid, design system e demais dependências; não são o peso isolado de `sbwb-ds-v2-aggrid`.

O wrapper registra `AllCommunityModule` e acrescenta os módulos fornecidos pelo consumidor. Uma opção documentada de composição de módulos poderia permitir instalações menores. Antes de priorizar isso, vale medir a contribuição de cada dependência e o efeito real de remover módulos; não foi feito um experimento de bundle alternativo nesta revisão.

Para volume de dados, há pontos para medir no app: clones completos de linhas, `findIndex` por consulta de erro, validação da planilha inteira após publicações, serialização do estado de erro e `refreshCells({ force: true })`. Com 18 registros, não demonstraram um problema de desempenho. O próximo passo é um cenário de carga com metas de tempo de edição, paste e validação, antes de escolher otimizações.

Evidências: [publicação](../../src/features/users/hooks/use-user-spreadsheet.ts#L107), [consulta de erro](../../src/features/users/hooks/use-user-spreadsheet.ts#L63), [refresh](../../src/features/users/hooks/use-user-spreadsheet.ts#L329); pacote instalado, `dist/index.es.js`, implementação inicial de `DataGrid`.

## Preparação do showcase para o time

| Prioridade | Melhoria no showcase | Benefício |
| --- | --- | --- |
| P1 | Documentar quais arquivos são integração mínima, regra de negócio e contorno temporário | Evita copiar workaround como obrigação permanente da biblioteca |
| P1 | Corrigir a indicação de especificação ativa ou atualizá-la | O documento de 26/11 ainda descreve título de 24px, Badge `md`, dot e nota de sessão; o código atual usa título de 20px, Badge `sm` e removeu os dois últimos itens |
| P1 | Escopar buscas e observadores ao host da instância | Torna o exemplo uma base mais segura para páginas com mais de uma grade |
| P2 | Adicionar comando reproduzível de browser e execução em CI | `npm test` hoje executa apenas os arquivos Node; não executa a regressão de UI |
| P2 | Dividir os cenários do browser em casos identificáveis, mantendo os fluxos completos relevantes | Facilita localizar falhas e executar apenas o comportamento alterado |
| P2 | Exercitar IME, duas grades, virtualização com erros e desmontagem durante edição/popup | Cobre riscos dos helpers que a tela de 18 registros não evidencia |
| P2 | Explicar a política de Discard e de limpar filtros ao adicionar | Evita que decisões de produto sejam confundidas com exigências técnicas |

O tarball e o lockfile estão versionados, o que ajuda a reproduzir esta avaliação. Para distribuição contínua ao time, uma versão publicada da biblioteca facilitaria atualizações e rastreabilidade. O README já documenta a porta 5187 e os comandos de sessão do browser. Falta tornar a instalação e a versão do `playwright-cli` reproduzíveis e automatizar esse fluxo em CI.

Evidências: [comandos atuais](../../package.json), [guia de execução](../../README.md), [especificação indicada como ativa](../superpowers/specs/2026-11-26-users-refinements-design.md#typography-and-theme), [regressão de navegador](../../scripts/verify-users-browser.js).

## Backlog recomendado para os mantenedores

As prioridades abaixo representam impacto nesta integração. O esforço é relativo e precisa ser estimado pelos mantenedores.

| Prioridade | Entrega | Dono principal | Esforço relativo | Critério de aceite |
| --- | --- | --- | --- | --- |
| P1 | Corrigir a primeira tecla do editor de texto | Datagrid | Pequeno | Editor padrão inicia com a tecla digitada; F2, Escape e composição continuam corretos |
| P1 | Corrigir geometria de células vazias e handle | Datagrid | Pequeno a médio | Handle permanece no canto correto sem conteúdo auxiliar fornecido pelo app |
| P1 | Expor mudanças do draft e resultado de conclusão | Datagrid | Médio; desenho de API | Save/Discard reagem sem ler inputs ou classes do AG Grid |
| P1 | Oferecer controle público do texto/draft do DatePicker | ui-core | Médio; desenho de API | Pai pode aceitar, rejeitar, limpar e adiar atualizações sem remontagem/foco corretivo no consumidor |
| P2 | Integrar metadados de validação a células e editores | Datagrid, com app como fonte dos erros | Médio | Erros e descrições sobrevivem à virtualização sem varredura global do DOM pelo app |
| P2 | Publicar exemplos completos de editores com popup e estilos de célula | Datagrid + ui-core | Médio | Exemplos cobrem teclado, foco, raw draft e validação; funcionam sem helpers privados |
| P2 | Atualizar locale e documentar versões testadas | Datagrid | Pequeno a médio | Exemplos usam símbolos atuais e as combinações suportadas têm verificação explícita |
| P2 | Simplificar o exemplo de RHF; avaliar helper opcional | Datagrid | Médio | Novo consumidor consegue implementar Save/Discard sem recriar todo o protocolo; core segue independente do formulário |
| P3 | Avaliar módulos e tema base configuráveis | Datagrid | Depende de medição | Há ganho de bundle comprovado ou personalização mais simples sem perder defaults |

Não colocaria no núcleo da biblioteca o schema de usuário, a política de salário, a proibição de nascimento futuro, o baseline específico da tela, chamadas de API, o resumo de erros de negócio nem o layout do footer. Esses itens pertencem ao produto. A biblioteca deve reduzir o código de integração sem assumir essas decisões.

## Verificações e limites da avaliação

- `npm run lint`: passou.
- `npm test`: passou, com os dois arquivos de testes Node. Isso não representa a suíte de UI.
- `npm run build`: passou; permaneceu o aviso de tamanho do chunk descrito acima.
- Reprodução isolada com os componentes originais da biblioteca: confirmou perda da primeira tecla e altura zero do renderer vazio. A fixture temporária foi removida após a medição.
- Regressão completa de navegador do showcase: passou com `{ "ok": true }`, incluindo controles compartilhados, desktop, viewport estreito, teclado, Save/Discard, clipboard e validação. A primeira tentativa não carregou a fixture por indisponibilidade do servidor local; a execução completa passou após reiniciar o Vite.

As verificações de navegador cobrem o fluxo local atual. Não substituem testes de leitor de tela, uma matriz entre navegadores, carga com grandes planilhas ou persistência remota.

## Orientação para quem for usar este exemplo

Comece por `user-bindings`, `user-columns` e pelo fluxo de publicação em `useUserSpreadsheet`. Depois leia Save/Discard em `useUsersForm`. Só então avance para draft ativo, sincronização acessível e editores com popup.

Mantenha IDs estáveis, um único dono dos dados, publicação síncrona e parsing separado da apresentação. Adapte schema, formatação e política de confirmação ao seu produto. Trate `FirstKeyTextEditor` e a altura mínima de conteúdo como contornos da versão avaliada, a reavaliar quando a biblioteca for atualizada.

A melhoria de maior retorno para o pacote é tornar os caminhos comuns de edição e validação suficientemente completos para que o próximo showcase precise de menos código de coordenação do que este, preservando a flexibilidade que já funcionou bem.
