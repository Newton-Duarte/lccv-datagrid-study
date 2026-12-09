async (page) => {
  const failures = []
  const seedIds = new Set(Array.from({ length: 18 }, (_, index) => `user-${String(index + 1).padStart(3, '0')}`))
  let knownRowIds = new Set(seedIds)
  const externalRequests = []
  const consoleErrors = []

  page.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith('http://127.0.0.1:5187/') && !url.startsWith('http://127.0.0.1:5187')) {
      externalRequests.push(`${request.method()} ${url}`)
    }
  })
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  const assert = (condition, message) => {
    if (!condition) throw new Error(message)
  }
  const assertNear = (actual, expected, message, tolerance = 1) => {
    assert(Math.abs(actual - expected) <= tolerance, `${message}: esperado ${expected} ±${tolerance}, obtido ${actual}`)
  }

  const waitFor = async (condition, message, timeout = 2500) => {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (await condition()) return
      await page.waitForTimeout(40)
    }
    throw new Error(message)
  }

  const button = (name) => page.getByRole('button', { name, exact: true })
  const row = (id) => page.locator(`.ag-row[row-id="${id}"]:visible`).first()
  const cell = (id, column) => row(id).locator(`[col-id="${column}"]`)
  const normalized = (value) => value.replace(/\s+/g, ' ').trim()
  const descriptions = async (locator) => {
    const texts = await locator.evaluate((element) =>
      (element.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? null))
    assert(texts.every((text) => text !== null), 'Uma descrição acessível aponta para um ID ausente')
    return texts
  }
  const describes = async (locator, message) =>
    (await descriptions(locator)).some((text) => text.includes(message))

  const cellText = async (id, column) => normalized((await cell(id, column).textContent()) ?? '')
  const save = () => page.locator('.users-footer-actions button').filter({ hasText: 'Salvar alterações' })
  const discard = () => button('Descartar')
  const clickSave = async (label) => {
    await waitFor(async () => !(await save().isDisabled()), `${label}: Salvar não foi habilitado após o rascunho`)
    await save().click()
  }
  const clickDiscard = async (label) => {
    await waitFor(async () => !(await discard().isDisabled()), `${label}: Descartar não foi habilitado após o rascunho`)
    await discard().click()
    await waitFor(async () => (await save().isDisabled()) && (await discard().isDisabled()), `${label}: a grade não terminou de restaurar o estado limpo`)
  }

  const fresh = async () => {
    await page.goto('http://127.0.0.1:5187/')
    knownRowIds = new Set(seedIds)
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'A tela inicial não carregou')
  }

  const exerciseGridIsolation = async () => {
    await page.goto('http://127.0.0.1:5187/tests/browser/grid-migration.html')
    const emptyGrid = page.getByRole('region', { name: 'Células vazias' })
    await emptyGrid.getByRole('button', { name: 'Redimensionar linha' }).click()
    const emptyRow = emptyGrid.locator('[row-id="empty"]')
    for (const column of ['text', 'nullable', 'fragment', 'custom']) {
      const empty = emptyRow.locator(`[col-id="${column}"]`)
      await empty.click()
      const geometry = await empty.evaluate((element) => {
        const content = element.querySelector('[data-sbwb-cell="true"]')
        const handle = element.querySelector('[data-sbwb-handle="fill"]')
        return {
          cell: element.getBoundingClientRect().toJSON(),
          handle: handle?.getBoundingClientRect().toJSON(),
          childText: Array.from(content?.children ?? [])
            .filter((child) => !child.matches('[data-sbwb-handle], .sbwb-selection-summary'))
            .map((child) => child.textContent).join(''),
        }
      })
      assert(geometry.cell.height >= 68 && geometry.handle, `${column}: sem handle na linha redimensionada`)
      assertNear(geometry.handle.bottom, geometry.cell.bottom, `${column}: handle fora da linha`)
      assertNear(geometry.handle.right, geometry.cell.right, `${column}: handle fora da coluna`)
      assert(geometry.childText.trim() === '', `${column}: conteúdo artificial na célula vazia`)
      await page.evaluate(() => navigator.clipboard.writeText('sentinela'))
      await page.keyboard.press('Control+C')
      await waitFor(() => page.evaluate(async () => await navigator.clipboard.readText() === ''), `${column}: texto artificial ao copiar`)
    }
    await emptyRow.locator('[col-id="text"]').click()
    const start = await emptyGrid.locator('[data-sbwb-handle="fill"]').boundingBox()
    const end = await emptyGrid.locator('[row-id="target"] [col-id="text"]').boundingBox()
    assert(start && end, 'A grade de células vazias não ofereceu origem e destino para preencher')
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 6 })
    await page.mouse.up()
    const dataOutput = emptyGrid.locator('output')
    await waitFor(async () => JSON.parse(await dataOutput.textContent())[1].text === '', 'Preencher com célula vazia gravou um valor artificial')

    const first = page.getByRole('region', { name: 'Primeira planilha' })
    const second = page.getByRole('region', { name: 'Segunda planilha' })
    const firstName = first.locator('[row-id="user-001"] [col-id="name"]')
    const secondName = second.locator('[row-id="user-001"] [col-id="name"]')
    await firstName.click()
    await page.keyboard.press('Delete')
    await waitFor(() => describes(firstName, 'Nome é obrigatório.'), 'A primeira planilha não exibiu sua validação')
    assert((await secondName.getAttribute('aria-invalid')) !== 'true', 'Uma planilha recebeu a validação da outra')
    assert(!(await describes(secondName, 'Nome é obrigatório.')), 'Uma planilha recebeu a descrição da outra')
    const viewport = first.locator('.ag-grid-viewport')
    await page.setViewportSize({ width: 1440, height: 620 })
    await viewport.evaluate((element) => { element.scrollTop = element.scrollHeight })
    await first.locator('[row-id="user-018"] [col-id="name"]').click()
    await viewport.evaluate((element) => { element.scrollTop -= 42 })
    await waitFor(() => firstName.count().then((count) => count === 0), 'A linha inválida não saiu da janela virtual')
    await viewport.evaluate((element) => { element.scrollTop = 0 })
    await waitFor(() => firstName.isVisible(), 'A linha inválida não voltou à janela virtual')
    assert(await describes(firstName, 'Nome é obrigatório.'), 'A validação se perdeu após a virtualização')
  }

  const exerciseSharedControls = async () => {
    await page.goto('http://127.0.0.1:5187/tests/browser/app-controls.html')
    const dateFixture = page.getByRole('region', { name: 'Fixture do seletor de data', exact: true })
    const dateInput = dateFixture.getByRole('textbox', { name: 'Data controlada' })
    const dateOutput = page.getByTestId('controlled-date-output')
    await waitFor(async () => (await dateOutput.textContent()) === '1988-03-14', 'Fixture não iniciou com a data ISO esperada')
    assert(await dateInput.inputValue() === '14/03/1988', 'Fixture não exibiu a data inicial em pt-BR')
    await dateFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    const initialSelectedDateButton = page.getByRole('button', { name: /^segunda-feira, 14 de março de 1988/ })
    assert((await initialSelectedDateButton.getAttribute('aria-label'))?.includes('selecionado') === true, 'O dia selecionado não expôs o modificador acessível em português')
    await dateFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    await waitFor(async () => (await page.locator('[role="dialog"]').count()) === 0, 'O popup inicial não terminou de fechar')

    const fixedFixture = page.getByRole('region', { name: 'Fixture do seletor de data com pai fixo', exact: true })
    const fixedInput = fixedFixture.getByRole('textbox', { name: 'Data com pai fixo' })
    const fixedTrigger = fixedFixture.getByRole('button', { name: 'Abrir calendário', exact: true })
    const fixedOutside = fixedFixture.getByRole('button', { name: 'Foco externo fixo', exact: true })
    await fixedInput.click()
    await fixedInput.press('Control+A')
    await fixedInput.press('Backspace')
    await waitFor(async () => (await fixedInput.inputValue()) === '', 'O pai fixo não exibiu a limpeza digitada')
    await fixedInput.press('Tab')
    await waitFor(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Abrir calendário'), 'O primeiro Tab do pai fixo não chegou ao gatilho')
    await page.keyboard.press('Tab')
    await waitFor(() => page.evaluate(() => document.activeElement?.textContent?.trim() === 'Foco externo fixo'), 'O segundo Tab do pai fixo não chegou ao botão externo')
    await waitFor(async () => (await fixedInput.inputValue()) === '14/03/1988', 'O pai fixo não reconciliou a limpeza após sair do grupo')
    assert(await fixedOutside.evaluate((element) => document.activeElement === element), 'O pai fixo roubou o foco do botão externo após reconciliar')
    await fixedTrigger.click()
    const fixedTabSelectedDay = page.locator('[role="dialog"] [role="gridcell"][aria-selected="true"] button')
    assert((await fixedTabSelectedDay.getAttribute('aria-label'))?.startsWith('segunda-feira, 14 de março de 1988') === true, 'A reconciliação por Tab não preservou o dia aceito selecionado')
    await fixedTrigger.click()
    await waitFor(async () => (await page.locator('[role="dialog"]').count()) === 0, 'O popup do pai fixo não fechou após os dois Tabs')
    await fixedInput.click()
    await fixedInput.press('Control+A')
    await fixedInput.press('Backspace')
    await waitFor(async () => (await fixedInput.inputValue()) === '', 'O pai fixo não preparou a limpeza antes de abrir por teclado')
    await fixedInput.press('Tab')
    await waitFor(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Abrir calendário'), 'O gatilho do pai fixo não recebeu foco antes de Enter')
    await fixedTrigger.press('Enter')
    await waitFor(async () => (await page.locator('[role="dialog"]').count()) === 1, 'Enter fechou o popup do pai fixo durante a limpeza recusada')
    await waitFor(() => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null), 'Enter não manteve o foco dentro do popup do pai fixo')
    await page.keyboard.press('Escape')
    await waitFor(async () => (await page.locator('[role="dialog"]').count()) === 0, 'Escape não fechou o popup do pai fixo')
    await fixedOutside.click()
    await waitFor(async () => (await fixedInput.inputValue()) === '14/03/1988', 'Fechar o popup do pai fixo não restaurou o texto aceito')
    await fixedFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    await page.getByRole('button', { name: /^terça-feira, 15 de março de 1988/ }).click()
    await waitFor(async () => (await page.locator('[role="dialog"]').count()) === 0, 'O popup do pai fixo não fechou após a seleção')
    await fixedFixture.getByRole('button', { name: 'Foco externo fixo', exact: true }).click()
    assert(await fixedInput.inputValue() === '14/03/1988', 'O pai fixo não restaurou o texto aceito após uma proposta recusada')
    await fixedFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    const fixedSelectedDay = page.locator('[role="dialog"] [role="gridcell"][aria-selected="true"] button')
    assert(await fixedSelectedDay.count() === 1, 'O pai fixo deveria manter exatamente um dia selecionado')
    assert((await fixedSelectedDay.getAttribute('aria-label'))?.startsWith('segunda-feira, 14 de março de 1988') === true, 'O pai fixo manteve o dia recusado selecionado')
    await fixedFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    await waitFor(async () => (await page.locator('[role="dialog"]').count()) === 0, 'O popup do pai fixo não terminou de fechar')

    const deferredFixture = page.getByRole('region', { name: 'Fixture do seletor de data com atualização adiada', exact: true })
    const deferredInput = deferredFixture.getByRole('textbox', { name: 'Data controlada adiada' })
    const deferredOutput = page.getByTestId('deferred-date-output')
    const deferredPending = page.getByTestId('deferred-date-pending')
    const deferredBlurs = page.getByTestId('deferred-date-blur-count')
    await deferredInput.click()
    await deferredInput.press('Control+A')
    await deferredInput.press('Backspace')
    await waitFor(async () => (await deferredInput.inputValue()) === '', 'Limpeza adiada não limpou o input visível')
    assert(await deferredOutput.textContent() === '1988-03-14', 'O controle adiado aplicou a limpeza antes do botão Aplicar')
    assert(await deferredPending.textContent() === '', 'O controle adiado não reteve a limpeza pendente')
    await deferredInput.press('Tab')
    await waitFor(async () => (await deferredBlurs.textContent()) === '1', 'Blur público não foi encaminhado após foco sair do controle adiado')
    const deferredTabFocus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      label: document.activeElement?.getAttribute('aria-label'),
    }))
    assert(deferredTabFocus.tag === 'BUTTON' && deferredTabFocus.label === 'Abrir calendário', 'Tab não moveu o foco para o gatilho do calendário adiado')
    const deferredReject = deferredFixture.getByRole('button', { name: 'Rejeitar valor adiado', exact: true })
    await deferredReject.click()
    await waitFor(async () => (await deferredPending.textContent()) === '1988-03-14', 'O controle adiado não restaurou o valor rejeitado')
    assert(await deferredOutput.textContent() === '1988-03-14', 'Rejeitar alterou o valor controlado')
    assert(await deferredInput.inputValue() === '14/03/1988', 'Rejeitar não restaurou o texto visível aceito')
    const deferredRejectFocus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      text: document.activeElement?.textContent?.trim(),
    }))
    assert(deferredRejectFocus.tag === 'BUTTON' && deferredRejectFocus.text === 'Rejeitar valor adiado', 'Rejeitar perdeu o foco para o input')
    await deferredInput.click()
    await deferredInput.press('Control+A')
    await page.keyboard.type('15021990')
    await deferredInput.press('Control+A')
    await deferredInput.press('Backspace')
    await waitFor(async () => (await deferredPending.textContent()) === '', 'O controle adiado não preparou a segunda limpeza pendente')
    await deferredInput.press('Tab')
    await waitFor(async () => (await deferredBlurs.textContent()) === '2', 'O segundo blur público não foi encaminhado após a rejeição')
    const deferredApply = deferredFixture.getByRole('button', { name: 'Aplicar valor adiado', exact: true })
    await deferredApply.click()
    await waitFor(async () => (await deferredOutput.textContent()) === '', 'Aplicar não publicou o valor vazio adiado')
    assert(await deferredInput.inputValue() === '', 'Aplicar não sincronizou o input vazio adiado')
    const deferredApplyFocus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      text: document.activeElement?.textContent?.trim(),
    }))
    assert(deferredApplyFocus.tag === 'BUTTON' && deferredApplyFocus.text === 'Aplicar valor adiado', 'Aplicar perdeu o foco para o input remountado')

    await deferredFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    const deferredCalendarDay = page.locator('[role=dialog] [role=gridcell] button').first()
    const deferredCalendarLabel = await deferredCalendarDay.getAttribute('aria-label')
    await deferredCalendarDay.click()
    await waitFor(async () => (await page.locator('[role="dialog"]').count()) === 0, 'O popup adiado não fechou após a seleção')
    await waitFor(async () => (await deferredPending.textContent()) !== '', 'Seleção adiada do calendário não criou um valor pendente')
    assert(await deferredOutput.textContent() === '', 'Seleção adiada do calendário alterou o valor aceito antes da confirmação')
    assert(await deferredInput.inputValue() === '', 'Seleção adiada do calendário exibiu uma proposta não aceita')
    await deferredReject.click()
    await waitFor(async () => (await deferredPending.textContent()) === '', 'Rejeição da seleção de calendário não restaurou o pendente')
    assert(await deferredOutput.textContent() === '', 'Rejeição do calendário alterou o valor aceito')
    await waitFor(async () => (await deferredInput.inputValue()) === '', 'Rejeição do calendário não restaurou o texto vazio aceito')
    await deferredFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    assert(await page.locator('[role=dialog] [aria-selected="true"]').count() === 0, `Rejeição do calendário deixou ${deferredCalendarLabel ?? 'um dia'} selecionado`)
    await deferredFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    await waitFor(async () => (await page.locator('[role="dialog"]').count()) === 0, 'O popup adiado não terminou de fechar')

    await dateInput.click()
    await button('Forçar rerender independente').click()
    await waitFor(async () => (await page.getByTestId('fixture-rerender-version').textContent()) === '1', 'Fixture não realizou o rerender com ref inline')
    const inlineRefRerenderFocus = await page.evaluate(() => ({
      label: document.activeElement?.getAttribute('aria-label'),
      value: document.activeElement instanceof HTMLInputElement ? document.activeElement.value : undefined,
    }))
    assert(inlineRefRerenderFocus.label === 'Data controlada' && inlineRefRerenderFocus.value === '14/03/1988', 'Rerender com ref inline moveu o foco para fora do input')
    await button('Limpar data externa').click()
    await waitFor(async () => (await dateOutput.textContent()) === '', 'Limpeza externa não atualizou o valor ISO')
    assert(await dateInput.inputValue() === '', 'Limpeza externa não limpou o input visível')
    const inlineRefExternalClearFocus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      text: document.activeElement?.textContent?.trim(),
    }))
    assert(inlineRefExternalClearFocus.tag === 'BUTTON' && inlineRefExternalClearFocus.text === 'Limpar data externa', 'Limpeza externa após ref inline roubou o foco para o input remountado')

    await dateFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    const selectedDateButton = page.getByRole('button', { name: /^segunda-feira, 14 de março de 1988/ })
    await selectedDateButton.click()
    await waitFor(async () => (await dateOutput.textContent()) === '1988-03-14', 'Seleção do calendário não atualizou o valor ISO')
    assert(await dateInput.inputValue() === '14/03/1988', 'Seleção do calendário não atualizou o input visível')
    await waitFor(async () => (await page.locator('[role=dialog]').count()) === 0, 'Seleção do calendário não fechou o popup')

    await button('Limpar data externa').click()
    await waitFor(async () => (await dateOutput.textContent()) === '', 'A segunda limpeza externa não atualizou o valor ISO')
    await waitFor(async () => (await dateInput.inputValue()) === '', 'A segunda limpeza externa deixou uma data visual antiga')
    assert(await dateInput.getAttribute('placeholder') === 'DD/MM/AAAA', 'O placeholder padrão não informou o formato DD/MM/AAAA')
    await dateFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    assert(await page.locator('[role=dialog] [aria-selected="true"]').count() === 0, 'A segunda limpeza externa deixou um dia selecionado no calendário')
    await dateFixture.getByRole('button', { name: 'Abrir calendário' }).click()
    await button('Restaurar data externa').click()
    assert(await dateOutput.textContent() === '1988-03-14', 'Restauro externo não recuperou o valor ISO')
    await waitFor(async () => (await dateInput.inputValue()) === '14/03/1988', 'Restauro externo não sincronizou o input visível')
    await dateInput.click()
    await dateInput.press('Control+A')
    await page.keyboard.type('1')
    assert(await dateInput.inputValue() === '1', 'Rascunho parcial do fixture não foi mantido antes do rerender')
    assert(await dateOutput.textContent() === '1988-03-14', 'Rascunho parcial do fixture alterou o ISO controlado')
    await button('Limpar data externa').click()
    await waitFor(async () => (await dateOutput.textContent()) === '', 'Limpeza externa após rascunho parcial não atualizou o ISO')
    await waitFor(async () => (await dateInput.inputValue()) === '', 'Limpeza externa após rascunho parcial não limpou o input')
    const externalClearFocus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      text: document.activeElement?.textContent?.trim(),
    }))
    assert(externalClearFocus.tag === 'BUTTON' && externalClearFocus.text === 'Limpar data externa', 'Limpeza externa roubou o foco para o input remountado')
    await button('Restaurar data externa').click()
    await waitFor(async () => (await dateInput.inputValue()) === '14/03/1988', 'Restauro após limpeza externa não recuperou o valor')
    await dateInput.click()
    await dateInput.press('Control+A')
    await page.keyboard.type('1')
    await button('Forçar rerender independente').click()
    await waitFor(async () => (await page.getByTestId('fixture-rerender-version').textContent()) === '2', 'Fixture não realizou o segundo rerender independente')
    assert(await dateInput.inputValue() === '1', 'Rerender externo apagou o rascunho parcial do fixture')
    assert(await dateOutput.textContent() === '1988-03-14', 'Rerender externo alterou o ISO sem uma conversão válida')
    await button('Restaurar data externa').click()
    await waitFor(async () => (await dateInput.inputValue()) === '14/03/1988', 'Fixture não restaurou o valor após o rascunho parcial')
    await dateInput.click()
    await dateInput.press('Control+A')
    await dateInput.press('Backspace')
    await waitFor(async () => (await dateOutput.textContent()) === '', 'Limpeza digitada não atualizou o valor ISO')
    await waitFor(async () => (await dateInput.inputValue()) === '', 'Limpeza digitada não limpou o input visível')
    await page.keyboard.type('15021990')
    await waitFor(async () => (await dateInput.inputValue()) === '15/02/1990', 'A digitação sequencial após limpar perdeu o foco do input')
    await waitFor(async () => (await dateOutput.textContent()) === '1990-02-15', 'A digitação sequencial após limpar não publicou o ISO')
    const replacementFocus = await page.evaluate(() => ({
      label: document.activeElement?.getAttribute('aria-label'),
      value: document.activeElement?.value,
    }))
    assert(replacementFocus.label === 'Data controlada' && replacementFocus.value === '15/02/1990', 'A data aceita após limpar não devolveu o foco ao input')

    const boundedInput = page.getByRole('textbox', { name: 'Data com limites' })
    const boundedOutput = page.getByTestId('bounded-date-output')
    assert(await boundedInput.getAttribute('placeholder') === 'Data limitada', 'O placeholder customizado não foi respeitado')
    await boundedInput.fill('31/12/1999')
    await boundedInput.press('Enter')
    await waitFor(async () => (await boundedInput.inputValue()) === '15/06/2000', 'Data digitada abaixo do minDate não voltou ao valor aceito')
    assert(await boundedOutput.textContent() === '2000-06-15', 'Data digitada abaixo do minDate foi publicada')
    await boundedInput.fill('01/01/2001')
    await boundedInput.press('Enter')
    await waitFor(async () => (await boundedInput.inputValue()) === '15/06/2000', 'Data digitada acima do maxDate não voltou ao valor aceito')
    assert(await boundedOutput.textContent() === '2000-06-15', 'Data digitada acima do maxDate foi publicada')

    const boundedFixture = page.getByRole('region', { name: 'Fixture do seletor de data com limites', exact: true })
    await boundedInput.click()
    await boundedInput.press('Tab')
    const boundedTrigger = boundedFixture.getByRole('button', { name: 'Abrir calendário', exact: true })
    await boundedTrigger.press('Enter')
    const boundedKeyboardDay = page.getByRole('button', { name: /^sexta-feira, 16 de junho de 2000/ })
    await boundedKeyboardDay.focus()
    await boundedKeyboardDay.press('Enter')
    await waitFor(async () => (await boundedOutput.textContent()) === '2000-06-16', 'Seleção por teclado não publicou a data limitada')
    await waitFor(async () => (await boundedInput.inputValue()) === '16/06/2000', 'Seleção por teclado não atualizou o texto limitado')
    const boundedFocus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      label: document.activeElement?.getAttribute('aria-label'),
    }))
    assert(boundedFocus.tag === 'BUTTON' && boundedFocus.label === 'Abrir calendário', 'Seleção por teclado não devolveu o foco ao próprio gatilho')
    await page.keyboard.press('Tab')
    const boundedNextFocus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      label: document.activeElement?.getAttribute('aria-label'),
    }))
    assert(boundedNextFocus.tag !== 'BODY' && boundedNextFocus.label !== 'Data controlada', 'Tab após seleção por teclado perdeu a continuidade do foco')

    const select = page.getByRole('combobox', { name: 'Seleção genérica' })
    const selectOutput = page.getByTestId('controlled-select-output')
    await select.click()
    assert(await page.getByRole('option', { name: 'Opção vazia inválida' }).count() === 0, 'AppSelect renderizou um SelectItem com value vazio')
    await page.getByRole('option', { name: 'Opção A' }).click()
    await waitFor(async () => (await selectOutput.textContent()) === 'a', 'AppSelect não publicou a opção genérica')
    await button('Limpar seleção externa').click()
    await waitFor(async () => (await selectOutput.textContent()) === '', 'AppSelect não limpou a seleção controlada')
    assert(await select.textContent() === 'Escolha uma opção', 'AppSelect não exibiu o placeholder após limpeza')
  }

  const editText = async (id, column, label, value) => {
    await cell(id, column).dblclick()
    const editor = page.locator(`input[aria-label="${label}"]`)
    await editor.fill(value)
    await editor.press('Enter')
    await waitFor(async () => !(await editor.isVisible()), `O editor ${label} não foi finalizado`)
    const expected = column === 'salary' && !value.includes(',') ? `${value},00` : value
    await waitFor(async () => (await cellText(id, column)).includes(expected), `A edição de ${label} (${value}) não foi publicada`)
    await waitFor(() => page.getByRole('status').allTextContents().then((texts) => texts.join(' ').includes('Operação aplicada nesta sessão.')), `A edição de ${label} não anunciou sucesso`)
  }

  const editTextAndSave = async (id, column, label, value) => {
    await cell(id, column).dblclick()
    const editor = page.locator(`input[aria-label="${label}"]`)
    await editor.fill(value)
    assert(await editor.isVisible(), `O editor ${label} deveria permanecer ativo antes de Save`)
    await clickSave(`edição ativa ${column}`)
    await waitFor(() => page.getByText('Alterações salvas nesta sessão', { exact: true }).isVisible(), `Save ativo não anunciou sucesso para ${label}`)
    const expected = column === 'salary' && !value.includes(',') ? `${value},00` : value
    await waitFor(async () => (await cellText(id, column)).includes(expected), `Save ativo não publicou ${label}`)
    assert(await save().isDisabled(), `Save deveria ficar limpo após ${label}`)
  }

  const assertGridFitsCard = async (label) => {
    const geometry = await page.evaluate(() => {
      const card = document.querySelector('.user-card')?.getBoundingClientRect()
      const host = document.querySelector('.user-grid-host')?.getBoundingClientRect()
      if (!card || !host) return null
      return { cardLeft: card.left, cardRight: card.right, hostLeft: host.left, hostRight: host.right }
    })
    assert(geometry !== null, `${label}: não foi possível medir card e grid`)
    assert(geometry.hostLeft >= geometry.cardLeft - 1 && geometry.hostRight <= geometry.cardRight + 1, `${label}: host da grade excede o card`)
  }

  const assertEditorFitsCell = async (label, cellLocator, editorLocator) => {
    await waitFor(async () => {
      const cellBox = await cellLocator.boundingBox()
      const editorBox = await editorLocator.boundingBox()
      return cellBox !== null && editorBox !== null
        && editorBox.x >= cellBox.x - 1
        && editorBox.x + editorBox.width <= cellBox.x + cellBox.width + 1
        && editorBox.y >= cellBox.y - 1
        && editorBox.y + editorBox.height <= cellBox.y + cellBox.height + 1
    }, `${label}: editor não coube na célula`)
  }

  const assertPopupFitsViewport = async (label, popupLocator) => {
    await waitFor(async () => {
      const popupBox = await popupLocator.boundingBox()
      const viewport = page.viewportSize()
      return popupBox !== null && viewport !== null
        && popupBox.x >= -1
        && popupBox.y >= -1
        && popupBox.x + popupBox.width <= viewport.width + 1
        && popupBox.y + popupBox.height <= viewport.height + 1
    }, `${label}: popup excedeu o viewport`)
  }

  const editRoleWithKeyboard = async (id) => {
    await cell(id, 'role').dblclick()
    // AG Grid marks its active body as aria-hidden while a cell editor owns focus.
    // Use the editor's explicit label without requiring it to be in the a11y tree.
    const editor = page.locator('button[role="combobox"][aria-label="Perfil"]')
    await page.locator('.user-role-editor__content [role="option"]').first().waitFor({ state: 'visible' })
    await waitFor(() => page.evaluate(() => document.activeElement?.getAttribute('role') === 'option'), 'O popup de perfil não recebeu o foco de teclado')
    await editor.press('ArrowUp')
    await waitFor(async () => (await page.locator('[role="option"][data-highlighted]').textContent())?.trim() === 'Editor', 'A navegação de teclado não destacou Editor')
    await page.keyboard.press('Enter')
    await waitFor(async () => !(await editor.isVisible()), 'O editor de perfil não foi finalizado')
    await waitFor(async () => (await cellText(id, 'role')).includes('Editor'), 'A edição de perfil não foi publicada')
  }

  const addDraft = async (expectedCount = 19) => {
    await button('Novo usuário').click()
    await waitFor(() => page.getByText(`${expectedCount} registros`, { exact: true }).isVisible(), 'A nova linha não alterou o contador')
    const draftId = await page.locator('.ag-row[row-id]').evaluateAll((nodes, ids) => {
      const known = new Set(ids)
      return nodes.map((node) => node.getAttribute('row-id')).find((id) => id !== null && !known.has(id)) ?? null
    }, [...knownRowIds])
    assert(draftId !== null, 'Não foi possível encontrar o ID estável da nova linha')
    knownRowIds.add(draftId)
    await waitFor(() => page.locator('input[aria-label="Nome do usuário"]').isVisible(), 'A nova linha não abriu o editor de Nome')
    return draftId
  }

  try {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:5187' })
    await exerciseSharedControls()
    await page.setViewportSize({ width: 1440, height: 1000 })
    await fresh()
    await assertGridFitsCard('desktop inicial')
    const desktopGridHeight = await page.locator('.user-grid-host').evaluate((element) => element.getBoundingClientRect().height)
    const desktopBottomGutter = await page.evaluate(() => {
      const card = document.querySelector('.user-card')
      return card === null ? -1 : window.innerHeight - card.getBoundingClientRect().bottom
    })
    assertNear(desktopBottomGutter, 48, 'O gutter inferior desktop deveria manter 3rem')
    await page.setViewportSize({ width: 1440, height: 760 })
    const shorterGridHeight = await page.locator('.user-grid-host').evaluate((element) => element.getBoundingClientRect().height)
    assert(shorterGridHeight < desktopGridHeight - 100, 'A grade desktop deveria responder à altura do viewport, não usar altura fixa')
    await page.setViewportSize({ width: 1440, height: 1000 })
    await fresh()
    const initialStorage = await page.evaluate(() => JSON.stringify({
      local: Object.fromEntries(Object.entries(localStorage)),
      session: Object.fromEntries(Object.entries(sessionStorage)),
    }))

    assert(await button('Salvar alterações').isDisabled(), 'Salvar deveria começar desabilitado')
    assert(await page.getByRole('button', { name: 'Salvar alterações', exact: true }).count() === 1, 'O comando limpo deveria se chamar exatamente Salvar alterações')
    assert(await button('Salvar alterações').getAttribute('aria-describedby') === null, 'O comando limpo não deveria ter descrição de pendência')
    assert(await page.getByText('Há alterações não salvas.', { exact: true }).count() === 0, 'O rodapé limpo não deveria expor a descrição de alterações pendentes')
    assert(await discard().isDisabled(), 'Descartar deveria começar desabilitado')
    assert(await page.getByText('18 registros', { exact: true }).isVisible(), 'O contador inicial deveria ser 18 registros')
    assert(await page.locator('.users-keyboard-hints').filter({ hasText: 'Ctrl+Y' }).isVisible(), 'O rodapé deveria expor o atalho Ctrl+Y / Refazer')
    assert(await page.getByText('Ctrl+Y', { exact: true }).isVisible(), 'O rodapé deveria exibir Ctrl+Y')
    assert(await page.getByText('Salvar confirma os dados apenas nesta sessão. Recarregar restaura os dados de exemplo.', { exact: true }).count() === 0, 'A explicação antiga de sessão não deveria estar visível')
    assert(await page.locator('.users-pending-indicator').count() === 0, 'O rodapé não deveria renderizar indicador visual pendente')
    for (const heading of ['Nome', 'Perfil', 'Data de nascimento', 'Salário mensal (R$)']) {
      assert(await page.getByRole('columnheader', { name: heading }).isVisible(), `Cabeçalho ausente: ${heading}`)
    }
    assert((await page.getByRole('columnheader', { name: 'Ações' }).count()) === 0, 'A grade não pode ter coluna Ações')
    const desktopMetrics = await page.evaluate(() => {
      const styleOf = (selector) => {
        const element = document.querySelector(selector)
        return element === null ? null : getComputedStyle(element)
      }
      const title = styleOf('h1')
      const subtitle = styleOf('.users-title-line + p')
      const badge = styleOf('.users-title-line [data-slot="badge"]')
      const gridCell = styleOf('.ag-cell-value')
      const headerCell = styleOf('.ag-header-cell-text')
      const footerText = [...document.querySelectorAll('.users-keyboard-hints, .users-keyboard-hints kbd, .users-session-copy, .users-footer-actions button')]
        .map((element) => Number.parseFloat(getComputedStyle(element).fontSize))
      const headers = [...document.querySelectorAll('.ag-header-cell[col-id]')].map((element) => ({
        id: element.getAttribute('col-id'),
        width: element.getBoundingClientRect().width,
        className: element.className,
      }))
      const salaryCell = document.querySelector('.ag-row[row-id="user-001"] [col-id="salary"]')
      return {
        title: title === null ? null : { fontSize: Number.parseFloat(title.fontSize), fontWeight: title.fontWeight, lineHeight: Number.parseFloat(title.lineHeight) },
        subtitle: subtitle === null ? null : Number.parseFloat(subtitle.fontSize),
        badge: badge === null ? null : Number.parseFloat(badge.fontSize),
        gridCell: gridCell === null ? null : Number.parseFloat(gridCell.fontSize),
        headerCell: headerCell === null ? null : Number.parseFloat(headerCell.fontSize),
        footerText,
        headers,
        salaryCellClass: salaryCell?.className ?? '',
        salaryCellAlign: salaryCell === null ? null : getComputedStyle(salaryCell).textAlign,
      }
    })
    assert(desktopMetrics.title !== null, 'O título não foi renderizado como h1')
    assertNear(desktopMetrics.title.fontSize, 20, 'O título deveria ter 20px')
    assert(desktopMetrics.title.fontWeight === '600', `O título deveria ter peso 600, obteve ${desktopMetrics.title.fontWeight}`)
    assert(desktopMetrics.title.lineHeight <= 31.2, 'O título deveria usar line-height tight')
    assertNear(desktopMetrics.subtitle, 12, 'O subtítulo deveria ter 12px')
    assertNear(desktopMetrics.badge, 10, 'O contador deveria usar a tipografia própria do Badge sm')
    assert(desktopMetrics.footerText.every((size) => size >= 12), 'Textos e teclas do rodapé deveriam ter no mínimo 12px')
    assertNear(desktopMetrics.gridCell, 14, 'O texto da grade deveria manter o padrão de 14px')
    assertNear(desktopMetrics.headerCell, 14, 'O cabeçalho da grade deveria manter o padrão de 14px')
    for (const [id, width] of [['role', 190], ['birthDate', 170], ['salary', 180]]) {
      const header = desktopMetrics.headers.find((entry) => entry.id === id)
      assert(header !== undefined, `A coluna ${id} não foi encontrada`)
      assertNear(header.width, width, `A largura da coluna ${id} está incorreta`)
    }
    const desktopNameHeader = desktopMetrics.headers.find((entry) => entry.id === 'name')
    assert(desktopNameHeader !== undefined && desktopNameHeader.width >= 260, 'Nome deveria consumir o espaço restante e respeitar minWidth 260')
    const salaryHeader = desktopMetrics.headers.find((entry) => entry.id === 'salary')
    assert(salaryHeader?.className.includes('ag-right-aligned-header') === true, 'O cabeçalho de salário deveria usar a classe numérica pública')
    assert(desktopMetrics.salaryCellClass.includes('ag-right-aligned-cell'), 'O valor de salário deveria usar a classe numérica pública')
    assert(desktopMetrics.salaryCellAlign === 'right', 'O valor de salário deveria estar alinhado à direita')
    assert(await page.locator('.user-savebar').count() === 0, 'O banner antigo de status não deveria existir')
    assert(await page.getByText('Selecione células para preencher, limpar e desfazer operações.', { exact: true }).count() === 0, 'A legenda antiga da seleção não deveria existir')

    await fresh()
    const newNameId = await addDraft()
    const newNameCell = cell(newNameId, 'name')
    const newNameEditor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    const editingBorder = () => newNameCell.evaluate((element) => getComputedStyle(element).borderTop)
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert(await editingBorder() === '2px solid rgb(14, 165, 233)', 'O Nome vazio de uma nova linha deveria abrir com foco azul de 2px')
    await newNameEditor.press('Tab')
    await waitFor(async () => (await editingBorder()).includes('rgb(220, 38, 38)'), 'Tab deveria revelar o erro do Nome vazio')
    assert(await newNameEditor.inputValue() === '', 'Tab descartou o rascunho vazio da nova linha')
    await newNameEditor.fill('Nome corrigido')
    await waitFor(async () => (await editingBorder()).includes('rgb(14, 165, 233)'), 'A correção deveria restaurar o foco azul')
    assert(await newNameEditor.isVisible(), 'Corrigir o Nome fechou o editor')
    await clickDiscard('nome de nova linha corrigido')

    await fresh()
    const requiredNameCell = cell('user-001', 'name')
    const requiredSalaryCell = cell('user-001', 'salary')
    await requiredNameCell.dblclick()
    const requiredName = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    await requiredName.fill('')
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert(await requiredNameCell.evaluate((element) => getComputedStyle(element).borderTopColor === 'rgb(14, 165, 233)'), 'Esvaziar o Nome durante a digitação mostrou a borda de erro cedo demais')
    await requiredName.press('Enter')
    await waitFor(() => requiredNameCell.evaluate((element) => getComputedStyle(element).borderTopColor === 'rgb(220, 38, 38)'), 'Enter não mostrou a borda de erro do Nome vazio')
    await requiredName.fill('Ana Luísa Ferreira')
    await waitFor(() => requiredNameCell.evaluate((element) => getComputedStyle(element).borderTopColor !== 'rgb(220, 38, 38)'), 'A correção do Nome não removeu a borda de erro durante a edição')
    assert(await requiredName.isVisible(), 'A correção visual fechou o editor de Nome')
    await requiredName.fill('')
    await requiredName.press('Enter')
    await waitFor(() => describes(requiredName, 'Nome é obrigatório.'), 'Enter aceitou o Nome vazio')
    assert(await requiredName.inputValue() === '', 'Enter descartou o rascunho vazio de Nome')
    await requiredName.fill('   ')
    await requiredName.press('Tab')
    assert(await requiredName.inputValue() === '   ', 'Tab aceitou o Nome com espaços')
    await requiredSalaryCell.click()
    assert(await requiredName.inputValue() === '   ', 'Clicar fora aceitou o Nome com espaços')
    await clickSave('Nome vazio em edição')
    await waitFor(() => page.getByText('A edição não foi aplicada. Verifique o valor informado.', { exact: true }).isVisible(), 'Save aceitou o Nome inválido em edição')
    await requiredName.press('Escape')
    assert((await cellText('user-001', 'name')).startsWith('Ana Luísa Ferreira'), 'Escape perdeu o Nome anterior')

    await requiredSalaryCell.dblclick()
    const requiredSalary = page.getByRole('textbox', { name: 'Salário mensal em reais', exact: true })
    await requiredSalary.fill('')
    await requiredSalary.press('Enter')
    await waitFor(() => describes(requiredSalary, 'Salário mensal é obrigatório.'), 'Enter aceitou o Salário mensal vazio')
    assert(await requiredSalary.inputValue() === '', 'Enter descartou o rascunho vazio de Salário mensal')
    await requiredSalary.fill('-100,00')
    await requiredSalary.press('Enter')
    await waitFor(() => describes(requiredSalary, 'Informe um salário válido maior ou igual a zero.'), 'Enter aceitou o Salário mensal negativo')
    assert(await requiredSalary.inputValue() === '-100,00', 'Enter descartou o rascunho negativo de Salário mensal')
    await waitFor(() => requiredSalaryCell.evaluate((element) => getComputedStyle(element).borderTopColor === 'rgb(220, 38, 38)'), 'O Salário mensal negativo não mostrou a borda de erro')
    await requiredSalary.fill('0,00')
    await waitFor(() => requiredSalaryCell.evaluate((element) => getComputedStyle(element).borderTopColor !== 'rgb(220, 38, 38)'), 'A correção para salário zero não removeu a borda de erro')
    await requiredSalary.press('Enter')
    await waitFor(async () => !(await requiredSalary.isVisible()), 'Enter não concluiu a correção para salário zero')
    assert((await cellText('user-001', 'salary')).includes('0,00'), 'O Salário mensal zero não foi publicado')

    await fresh()
    const emptyNameCell = cell('user-001', 'name')
    const emptyNameEditor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    await emptyNameCell.click()
    await page.keyboard.press('Delete')
    await waitFor(async () => !(await save().isDisabled()), 'Limpar o Nome deveria criar um rascunho')
    await emptyNameCell.click()
    const emptyNameGeometry = await page.evaluate(() => {
      const cell = document.querySelector('.ag-row[row-id="user-001"] [col-id="name"]')
      const content = cell?.querySelector('[data-sbwb-cell="true"]')
      const handle = cell?.querySelector('[data-sbwb-handle]')
      const box = (element) => element?.getBoundingClientRect() ?? null
      return { cell: box(cell), content: box(content), handle: box(handle) }
    })
    assert(emptyNameGeometry.cell !== null && emptyNameGeometry.content !== null && emptyNameGeometry.handle !== null, 'O Nome vazio não expôs a geometria da célula e do handle')
    assertNear(emptyNameGeometry.content.height, emptyNameGeometry.cell.height - 2, 'O conteúdo vazio deveria preencher a altura útil da célula')
    assertNear(emptyNameGeometry.handle.right, emptyNameGeometry.cell.right, 'O handle vazio deveria encostar no canto direito da célula')
    assertNear(emptyNameGeometry.handle.bottom, emptyNameGeometry.cell.bottom, 'O handle vazio deveria encostar no canto inferior da célula')
    await page.keyboard.type('V')
    await waitFor(async () => await emptyNameEditor.inputValue() === 'V', 'A primeira tecla em uma célula vazia não chegou uma única vez')
    await emptyNameEditor.press('Escape')
    assert(!(await cellText('user-001', 'name')).startsWith('V'), 'Escape publicou a primeira tecla da célula vazia')
    await clickDiscard('Nome vazio e handle')

    await fresh()
    await cell('user-001', 'name').dblclick()
    const focusNameEditor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    const focusNameStyle = await page.evaluate(() => {
      const input = document.querySelector('input[aria-label="Nome do usuário"]')
      const cell = input?.closest('.ag-cell')
      return input === null || cell === null ? null : {
        inputShadow: getComputedStyle(input).boxShadow,
        inputBorder: getComputedStyle(input).border,
        inputRadius: getComputedStyle(input).borderRadius,
        cellShadow: getComputedStyle(cell).boxShadow,
        cellBorder: getComputedStyle(cell).border,
      }
    })
    assert(focusNameStyle !== null, 'Não foi possível medir o foco do editor de Nome')
    assert(focusNameStyle.inputShadow === 'none' && focusNameStyle.inputBorder.includes('none') && focusNameStyle.inputRadius === '0px', 'O editor de Nome deveria usar um único foco externo')
    assert(focusNameStyle.cellShadow === 'none' && focusNameStyle.cellBorder.includes('rgb(14, 165, 233)'), 'A célula de Nome deveria manter somente a borda externa azul')
    await focusNameEditor.press('Escape')

    await cell('user-001', 'role').dblclick()
    const focusRoleTrigger = page.locator('button[aria-label="Perfil"]')
    await waitFor(() => page.locator('.user-role-editor__content [role="option"]').first().isVisible(), 'O editor de Perfil não abriu para medir o foco comum')
    await focusRoleTrigger.focus()
    const focusRoleStyle = await page.evaluate(() => {
      const trigger = document.querySelector('button[aria-label="Perfil"]')
      const cell = trigger?.closest('.ag-cell')
      return trigger === null || cell === null ? null : {
        activeOptionFocusVisible: document.activeElement?.matches('[role="option"]:focus-visible') === true,
        triggerShadow: getComputedStyle(trigger).boxShadow,
        cellShadow: getComputedStyle(cell).boxShadow,
        cellBorder: getComputedStyle(cell).border,
      }
    })
    assert(focusRoleStyle !== null, 'Não foi possível medir o foco do editor de Perfil')
    assert(focusRoleStyle.activeOptionFocusVisible && focusRoleStyle.triggerShadow === 'none' && focusRoleStyle.cellShadow === 'none' && focusRoleStyle.cellBorder.includes('rgb(14, 165, 233)'), 'O editor de Perfil deveria compartilhar o foco externo azul sem sombra duplicada')
    await focusRoleTrigger.press('Escape')
    await waitFor(async () => !(await focusRoleTrigger.isVisible()), 'Escape não fechou o editor de Perfil após medir o foco')

    await cell('user-001', 'birthDate').dblclick()
    const focusDateInput = page.getByRole('textbox', { name: 'Data de nascimento', exact: true })
    const focusDateStyle = await page.evaluate(() => {
      const input = document.querySelector('input[aria-label="Data de nascimento"]')
      const group = document.querySelector('.app-datepicker__group--cell')
      const cell = input?.closest('.ag-cell')
      return input === null || group === null || cell === null ? null : {
        inputShadow: getComputedStyle(input).boxShadow,
        groupShadow: getComputedStyle(group).boxShadow,
        cellShadow: getComputedStyle(cell).boxShadow,
        cellBorder: getComputedStyle(cell).border,
      }
    })
    assert(focusDateStyle !== null, 'Não foi possível medir o foco do editor de data')
    assert(focusDateStyle.inputShadow === 'none' && focusDateStyle.groupShadow === 'none' && focusDateStyle.cellShadow === 'none' && focusDateStyle.cellBorder.includes('rgb(14, 165, 233)'), 'O editor de data deveria compartilhar o foco externo azul sem sombra duplicada')
    await focusDateInput.press('Tab')
    const calendarTriggerStyle = await page.evaluate(() => {
      const trigger = document.querySelector('button[aria-label="Abrir calendário"]')
      return trigger === null ? null : { focusVisible: trigger.matches(':focus-visible'), shadow: getComputedStyle(trigger).boxShadow }
    })
    assert(calendarTriggerStyle?.focusVisible === true && calendarTriggerStyle.shadow !== 'none', 'O gatilho do calendário deveria manter seu foco visível próprio')
    await focusDateInput.press('Escape')
    await waitFor(async () => !(await focusDateInput.isVisible()), 'Escape não fechou o editor de data após medir o foco')

    await cell('user-001', 'salary').dblclick()
    const focusSalaryEditor = page.getByRole('textbox', { name: 'Salário mensal em reais', exact: true })
    const focusSalaryStyle = await page.evaluate(() => {
      const input = document.querySelector('input[aria-label="Salário mensal em reais"]')
      const cell = input?.closest('.ag-cell')
      return input === null || cell === null ? null : {
        inputShadow: getComputedStyle(input).boxShadow,
        inputBorder: getComputedStyle(input).border,
        inputRadius: getComputedStyle(input).borderRadius,
        cellShadow: getComputedStyle(cell).boxShadow,
        cellBorder: getComputedStyle(cell).border,
      }
    })
    assert(focusSalaryStyle !== null, 'Não foi possível medir o foco do editor de salário')
    assert(focusSalaryStyle.inputShadow === 'none' && focusSalaryStyle.inputBorder.includes('none') && focusSalaryStyle.inputRadius === '0px' && focusSalaryStyle.cellShadow === 'none' && focusSalaryStyle.cellBorder.includes('rgb(14, 165, 233)'), 'O editor de salário deveria compartilhar o foco externo azul sem sombra duplicada')
    await focusSalaryEditor.press('Escape')
    await waitFor(async () => !(await focusSalaryEditor.isVisible()), 'Escape não fechou o editor de salário após medir o foco')

    await button('Novo usuário').focus()
    const toolbarFocus = await page.evaluate(() => {
      const target = document.querySelector('.users-header button')
      return target === null ? null : { focusVisible: target.matches(':focus-visible'), shadow: getComputedStyle(target).boxShadow }
    })
    assert(toolbarFocus?.focusVisible === true && toolbarFocus.shadow !== 'none', 'O foco dos controles fora da grade deveria manter o anel da página')

    await cell('user-001', 'name').dblclick()
    const unchangedEditor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    assert(await save().isDisabled(), 'Abrir sem alterar deve manter Salvar desabilitado')
    assert(await discard().isDisabled(), 'Abrir sem alterar deve manter Descartar desabilitado')
    for (const action of [save(), discard()]) {
      const box = await action.boundingBox()
      assert(box !== null, 'A ação desabilitada não estava visível')
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      assert(await unchangedEditor.isVisible(), 'Clicar em uma ação desabilitada finalizou o editor')
    }

    assert(await page.locator('.users-pending-indicator').count() === 0, 'Abrir sem alterar não deveria mostrar o indicador pendente')
    await unchangedEditor.press('Escape')
    await waitFor(async () => !(await unchangedEditor.isVisible()), 'Escape não fechou o editor sem alteração')
    await cell('user-001', 'name').click()
    await page.keyboard.press('F2')
    const f2Editor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    await waitFor(() => f2Editor.isVisible(), 'F2 não abriu o editor de uma célula limpa')
    assert(await save().isDisabled() && await discard().isDisabled(), 'F2 sem alteração não deveria habilitar ações')
    await f2Editor.press('Escape')
    await waitFor(async () => !(await f2Editor.isVisible()), 'Escape não fechou o editor aberto por F2')
    assert(await page.locator('.users-pending-indicator').count() === 0, 'F2 e Escape não deveriam criar indicador pendente')
    await cell('user-001', 'name').click()
    await page.keyboard.press('Control+Alt+x')
    assert(!(await f2Editor.isVisible()), 'Uma tecla modificada iniciou edição de texto')
    await page.keyboard.press('F2')
    await f2Editor.press('Control+A')
    const cdp = await page.context().newCDPSession(page)
    try {
      await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 })
      await page.keyboard.press('Enter')
      assert(await f2Editor.isVisible(), 'Enter durante composição finalizou a edição')
      await cdp.send('Input.insertText', { text: '日本' })
      await waitFor(async () => await f2Editor.inputValue() === '日本', 'A composição escreveu o texto final mais de uma vez')
      await f2Editor.press('Enter')
      await waitFor(async () => (await cellText('user-001', 'name')).startsWith('日本'), 'O texto após composição não foi publicado')
    } finally {
      await cdp.detach()
    }


    await fresh()
    await cell('user-001', 'name').click()
    await page.keyboard.type('X')
    const firstNameEditor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    await waitFor(async () => (await firstNameEditor.inputValue()) === 'X', 'A primeira tecla imprimível do Nome não inicializou o editor nativo')
    await waitFor(async () => !(await save().isDisabled()), 'A primeira tecla imprimível do Nome deveria habilitar Salvar')
    await firstNameEditor.press('Escape')
    await waitFor(async () => !(await firstNameEditor.isVisible()), 'Escape não cancelou a edição iniciada pela primeira tecla do Nome')

    await fresh()
    await cell('user-001', 'name').click()
    await page.keyboard.type('E')
    const firstKeyEnterEditor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    await waitFor(async () => (await firstKeyEnterEditor.inputValue()) === 'E', 'A primeira tecla do Nome não ficou disponível para Enter')
    await firstKeyEnterEditor.press('Enter')
    await waitFor(async () => !(await firstKeyEnterEditor.isVisible()), 'Enter não finalizou o editor iniciado pela primeira tecla do Nome')
    await waitFor(async () => (await cellText('user-001', 'name')).startsWith('E'), 'Enter não armazenou o valor iniciado pela primeira tecla do Nome')

    await fresh()
    await cell('user-001', 'name').click()
    await page.keyboard.type('X')
    const firstKeySaveEditor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    await waitFor(async () => (await firstKeySaveEditor.inputValue()) === 'X', 'A primeira tecla não ficou disponível para o Save ativo')
    await clickSave('primeira tecla com editor ativo')
    await waitFor(() => page.getByText('Alterações salvas nesta sessão', { exact: true }).isVisible(), 'Save da primeira tecla não confirmou o baseline')
    assert((await cellText('user-001', 'name')).startsWith('X'), 'Save de primeira tecla não persistiu o Nome armazenado')
    await editText('user-001', 'name', 'Nome do usuário', 'Nome depois da primeira tecla')
    assert(await page.getByRole('button', { name: 'Salvar alterações', exact: true }).count() === 1, 'O comando pendente deveria manter o nome exato')
    assert(await describes(save(), 'Há alterações não salvas.'), 'A pendência deveria ser uma descrição acessível do comando')
    await clickDiscard('baseline da primeira tecla')
    assert((await cellText('user-001', 'name')).startsWith('X'), 'Discard não restaurou o novo baseline da primeira tecla')

    await fresh()
    await cell('user-001', 'salary').click()
    await page.keyboard.type('7')
    const firstSalaryEditor = page.getByRole('textbox', { name: 'Salário mensal em reais', exact: true })
    await waitFor(async () => (await firstSalaryEditor.inputValue()) === '7', 'A primeira tecla imprimível do Salário não inicializou o editor nativo')
    await waitFor(async () => !(await save().isDisabled()), 'A primeira tecla imprimível do Salário deveria habilitar Salvar')
    await firstSalaryEditor.press('Escape')
    await waitFor(async () => !(await firstSalaryEditor.isVisible()), 'Escape não cancelou a edição iniciada pela primeira tecla do Salário')

    await fresh()
    const roleActionName = cell('user-001', 'name')
    await editText('user-001', 'name', 'Nome do usuário', 'Mudança antes do popup')
    await cell('user-001', 'role').dblclick()
    await page.locator('.user-role-editor__content [role="option"]').first().waitFor({ state: 'visible' })
    const roleDiscard = await page.locator('.users-footer-actions button').first().boundingBox()
    assert(roleDiscard !== null, 'Descartar não ficou visível com o Perfil aberto')
    await page.mouse.click(roleDiscard.x + roleDiscard.width / 2, roleDiscard.y + roleDiscard.height / 2)
    await waitFor(() => page.getByText('Alterações descartadas', { exact: true }).isVisible(), 'Um clique em Descartar com o Perfil aberto não restaurou a planilha')
    assert((await roleActionName.textContent()).startsWith('Ana Luísa Ferreira'), 'Descartar com popup perdeu o baseline')

    await fresh()
    const transitionSourceCell = cell('user-001', 'name')
    const transitionDestinationCell = cell('user-002', 'name')
    const transitionSourceValue = await cellText('user-001', 'name')
    await transitionSourceCell.dblclick()
    await transitionDestinationCell.dblclick()
    const transitionEditor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    await transitionEditor.fill(transitionSourceValue)
    await waitFor(async () => !(await save().isDisabled()), 'A entrada nativa após trocar rapidamente de célula não habilitou Salvar para a célula de destino')
    assert(await transitionEditor.isVisible(), 'A troca rápida de célula perdeu o editor de destino')
    await transitionEditor.press('Escape')
    await waitFor(async () => !(await transitionEditor.isVisible()), 'Escape não cancelou o editor após a troca rápida de célula')
    assert((await cellText('user-002', 'name')).includes('João Pedro dos Santos'), 'A entrada após a troca rápida alterou a linha errada')

    await fresh()
    await cell('user-001', 'name').dblclick()
    assert(await save().isDisabled(), 'Abrir sem alterar deve manter Salvar desabilitado')
    const nameEditor = page.getByRole('textbox', { name: 'Nome do usuário', exact: true })
    await nameEditor.fill('Nome confirmado')
    await waitFor(async () => !(await save().isDisabled()), 'O rascunho alterado deve habilitar Salvar')
    assert(await nameEditor.isVisible(), 'O rascunho deve continuar em edição antes de Salvar')
    await save().click()
    await waitFor(() => page.getByText('Alterações salvas nesta sessão', { exact: true }).isVisible(), 'Save não anunciou o baseline atualizado')
    assert((await cellText('user-001', 'name')).includes('Nome confirmado'), 'Save perdeu a edição final do nome')
    await cell('user-001', 'name').click()
    await page.keyboard.press('Control+Z')
    await waitFor(async () => !(await save().isDisabled()), 'Undo após Save não marcou a planilha como pendente')
    await clickDiscard('undo após Save')
    await waitFor(() => page.getByText('Alterações descartadas', { exact: true }).isVisible(), 'Discard após Undo não anunciou restauração')
    assert((await cellText('user-001', 'name')).includes('Nome confirmado'), 'Discard não restaurou o baseline criado por Save')
    await editText('user-001', 'name', 'Nome do usuário', 'Nome temporário')
    assert(await page.locator('.users-pending-indicator').count() === 0, 'Uma edição confirmada não deveria exibir indicador visual pendente')
    assert((await save().textContent())?.includes('Salvar alterações') === true, 'O rótulo Salvar deveria permanecer visível')
    assert(await describes(save(), 'Há alterações não salvas.'), 'O indicador pendente deveria ser a descrição acessível do comando Salvar')
    await clickDiscard('edição temporária')
    await waitFor(() => page.getByText('Alterações descartadas', { exact: true }).isVisible(), 'Discard não anunciou restauração')
    assert((await cellText('user-001', 'name')).includes('Nome confirmado'), 'Discard não restaurou o último baseline salvo')

    await cell('user-001', 'name').dblclick()
    const discardedEditor = page.locator('input[aria-label="Nome do usuário"]')
    await discardedEditor.fill('Rascunho cancelado')
    const activeDiscard = await discard().boundingBox()
    assert(activeDiscard !== null, 'Descartar não estava disponível para o rascunho ativo')
    await discard().click({ button: 'right' })
    assert(await discardedEditor.inputValue() === 'Rascunho cancelado', 'O clique secundário em Descartar perdeu o rascunho')
    await page.mouse.move(activeDiscard.x + activeDiscard.width / 2, activeDiscard.y + activeDiscard.height / 2)
    await page.mouse.down()
    assert(await discardedEditor.inputValue() === 'Rascunho cancelado', 'Pressionar Descartar perdeu o rascunho antes do clique')
    await page.mouse.move(activeDiscard.x - 12, activeDiscard.y + activeDiscard.height / 2)
    await page.mouse.up()
    assert(await discardedEditor.inputValue() === 'Rascunho cancelado', 'Arrastar para fora de Descartar perdeu o rascunho')
    await clickDiscard('editor ativo')
    await waitFor(() => page.getByText('Alterações descartadas', { exact: true }).isVisible(), 'Discard do editor ativo não anunciou restauração')
    assert((await cellText('user-001', 'name')).includes('Nome confirmado'), 'Discard do editor ativo perdeu o valor salvo')
    assert(await save().isDisabled(), 'Discard do editor ativo deveria deixar a planilha limpa')
    await cell('user-001', 'name').click()
    await page.keyboard.press('Control+Z')
    await page.waitForTimeout(120)
    assert((await cellText('user-001', 'name')).includes('Nome confirmado'), 'Ctrl+Z após Discard reabriu histórico anterior')
    assert(await save().isDisabled(), 'Ctrl+Z após Discard não deveria marcar a planilha como pendente')
    await page.keyboard.press('Control+Y')
    await page.waitForTimeout(120)
    assert((await cellText('user-001', 'name')).includes('Nome confirmado'), 'Ctrl+Y após Discard alterou o valor salvo')
    assert(await save().isDisabled(), 'Ctrl+Y após Discard não deveria marcar a planilha como pendente')

    await fresh()
    await editText('user-001', 'name', 'Nome do usuário', 'Edição aceita antes do Save')
    await cell('user-002', 'name').dblclick()
    await save().press('Enter')
    await waitFor(() => page.getByText('Alterações salvas nesta sessão', { exact: true }).isVisible(), 'Save por teclado com editor inalterado não atualizou o baseline')
    await cell('user-001', 'name').click()
    await page.keyboard.press('Control+Z')
    await waitFor(async () => (await cellText('user-001', 'name')).startsWith('Ana Luísa Ferreira'), 'O editor inalterado criou um comando adicional de Undo')
    await clickDiscard('Undo após Save com editor inalterado')
    assert((await cellText('user-001', 'name')).startsWith('Edição aceita antes do Save'), 'Save com editor inalterado perdeu a alteração aceita')

    await fresh()
    const removedFocusRow = await addDraft()
    await page.getByRole('textbox', { name: 'Nome do usuário', exact: true }).press('Escape')
    await cell(removedFocusRow, 'name').click()
    await page.keyboard.press('Shift+ArrowRight')
    await discard().press('Enter')
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'O Discard não removeu a linha selecionada')
    assert(await page.locator('.ag-cell-focus').count() === 0, 'O foco da linha removida ficou ativo em outra linha')
    await waitFor(async () => await page.locator('.sbwb-cell-selected').count() === 0, 'A seleção da linha removida ficou ativa em outra linha')

    await fresh()
    const temporaryRow = await addDraft()
    await page.getByRole('textbox', { name: 'Nome do usuário', exact: true }).press('Escape')
    const mountedName = page.getByRole('columnheader', { name: 'Nome' })
    const mountedSalary = page.getByRole('columnheader', { name: 'Salário mensal (R$)' })
    const resize = await mountedSalary.locator('.ag-header-cell-resize').boundingBox()
    assert(resize, 'Não foi possível redimensionar o Salário')
    await page.mouse.move(resize.x + resize.width / 2, resize.y + resize.height / 2)
    await page.mouse.down()
    await page.mouse.move(resize.x + resize.width / 2 + 18, resize.y + resize.height / 2, { steps: 6 })
    await page.mouse.up()
    const resizedWidth = (await mountedSalary.boundingBox()).width
    assert(resizedWidth > 180, 'O arraste não alterou a largura do Salário')
    await mountedName.click()
    await waitFor(async () => (await mountedName.getAttribute('aria-sort')) === 'ascending', 'A ordenação anterior ao Discard não foi aplicada')
    await page.keyboard.press('Control+Enter')
    await page.getByRole('textbox', { name: 'Valor do Filtro' }).fill('Ana Luísa Ferreira')
    await page.keyboard.press('Enter')
    await waitFor(async () => await page.locator('.ag-row[row-id]:visible').count() === 1, 'O filtro anterior ao Discard não foi aplicado')
    const mountedGrid = page.locator('.user-grid-host .sbwb-data-grid')
    await mountedGrid.evaluate((element) => element.setAttribute('data-test-mounted', 'true'))
    await cell('user-001', 'birthDate').dblclick()
    await page.getByRole('button', { name: 'Abrir calendário', exact: true }).click()
    assert(await page.locator('.user-date-editor__content').isVisible(), 'O popup anterior ao Discard não abriu')
    await discard().press('Enter')
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'Discard por teclado deixou a linha não salva')
    assert(await row(temporaryRow).count() === 0, 'A linha descartada continuou na grade')
    assert(await page.locator('.user-date-editor__content').count() === 0, 'Discard deixou o popup aberto')
    assert(await mountedGrid.getAttribute('data-test-mounted') === 'true', 'Discard remontou a grade')
    assert(await mountedName.getAttribute('aria-sort') === 'ascending', 'Discard removeu a ordenação')
    assert(await page.locator('.ag-row[row-id]:visible').count() === 1, 'Discard removeu o filtro')
    assertNear((await mountedSalary.boundingBox()).width, resizedWidth, 'Discard perdeu a largura redimensionada')

    await fresh()
    const nameHeader = page.getByRole('columnheader', { name: 'Nome' })
    await nameHeader.click()
    await page.keyboard.press('Enter')
    await waitFor(async () => (await nameHeader.getAttribute('aria-sort')) === 'descending', 'A ordenação reversa não foi aplicada')
    assert(await row('user-002').isVisible(), 'user-002 deveria permanecer visível após ordenar')
    await editTextAndSave('user-002', 'salary', 'Salário mensal em reais', '6.321,75')
    assert((await cellText('user-002', 'salary')).includes('6.321,75'), 'Salário de user-002 não foi atualizado')
    assert(!(await cellText('user-001', 'salary')).includes('6.321,75'), 'A ordenação roteou a edição para outro usuário')

    await fresh()
    await nameHeader.click()
    await page.keyboard.press('Control+Enter')
    const filterInput = page.getByRole('textbox', { name: 'Valor do Filtro' })
    const savedNameBeforeInvalid = await cellText('user-001', 'name')
    const savedSalaryBeforeInvalid = await cellText('user-002', 'salary')
    await filterInput.fill('zzzz')
    await page.keyboard.press('Enter')
    await waitFor(async () => (await page.locator('.ag-row[row-id]:visible').count()) === 0, 'O filtro zzzz não exibiu o estado vazio real')
    assert(await page.getByText('18 registros', { exact: true }).isVisible(), 'Filtrar não deveria alterar o contador de registros')
    const draftId = await addDraft()
    assert((await page.getByRole('columnheader', { name: 'Nome' }).getAttribute('aria-sort')) === 'none', 'Adicionar deveria limpar a ordenação')
    assert((await page.getByRole('textbox', { name: 'Valor do Filtro' }).count()) === 0, 'Adicionar deveria limpar o filtro')
    assert(await row(draftId).isVisible(), 'A nova linha filtrada não foi revelada')
    assert((await cellText('user-001', 'name')).startsWith(savedNameBeforeInvalid), 'A inserção filtrada alterou o Nome seed')
    assert((await cellText('user-002', 'salary')).startsWith(savedSalaryBeforeInvalid), 'A inserção filtrada alterou o Salário seed')
    assert((await page.getByRole('status').allTextContents()).join(' ').includes('Filtros e ordenação foram limpos'), 'A inserção filtrada não anunciou o reset de visualização')
    await page.getByRole('textbox', { name: 'Nome do usuário', exact: true }).press('Escape')
    await clickSave('inserção filtrada')
    const errorSummary = page.locator('[aria-label="Resumo dos erros"]')
    await waitFor(() => errorSummary.isVisible(), 'Save inválido não revelou o resumo')
    const focused = await page.evaluate(() => ({
      rowId: document.activeElement?.closest('.ag-row')?.getAttribute('row-id'),
      columnId: document.activeElement?.closest('.ag-cell')?.getAttribute('col-id'),
    }))
    assert(focused.rowId === draftId && focused.columnId === 'name', 'Save inválido não focou a primeira célula inválida')
    assert((await errorSummary.textContent()).includes('Salário mensal'), 'Resumo acessível não identificou o campo inválido')
    assert((await cellText('user-001', 'name')).startsWith(savedNameBeforeInvalid), 'Save inválido alterou o baseline de Nome existente')
    assert((await cellText('user-002', 'salary')).startsWith(savedSalaryBeforeInvalid), 'Save inválido alterou o baseline de Salário existente')
    await clickDiscard('inserção filtrada inválida')
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'Discard não removeu a linha inválida')
    assert((await cellText('user-001', 'name')).startsWith(savedNameBeforeInvalid), 'Discard perdeu o Nome salvo antes do erro')
    assert((await cellText('user-002', 'salary')).startsWith(savedSalaryBeforeInvalid), 'Discard perdeu o Salário salvo antes do erro')
    await cell('user-001', 'name').click()
    await page.keyboard.press('Control+Z')
    await page.waitForTimeout(150)
    assert(await page.getByText('18 registros', { exact: true }).isVisible(), 'Ctrl+Z reintroduziu uma linha descartada')

    await fresh()
    const namedDraftId = await addDraft()
    const namedDraftEditor = page.locator('input[aria-label="Nome do usuário"]')
    await namedDraftEditor.fill('Primeiro rascunho')
    await namedDraftEditor.press('Enter')
    await waitFor(async () => !(await namedDraftEditor.isVisible()), 'O nome do primeiro rascunho não foi finalizado')
    await waitFor(async () => (await cellText(namedDraftId, 'name')).includes('Primeiro rascunho'), 'O nome do primeiro rascunho não foi publicado')
    const normalEntrySummary = page.locator('[aria-label="Resumo dos erros"]')
    if (await normalEntrySummary.count() > 0) {
      const normalEntryText = (await normalEntrySummary.textContent()) ?? ''
      assert(!normalEntryText.includes('Data de nascimento') && !normalEntryText.includes('Salário mensal'), 'A entrada de Nome exibiu erros intocados')
    }
    const untouchedDraftId = await addDraft(20)
    assert(untouchedDraftId !== namedDraftId, 'Os dois rascunhos deveriam ter IDs distintos')
    if (await normalEntrySummary.count() > 0) {
      const untouchedSummaryText = (await normalEntrySummary.textContent()) ?? ''
      assert(!untouchedSummaryText.includes('Data de nascimento') && !untouchedSummaryText.includes('Salário mensal'), 'Editar outra linha exibiu erros do rascunho intocado')
    }
    await page.getByRole('textbox', { name: 'Nome do usuário', exact: true }).press('Escape')
    await clickSave('dois rascunhos')
    await waitFor(() => normalEntrySummary.isVisible(), 'Save não revelou os erros completos dos rascunhos')
    const savedSummaryText = (await normalEntrySummary.textContent()) ?? ''
    assert(savedSummaryText.includes('Data de nascimento') && savedSummaryText.includes('Salário mensal'), 'Save não revelou os erros intocados')
    await clickDiscard('dois rascunhos')
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'Discard não removeu os rascunhos de validação')

    await fresh()
    const rejectedDraftId = await addDraft()
    await page.locator('input[aria-label="Nome do usuário"]').press('Escape')
    const combinedSummary = page.locator('[aria-label="Resumo dos erros"]')
    await clickSave('linha vazia antes da edição de data')
    await waitFor(() => combinedSummary.isVisible(), 'Save inicial não revelou os erros da linha vazia')
    await cell(rejectedDraftId, 'birthDate').dblclick()
    const rejectedDraftDate = page.locator('input[aria-label="Data de nascimento"]')
    await rejectedDraftDate.fill('31/02/1990')
    await rejectedDraftDate.press('Enter')
    await waitFor(() => describes(rejectedDraftDate, 'não existe'), 'A data inválida não expôs a descrição específica do editor')
    assert(await describes(rejectedDraftDate, 'Informe uma data de nascimento válida.'), 'A data inválida perdeu a descrição do valor aceito')
    await rejectedDraftDate.press('Tab')
    await page.keyboard.press('Tab')
    assert(await rejectedDraftDate.inputValue() === '31/02/1990', 'Tab descartou o rascunho de data inválida')
    await cell(rejectedDraftId, 'salary').click()
    assert(await rejectedDraftDate.inputValue() === '31/02/1990', 'Clicar fora descartou a data inválida')
    assert(await rejectedDraftDate.evaluate((input) => getComputedStyle(input).outlineStyle === 'none'), 'O input de data ainda tem um contorno próprio sobre o editor da grade')
    await clickSave('rascunho de data inválida com linha vazia')
    await waitFor(() => page.getByText('A edição não foi aplicada. Verifique o valor informado.', { exact: true }).isVisible(), 'Save rejeitado não reteve o feedback da edição')
    assert(await rejectedDraftDate.inputValue() === '31/02/1990', 'Save rejeitado descartou o rascunho')
    assert(await combinedSummary.isVisible(), 'Save rejeitado removeu o resumo existente')
    assert(!(await save().isDisabled()), 'Save rejeitado manteve a planilha ocupada')
    await clickDiscard('rascunho de data inválida com linha vazia')
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'Discard não preservou o baseline após Save rejeitado')

    await fresh()
    const blankDraftA = await addDraft()
    await page.getByRole('textbox', { name: 'Nome do usuário', exact: true }).press('Escape')
    const blankDraftB = await addDraft(20)
    assert(blankDraftA !== blankDraftB, 'Os rascunhos vazios deveriam ter IDs de domínio distintos')
    await page.getByRole('textbox', { name: 'Nome do usuário', exact: true }).press('Escape')
    await clickSave('rascunhos vazios')
    const duplicateSummary = page.locator('[aria-label="Resumo dos erros"]')
    await waitFor(() => duplicateSummary.isVisible(), 'Save de dois rascunhos vazios não revelou o resumo')
    const duplicateItems = duplicateSummary.locator('li')
    const duplicateItemTexts = await duplicateItems.allTextContents()
    assert(duplicateItemTexts.some((text) => text.includes('Novo usuário (linha 19)')), 'O primeiro rascunho vazio não recebeu identificador de linha')
    assert(duplicateItemTexts.some((text) => text.includes('Novo usuário (linha 20)')), 'O segundo rascunho vazio não recebeu identificador de linha')
    const duplicateItemIds = await duplicateItems.evaluateAll((items) => items.map((item) => item.id))
    assert(new Set(duplicateItemIds).size === duplicateItemIds.length, 'Itens de erro dos rascunhos receberam IDs duplicados')
    const firstInvalidName = cell(blankDraftA, 'name')
    assert(await firstInvalidName.getAttribute('aria-invalid') === 'true', 'A primeira célula inválida não expôs aria-invalid=true')
    assert(await describes(firstInvalidName, 'Nome é obrigatório.'), 'A primeira célula inválida perdeu a mensagem')
    await firstInvalidName.click()
    const invalidCueStyle = await firstInvalidName.evaluate((element) => ({
      shadow: getComputedStyle(element).boxShadow,
      afterContent: getComputedStyle(element, '::after').content,
    }))
    assert(!invalidCueStyle.shadow.includes('220, 38, 38') && invalidCueStyle.afterContent === 'none', 'Uma célula inválida ainda desenha a linha vermelha inferior do aplicativo')
    assert(await firstInvalidName.locator('.sbwb-cell-validation-indicator').isVisible(), 'A célula inválida perdeu o indicador da biblioteca')
    const firstInvalidDate = cell(blankDraftA, 'birthDate')
    await firstInvalidDate.click()
    assert(await firstInvalidDate.getAttribute('aria-invalid') === 'true', 'A célula inválida subsequente não expôs aria-invalid=true')
    assert(await describes(firstInvalidDate, 'Informe uma data de nascimento válida.'), 'A célula de data inválida perdeu a mensagem')
    const errorCountBeforeCorrection = await duplicateItems.count()
    const consoleErrorsBeforeCorrection = consoleErrors.length
    await firstInvalidName.dblclick()
    const invalidNameEditor = page.locator('input[aria-label="Nome do usuário"]')
    await waitFor(async () => await invalidNameEditor.isVisible(), 'Editor de Nome inválido não abriu')
    await waitFor(async () => (await firstInvalidName.getAttribute('aria-invalid')) === 'true', 'A célula inválida perdeu aria-invalid ao abrir o editor')
    assert(await describes(firstInvalidName, 'Nome é obrigatório.'), 'A célula inválida perdeu sua descrição em edição')
    assert(await invalidNameEditor.getAttribute('aria-invalid') === 'true', 'O editor de Nome inválido não expôs aria-invalid=true')
    assert(await describes(invalidNameEditor, 'Nome é obrigatório.'), 'O editor de Nome inválido perdeu a descrição aceita')
    await invalidNameEditor.fill('Rascunho corrigido')
    await invalidNameEditor.press('Enter')
    await waitFor(async () => !(await invalidNameEditor.isVisible()), 'A correção do Nome inválido não finalizou o editor')
    await waitFor(async () => (await cellText(blankDraftA, 'name')).includes('Rascunho corrigido'), 'A correção do Nome inválido não foi publicada')
    await waitFor(async () => (await firstInvalidName.getAttribute('aria-invalid')) !== 'true', 'A correção não limpou aria-invalid da célula')
    assert((await firstInvalidName.getAttribute('aria-describedby')) === null, 'A correção deixou aria-describedby obsoleto')
    assert(await duplicateItems.count() === errorCountBeforeCorrection - 1, 'A correção não removeu apenas o erro resolvido')
    const correctedSummaryText = (await duplicateSummary.textContent()) ?? ''
    assert(!correctedSummaryText.includes('Rascunho corrigido · Nome'), 'O erro de Nome corrigido permaneceu no resumo')
    assert(correctedSummaryText.includes('Rascunho corrigido · Data de nascimento'), 'A correção removeu erros não relacionados da primeira linha')
    assert(correctedSummaryText.includes('Novo usuário (linha 20) · Nome'), 'A correção removeu o erro de Nome da segunda linha')
    assert(consoleErrors.length === consoleErrorsBeforeCorrection, 'A correção de um rascunho gerou erro de console')
    await clickDiscard('rascunhos vazios')
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'Discard não removeu os rascunhos duplicados')

    await fresh()
    const equalDraftA = await addDraft()
    await page.getByRole('textbox', { name: 'Nome do usuário', exact: true }).press('Escape')
    const equalDraftB = await addDraft(20)
    await page.getByRole('textbox', { name: 'Nome do usuário', exact: true }).press('Escape')
    await editText(equalDraftA, 'name', 'Nome do usuário', 'Nomes iguais')
    await editText(equalDraftB, 'name', 'Nome do usuário', 'Nomes iguais')
    await clickSave('rascunhos com nomes iguais')
    const equalSummary = page.locator('[aria-label="Resumo dos erros"]')
    await waitFor(() => equalSummary.isVisible(), 'Save de nomes iguais não revelou o resumo')
    const equalTexts = await equalSummary.locator('li').allTextContents()
    assert(equalTexts.some((text) => text.includes('Nomes iguais (linha 19)')), 'O primeiro nome igual não recebeu rótulo de linha')
    assert(equalTexts.some((text) => text.includes('Nomes iguais (linha 20)')), 'O segundo nome igual não recebeu rótulo de linha')
    const equalIds = await equalSummary.locator('li').evaluateAll((items) => items.map((item) => item.id))
    assert(new Set(equalIds).size === equalIds.length, 'Nomes iguais geraram IDs de erro duplicados')
    await clickDiscard('rascunhos com nomes iguais')
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'Discard não removeu os rascunhos com nomes iguais')

    await fresh()
    const copySourceA = cell('user-003', 'name')
    const copySourceB = cell('user-004', 'name')
    await copySourceA.click()
    await page.keyboard.down('Shift')
    await copySourceB.click()
    await page.keyboard.up('Shift')
    await page.keyboard.press('Control+C')
    const copiedRange = await page.evaluate(() => navigator.clipboard.readText())
    assert(copiedRange.includes('Conceição Nascimento') && copiedRange.includes('Vinícius Araújo'), 'Ctrl+C não copiou o intervalo selecionado')
    const copyDestinationA = cell('user-005', 'name')
    const copyDestinationB = cell('user-006', 'name')
    await copyDestinationA.click()
    await page.keyboard.down('Shift')
    await copyDestinationB.click()
    await page.keyboard.up('Shift')
    await page.keyboard.press('Control+V')
    await waitFor(async () => (await cellText('user-005', 'name')).includes('Conceição Nascimento'), 'Paste não publicou o primeiro intervalo copiado')
    assert((await cellText('user-006', 'name')).includes('Vinícius Araújo'), 'Paste não publicou o segundo intervalo copiado')
    assert(await page.getByText('18 registros', { exact: true }).isVisible(), 'Copy/paste alterou a quantidade de linhas')

    await fresh()
    const salaryA = cell('user-003', 'salary')
    const salaryB = cell('user-004', 'salary')
    const originalB = await cellText('user-004', 'salary')
    await salaryA.click()
    await page.keyboard.down('Shift')
    await salaryB.click()
    await page.keyboard.up('Shift')
    await page.evaluate(() => navigator.clipboard.writeText('1.234,56\nabc'))
    await page.keyboard.press('Control+V')
    await waitFor(async () => (await cellText('user-003', 'salary')).includes('1.234,56'), 'Paste não aceitou o salário brasileiro')
    assert((await cellText('user-004', 'salary')).startsWith(originalB), 'Paste inválido alterou o destino rejeitado')
    assert((await page.getByRole('status').allTextContents()).join(' ').includes('Algumas células'), 'Paste misto não anunciou a rejeição')
    await salaryA.click()
    await page.evaluate(() => navigator.clipboard.writeText('2.222,22'))
    await page.keyboard.press('Control+V')
    await waitFor(async () => (await cellText('user-003', 'salary')).includes('2.222,22'), 'Paste válido após rejeição não publicou o salário')
    await waitFor(() => page.getByRole('status').allTextContents().then((texts) => texts.join(' ').includes('Operação aplicada nesta sessão.')), 'Paste válido não substituiu o feedback de rejeição')

    await fresh()
    const fillSource = cell('user-003', 'role')
    await fillSource.click()
    const handle = page.locator('[data-sbwb-handle="fill"]')
    const handleBox = await handle.boundingBox()
    const fillTarget = cell('user-004', 'role')
    const targetBox = await fillTarget.boundingBox()
    assert(handleBox !== null && targetBox !== null, 'Fill handle não foi renderizado')
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 6 })
    await page.mouse.up()
    await waitFor(async () => (await cellText('user-004', 'role')).includes('Visualizador'), 'Fill handle não copiou a célula')
    await waitFor(() => page.getByRole('status').allTextContents().then((texts) => texts.join(' ').includes('Operação aplicada nesta sessão.')), 'Fill válido não anunciou sucesso')

    const deleteCell = cell('user-003', 'salary')
    await deleteCell.click()
    await page.keyboard.press('Delete')
    await waitFor(async () => !(await cellText('user-003', 'salary')).includes('R$'), 'Delete não limpou o salário')
    await page.keyboard.press('Control+Z')
    await waitFor(async () => (await cellText('user-003', 'salary')).includes('3.750,00'), 'Undo não restaurou o salário')
    await page.keyboard.press('Control+Y')
    await waitFor(async () => !(await cellText('user-003', 'salary')).includes('R$'), 'Redo não refez o Delete')
    await editText('user-003', 'salary', 'Salário mensal em reais', '0')
    assert((await cellText('user-003', 'salary')).includes('0,00'), 'Zero deveria permanecer distinto de salário nulo')

    await fresh()
    await editRoleWithKeyboard('user-003')
    assert((await cellText('user-003', 'role')).includes('Editor'), 'Perfil não respondeu ao teclado')
    await cell('user-001', 'role').dblclick()
    const unchangedRoleEditor = page.locator('button[role="combobox"][aria-label="Perfil"]')
    await page.getByRole('option', { name: 'Administrador' }).click()
    await waitFor(async () => !(await unchangedRoleEditor.isVisible()), 'Escolher o perfil já selecionado não encerrou a edição')
    assert((await cellText('user-001', 'role')).includes('Administrador'), 'Escolher o perfil já selecionado alterou o valor')

    await cell('user-001', 'role').dblclick()
    const selectedRole = page.getByRole('option', { name: 'Administrador', exact: true })
    await selectedRole.press('Space')
    await waitFor(async () => !(await unchangedRoleEditor.isVisible()), 'Espaço na opção selecionada não encerrou o editor de Perfil')
    assert((await cellText('user-001', 'role')).includes('Administrador'), 'Espaço na opção selecionada alterou o Perfil')
    await cell('user-003', 'role').click()
    await page.keyboard.press('Control+Z')
    await waitFor(async () => (await cellText('user-003', 'role')).includes('Visualizador'), 'Selecionar o Perfil inalterado criou uma etapa de Undo')


    await fresh()
    const mouseRoleCell = cell('user-003', 'role')
    await mouseRoleCell.dblclick()
    const mouseRoleEditor = page.locator('button[role="combobox"][aria-label="Perfil"]')
    await assertEditorFitsCell('perfil', mouseRoleCell, mouseRoleEditor)
    const roleEditorMetrics = await page.evaluate(() => {
      const cell = document.querySelector('.ag-row[row-id="user-003"] [col-id="role"]')
      const root = document.querySelector('.user-role-editor')
      const trigger = document.querySelector('.user-role-editor .app-select__trigger')
      return [cell, root, trigger].map((element) => element?.getBoundingClientRect().toJSON() ?? null)
    })
    assert(roleEditorMetrics.every((box) => box !== null), 'O editor de Perfil não permitiu medir raiz e gatilho')
    assertNear(roleEditorMetrics[1].height, roleEditorMetrics[0].height - 4, 'A raiz de Perfil deveria preencher a altura útil da célula')
    assertNear(roleEditorMetrics[2].height, roleEditorMetrics[1].height, 'O gatilho de Perfil deveria preencher a raiz')
    const roleEditorStyle = await page.evaluate(() => {
      const trigger = document.querySelector('.user-role-editor .app-select__trigger')
      if (trigger === null) return null
      const style = getComputedStyle(trigger)
      return {
        fontSize: style.fontSize,
        paddingLeft: style.paddingLeft,
        paddingRight: style.paddingRight,
      }
    })
    assert(roleEditorStyle !== null, 'O gatilho de Perfil não permitiu medir densidade tipográfica')
    assert(roleEditorStyle.fontSize === '14px', 'O gatilho de Perfil deveria usar fonte de 14px')
    assert(roleEditorStyle.paddingLeft === '16px' && roleEditorStyle.paddingRight === '16px', 'O gatilho de Perfil deveria usar 16px de respiro horizontal')
    await assertPopupFitsViewport('popup de perfil', page.locator('.user-role-editor__content'))
    await page.getByRole('option', { name: 'Administrador' }).click()
    await waitFor(async () => (await cellText('user-003', 'role')).includes('Administrador'), 'A seleção de perfil por mouse não publicou na linha estável')
    assert((await cellText('user-004', 'role')).includes('Editor'), 'A seleção de perfil por mouse alterou outra linha')
    const roleFocus = await page.evaluate(() => ({
      rowId: document.activeElement?.closest('.ag-row')?.getAttribute('row-id'),
      columnId: document.activeElement?.closest('.ag-cell')?.getAttribute('col-id'),
    }))
    assert(roleFocus.rowId === 'user-003' && roleFocus.columnId === 'role', 'Commit de perfil não devolveu o foco à célula estável')

    await fresh()
    const tabRoleCell = cell('user-003', 'role')
    const tabRoleBefore = await cellText('user-003', 'role')
    await tabRoleCell.dblclick()
    const tabRoleOption = page.locator('.user-role-editor__content [role="option"]').first()
    await tabRoleOption.focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Tab')
    await waitFor(async () => (await page.locator('.user-role-editor__content').count()) === 0, 'Tab no popup de Perfil não fechou o editor')
    const tabRoleFocus = await page.evaluate(() => ({
      rowId: document.activeElement?.closest('.ag-row')?.getAttribute('row-id'),
      columnId: document.activeElement?.closest('.ag-cell')?.getAttribute('col-id'),
    }))
    assert((await cellText('user-003', 'role')).startsWith(tabRoleBefore), 'Tab no popup de Perfil confirmou uma opção apenas destacada')
    assert(tabRoleFocus.rowId === 'user-003' && tabRoleFocus.columnId === 'birthDate', 'Tab no popup de Perfil não navegou para a próxima célula')

    await tabRoleCell.dblclick()
    const reverseRoleOption = page.locator('.user-role-editor__content [role="option"]').first()
    await reverseRoleOption.focus()
    await page.keyboard.press('Shift+Tab')
    await waitFor(async () => (await page.locator('.user-role-editor__content').count()) === 0, 'Shift+Tab no popup de Perfil não fechou o editor')
    const reverseRoleFocus = await page.evaluate(() => ({
      rowId: document.activeElement?.closest('.ag-row')?.getAttribute('row-id'),
      columnId: document.activeElement?.closest('.ag-cell')?.getAttribute('col-id'),
    }))
    assert(reverseRoleFocus.rowId === 'user-003' && reverseRoleFocus.columnId === 'name', 'Shift+Tab no popup de Perfil não navegou para a célula anterior')

    await tabRoleCell.dblclick()
    const escapeRoleOption = page.locator('.user-role-editor__content [role="option"]').first()
    await escapeRoleOption.focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await waitFor(async () => (await page.locator('.user-role-editor__content').count()) === 0, 'Escape no popup de Perfil não fechou o editor')
    assert((await cellText('user-003', 'role')).startsWith(tabRoleBefore), 'Escape confirmou uma opção de Perfil apenas destacada')

    await cell('user-001', 'birthDate').click()
    await page.waitForTimeout(100)
    await page.keyboard.type('1')
    const firstCharacterDate = page.locator('input[aria-label="Data de nascimento"]')
    await waitFor(async () => (await firstCharacterDate.inputValue()) === '1', 'A primeira tecla não chegou ao editor de data')
    await page.keyboard.type('5021990')
    await waitFor(async () => (await firstCharacterDate.inputValue()) === '15/02/1990', 'A sequência iniciada pelo eventKey perdeu ou duplicou o primeiro dígito')
    await firstCharacterDate.press('Enter')
    await waitFor(async () => (await cellText('user-001', 'birthDate')).includes('15/02/1990'), 'A edição iniciada pelo primeiro caractere não publicou a data completa')

    await fresh()
    const escapeDateCell = cell('user-003', 'birthDate')
    await escapeDateCell.dblclick()
    const escapeDateInput = page.locator('input[aria-label="Data de nascimento"]')
    await escapeDateInput.press('Control+A')
    await page.keyboard.type('15021990')
    await escapeDateInput.press('Escape')
    await waitFor(async () => !(await escapeDateInput.isVisible()), 'Escape não cancelou o editor de data com rascunho válido')
    await waitFor(async () => (await cellText('user-003', 'birthDate')).includes('08/12/1979'), 'Escape publicou uma data válida que deveria ser cancelada')
    const escapeFocus = await page.evaluate(() => ({
      rowId: document.activeElement?.closest('.ag-row')?.getAttribute('row-id'),
      columnId: document.activeElement?.closest('.ag-cell')?.getAttribute('col-id'),
    }))
    assert(escapeFocus.rowId === 'user-003' && escapeFocus.columnId === 'birthDate', 'Escape não devolveu o foco à célula de data cancelada')

    await escapeDateCell.dblclick()
    const popupEscapeInput = page.locator('input[aria-label="Data de nascimento"]')
    await page.getByRole('button', { name: 'Abrir calendário' }).click()
    await waitFor(() => page.locator('[role=dialog]').isVisible(), 'O popup de data não abriu antes do Escape')
    await page.keyboard.press('Escape')
    await waitFor(async () => !(await popupEscapeInput.isVisible()), 'Escape no popup não cancelou o editor de data')
    assert((await cellText('user-003', 'birthDate')).includes('08/12/1979'), 'Escape no popup publicou uma data não escolhida')
    const popupEscapeFocus = await page.evaluate(() => ({
      rowId: document.activeElement?.closest('.ag-row')?.getAttribute('row-id'),
      columnId: document.activeElement?.closest('.ag-cell')?.getAttribute('col-id'),
    }))
    assert(popupEscapeFocus.rowId === 'user-003' && popupEscapeFocus.columnId === 'birthDate', 'Escape no popup não devolveu o foco à célula de data')

    await cell('user-003', 'birthDate').dblclick()
    const sequentialDate = page.locator('input[aria-label="Data de nascimento"]')
    await waitFor(async () => await sequentialDate.isVisible() && await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Data de nascimento'), 'O editor sequencial de data não ficou pronto para receber teclado')
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())))
    await sequentialDate.press('Control+A')
    await page.keyboard.type('29022000')
    await waitFor(async () => (await sequentialDate.inputValue()) === '29/02/2000', 'A máscara de data não acompanhou a digitação sequencial')
    await sequentialDate.press('Enter')
    await waitFor(async () => !(await sequentialDate.isVisible()), 'A data sequencial não foi finalizada')
    await waitFor(async () => (await cellText('user-003', 'birthDate')).includes('29/02/2000'), 'Data não respondeu ao teclado')

    await fresh()
    const tabDateCell = cell('user-003', 'birthDate')
    await tabDateCell.dblclick()
    const tabDateInput = page.locator('input[aria-label="Data de nascimento"]')
    await tabDateInput.press('Control+A')
    await page.keyboard.type('15021990')
    await waitFor(async () => (await tabDateInput.inputValue()) === '15/02/1990', 'A máscara não expôs o valor mais recente antes do Tab')
    await tabDateInput.press('Tab')
    await waitFor(async () => !(await tabDateInput.isVisible()), 'Tab não finalizou a edição de data')
    await waitFor(async () => (await cellText('user-003', 'birthDate')).includes('15/02/1990'), 'Tab não publicou o rascunho de data mais recente')
    const tabFocus = await page.evaluate(() => ({
      rowId: document.activeElement?.closest('.ag-row')?.getAttribute('row-id'),
      columnId: document.activeElement?.closest('.ag-cell')?.getAttribute('col-id'),
    }))
    assert(tabFocus.rowId === 'user-003' && tabFocus.columnId === 'salary', 'Tab não devolveu o foco à próxima célula da mesma linha')
    const tabSalaryInput = page.getByRole('textbox', { name: 'Salário mensal em reais', exact: true })
    await waitFor(() => tabSalaryInput.isVisible(), 'Tab após editar a data não abriu o próximo editor')
    assert(await tabSalaryInput.evaluate((input) => document.activeElement === input), 'Tab após editar a data não focou o editor de salário')


    await fresh()
    const bulkSource = cell('user-003', 'birthDate')
    const bulkTarget = cell('user-004', 'birthDate')
    await bulkSource.click()
    await page.keyboard.down('Shift')
    await bulkTarget.click()
    await page.keyboard.up('Shift')
    await waitFor(() => page.getByRole('status').allTextContents().then((texts) => texts.join(' ').includes('2 células selecionadas')), 'Ctrl+Enter não manteve o intervalo de datas selecionado')
    await page.keyboard.press('F2')
    const bulkDateInput = page.locator('input[aria-label="Data de nascimento"]')
    await bulkDateInput.press('Control+A')
    await page.keyboard.type('15021990')
    await waitFor(async () => (await bulkDateInput.inputValue()) === '15/02/1990', 'Ctrl+Enter não recebeu o rascunho bruto mais recente')
    await bulkDateInput.press('Control+Enter')
    await waitFor(async () => !(await bulkDateInput.isVisible()), 'Ctrl+Enter não finalizou o editor de data ativo')
    await waitFor(async () => (await cellText('user-003', 'birthDate')).includes('15/02/1990'), 'Ctrl+Enter não publicou o rascunho na primeira célula selecionada')
    await waitFor(async () => (await cellText('user-004', 'birthDate')).includes('15/02/1990'), 'Ctrl+Enter não aplicou o rascunho registrado à segunda célula selecionada')

    await fresh()
    await cell('user-001', 'birthDate').dblclick()
    const maxDateInput = page.locator('input[aria-label="Data de nascimento"]')
    await page.getByRole('button', { name: 'Abrir calendário' }).click()
    const maxCalendar = page.locator('.user-date-editor__content')
    const maxNavigation = await page.evaluate(() => {
      const now = new Date()
      const tomorrow = new Date(now)
      tomorrow.setDate(now.getDate() + 1)
      const format = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      return {
        year: now.getFullYear(),
        month: now.getMonth(),
        tomorrowMonth: tomorrow.getMonth(),
        tomorrowLabel: format.format(tomorrow),
      }
    })
    await maxCalendar.getByRole('combobox', { name: 'Selecionar ano' }).selectOption(String(maxNavigation.year))
    await maxCalendar.getByRole('combobox', { name: 'Selecionar mês' }).selectOption(String(maxNavigation.month))
    const todayButton = maxCalendar.locator('[data-today="true"] button')
    assert(await todayButton.count() === 1, 'O calendário não expôs o dia atual pela API pública de modificadores')
    assert((await todayButton.getAttribute('aria-label'))?.startsWith('Hoje, ') === true, 'O nome acessível do dia atual não foi localizado em português')
    const nextMonth = maxCalendar.getByRole('button', { name: 'Próximo mês' })
    const tomorrowButton = maxCalendar.locator(`button[aria-label="${maxNavigation.tomorrowLabel}"]`)
    if (maxNavigation.tomorrowMonth === maxNavigation.month) {
      assert(await tomorrowButton.isDisabled(), 'A data posterior a hoje não foi desabilitada pelo maxDate da feature')
    } else {
      assert(await tomorrowButton.count() === 0, 'O calendário exibiu um botão de amanhã fora do mês corrente')
    }
    assert(await maxDateInput.inputValue() === '14/03/1988', 'Navegar até o mês limite alterou a data armazenada')
    assert(await nextMonth.isDisabled(), 'A navegação para um mês além do maxDate não foi bloqueada')
    await maxDateInput.press('Escape')
    await waitFor(async () => !(await maxDateInput.isVisible()), 'Escape não fechou o calendário no limite maxDate')

    await fresh()
    await cell('user-003', 'birthDate').dblclick()
    const calendarDate = page.locator('input[aria-label="Data de nascimento"]')
    await calendarDate.press('Control+A')
    await page.keyboard.type('29022000')
    await waitFor(async () => (await calendarDate.inputValue()) === '29/02/2000', 'A preparação do calendário não manteve a data de referência')
    await assertEditorFitsCell('data', cell('user-003', 'birthDate'), page.locator('.app-datepicker__group'))
    const dateEditorMetrics = await page.evaluate(() => {
      const cell = document.querySelector('.ag-row[row-id="user-003"] [col-id="birthDate"]')
      const root = document.querySelector('.user-date-editor-root')
      const group = document.querySelector('.user-date-editor-root .app-datepicker__group')
      const input = document.querySelector('.user-date-editor-root .user-date-editor')
      const button = document.querySelector('.user-date-editor-root .app-datepicker__group button')
      return [cell, root, group, input, button].map((element) => element?.getBoundingClientRect().toJSON() ?? null)
    })
    assert(dateEditorMetrics.every((box) => box !== null), 'O editor de data não permitiu medir raiz e controles')
    assertNear(dateEditorMetrics[1].height, dateEditorMetrics[0].height - 4, 'A raiz de data deveria preencher a altura útil da célula')
    assertNear(dateEditorMetrics[2].height, dateEditorMetrics[1].height, 'O grupo de data deveria preencher a raiz')
    assertNear(dateEditorMetrics[3].height, dateEditorMetrics[2].height, 'O input de data deveria acompanhar a altura do grupo')
    const dateEditorStyle = await page.evaluate(() => {
      const group = document.querySelector('.user-date-editor-root .app-datepicker__group')
      const input = document.querySelector('.user-date-editor-root .user-date-editor')
      const button = document.querySelector('.user-date-editor-root .app-datepicker__group button')
      if (group === null || input === null || button === null) return null
      const groupBox = group.getBoundingClientRect()
      const inputBox = input.getBoundingClientRect()
      const buttonBox = button.getBoundingClientRect()
      return {
        inputFontSize: getComputedStyle(input).fontSize,
        inputShadow: getComputedStyle(input).boxShadow,
        groupShadow: getComputedStyle(group).boxShadow,
        groupBox: groupBox.toJSON(),
        inputBox: inputBox.toJSON(),
        buttonBox: buttonBox.toJSON(),
      }
    })
    assert(dateEditorStyle !== null, 'O editor de data não permitiu medir foco e densidade')
    assert(dateEditorStyle.inputFontSize === '14px', 'O input de data deveria acompanhar a fonte do editor nativo')
    assert(dateEditorStyle.inputShadow === 'none' && dateEditorStyle.groupShadow === 'none', 'O editor de data não deveria duplicar o anel de foco interno')
    assertNear(dateEditorStyle.buttonBox.width, 20, 'O botão de calendário deveria manter o tamanho compacto')
    assertNear(dateEditorStyle.buttonBox.height, 20, 'O botão de calendário deveria manter o tamanho compacto')
    assertNear(
      dateEditorStyle.buttonBox.y + dateEditorStyle.buttonBox.height / 2,
      dateEditorStyle.groupBox.y + dateEditorStyle.groupBox.height / 2,
      'O botão de calendário deveria ficar centralizado no grupo',
    )
    assertNear(
      dateEditorStyle.buttonBox.y + dateEditorStyle.buttonBox.height / 2,
      dateEditorStyle.inputBox.y + dateEditorStyle.inputBox.height / 2,
      'O botão de calendário deveria ficar centralizado no input',
    )
    assert(dateEditorStyle.inputBox.width >= 100, 'O input de data deveria manter espaço para DD/MM/AAAA na largura útil')
    await page.getByRole('button', { name: 'Abrir calendário' }).click()
    await assertPopupFitsViewport('popup de data desktop', page.locator('.user-date-editor__content'))
    await page.getByRole('button', { name: /^segunda-feira, 14 de fevereiro de 2000/ }).click()
    await waitFor(async () => !(await calendarDate.isVisible()), 'A seleção de calendário não finalizou a data')
    assert((await cellText('user-003', 'birthDate')).includes('14/02/2000'), 'A seleção de calendário não publicou o dia escolhido')
    const calendarFocus = await page.evaluate(() => ({
      rowId: document.activeElement?.closest('.ag-row')?.getAttribute('row-id'),
      columnId: document.activeElement?.closest('.ag-cell')?.getAttribute('col-id'),
    }))
    assert(calendarFocus.rowId === 'user-003' && calendarFocus.columnId === 'birthDate', 'Commit de calendário não devolveu o foco à célula de data')

    await fresh()
    await cell('user-003', 'birthDate').dblclick()
    const dateEditor = page.locator('input[aria-label="Data de nascimento"]')
    await dateEditor.fill('31/02/2000')
    await dateEditor.press('Enter')
    assert(await describes(dateEditor, 'não existe'), 'Erro de data não teve descrição acessível')
    await dateEditor.press('Escape')

    await fresh()
    await editText('user-001', 'name', 'Nome do usuário', 'Edição aceita antes de cancelar')
    await cell('user-003', 'birthDate').dblclick()
    const composingDate = page.getByRole('textbox', { name: 'Data de nascimento', exact: true })
    await composingDate.evaluate((input) => input.setAttribute('data-test-composing', 'true'))
    await composingDate.press('Control+A')
    const dateCdp = await page.context().newCDPSession(page)
    try {
      await dateCdp.send('Input.imeSetComposition', { text: '15', selectionStart: 2, selectionEnd: 2 })
      assert(await composingDate.getAttribute('data-test-composing') === 'true', 'A composição de data remontou o input')
      await save().click()
      await waitFor(() => button('Novo usuário').isDisabled(), 'Save não aguardou a composição de data')
      await composingDate.press('Escape')
      await waitFor(() => page.getByText('A edição foi cancelada.', { exact: true }).isVisible(), 'Escape não liberou o Save que aguardava composição')
    } finally {
      await dateCdp.detach()
    }
    assert((await cellText('user-001', 'name')).startsWith('Edição aceita antes de cancelar'), 'Cancelar a composição descartou uma edição aceita')
    await clickDiscard('Save cancelado durante composição')
    assert((await cellText('user-001', 'name')).startsWith('Ana Luísa Ferreira'), 'O Save cancelado avançou o baseline')

    await fresh()
    const rejectedDateCell = cell('user-003', 'birthDate')
    const rejectedDateBefore = await cellText('user-003', 'birthDate')
    await rejectedDateCell.dblclick()
    const rejectedDateEditor = page.locator('input[aria-label="Data de nascimento"]')
    await rejectedDateEditor.fill('31/02/1990')
    await waitFor(async () => !(await save().isDisabled()), 'Uma data inválida em edição deveria habilitar Salvar para permitir feedback')
    await clickSave('data inválida em edição')
    await waitFor(() => page.getByText('A edição não foi aplicada. Verifique o valor informado.', { exact: true }).isVisible(), 'Save de data inválida deveria anunciar a rejeição da edição')
    assert(!(await page.getByRole('status').allTextContents()).some((text) => text.includes('Alterações salvas nesta sessão')), 'Save de data inválida não poderia anunciar sucesso')
    assert(!(await save().isDisabled()), 'A rejeição da data deixou o Save ocupado')
    assert(await rejectedDateEditor.inputValue() === '31/02/1990', 'A rejeição removeu o rascunho em edição')
    await button('Novo usuário').click()
    assert(await page.getByText('18 registros', { exact: true }).isVisible(), 'Adicionar publicou após a rejeição do editor')
    assert(await rejectedDateEditor.inputValue() === '31/02/1990', 'Adicionar descartou o rascunho rejeitado')

    await rejectedDateEditor.press('Escape')
    assert((await cellText('user-003', 'birthDate')).startsWith(rejectedDateBefore), 'A data inválida substituiu o valor aceito')
    await rejectedDateCell.dblclick()
    await rejectedDateEditor.fill('31/02/1990')
    await rejectedDateEditor.press('Enter')

    const correctedDateEditor = rejectedDateEditor
    await correctedDateEditor.fill('15/02/1990')
    await correctedDateEditor.press('Enter')
    await waitFor(async () => (await cellText('user-003', 'birthDate')).includes('15/02/1990'), 'A correção válida não foi publicada após a rejeição')
    assert(!(await page.getByRole('status').allTextContents()).some((text) => text.includes('Alterações salvas nesta sessão')), 'Corrigir a data repetiu o Save automaticamente')
    await clickSave('correção de data válida')
    await waitFor(() => page.getByText('Alterações salvas nesta sessão', { exact: true }).isVisible(), 'A correção válida não poderia ser bloqueada pela rejeição anterior')

    await fresh()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(200)
    await assertGridFitsCard('narrow')
    const narrow = await page.evaluate(() => ({
      documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      gridOverflow: [...document.querySelectorAll('.ag-body-horizontal-scroll-viewport')].some((node) => node.scrollWidth > node.clientWidth),
    }))
    assert(!narrow.documentOverflow, 'A página estreita tem overflow horizontal global')
    assert(narrow.gridOverflow, 'A grade estreita perdeu sua rolagem horizontal')
    await cell('user-001', 'birthDate').dblclick()
    const narrowDateInput = page.locator('input[aria-label="Data de nascimento"]')
    await assertEditorFitsCell('data estreita', cell('user-001', 'birthDate'), page.locator('.app-datepicker__group'))
    await page.getByRole('button', { name: 'Abrir calendário' }).click()
    await page.waitForTimeout(800)
    const narrowPopupBox = await page.locator('.user-date-editor__content').boundingBox()
    const narrowCardBox = await page.locator('.user-card').boundingBox()
    assert(narrowPopupBox !== null && narrowCardBox !== null, 'Popup estreito não permitiu medir viewport e card')
    await assertPopupFitsViewport('popup de data estreito', page.locator('.user-date-editor__content'))
    assert(narrowPopupBox.x >= 0 && narrowPopupBox.x + narrowPopupBox.width <= 391, 'Popup estreito excedeu o viewport de 390px')
    assert(narrowPopupBox.x + narrowPopupBox.width > narrowCardBox.x + narrowCardBox.width, 'Popup estreito não escapou do clipping do card')
    await page.screenshot({ path: '/tmp/users-date-popup-mobile-settled.png' })
    await narrowDateInput.press('Escape')
    await waitFor(async () => !(await narrowDateInput.isVisible()), 'Escape não fechou o popup estreito')
    assert(await button('Descartar').isVisible() && await button('Salvar alterações').isVisible(), 'As ações do rodapé deveriam permanecer visíveis no viewport estreito')
    const narrowFooter = await page.evaluate(() => [...document.querySelectorAll('.users-footer span, .users-footer kbd, .users-footer button')]
      .filter((element) => (element.textContent ?? '').trim().length > 0)
      .map((element) => ({ text: element.textContent?.trim(), width: element.getBoundingClientRect().width, fontSize: Number.parseFloat(getComputedStyle(element).fontSize) })))
    assert(narrowFooter.every((item) => item.width > 0 && item.fontSize >= 12), 'Os rótulos e atalhos do rodapé estreito deveriam permanecer legíveis')
    const narrowColors = await page.evaluate(() => {
      const body = getComputedStyle(document.body)
      const card = document.querySelector('.user-card')
      const cardStyle = card === null ? null : getComputedStyle(card)
      const saveButton = document.querySelector('.users-footer-actions button:last-child')
      const saveStyle = saveButton === null ? null : getComputedStyle(saveButton)
      return {
        bodyBackground: body.backgroundColor,
        cardBorder: cardStyle?.borderTopColor ?? '',
        saveBackground: saveStyle?.backgroundColor ?? '',
      }
    })
    assert(narrowColors.bodyBackground !== 'rgba(0, 0, 0, 0)' && narrowColors.cardBorder !== '', 'A tela estreita deveria expor cores semânticas do DS')
    await page.screenshot({ path: '/tmp/cadastro-usuarios-narrow.png', fullPage: true })
    await button('Novo usuário').click()
    await waitFor(() => page.getByText('19 registros', { exact: true }).isVisible(), 'O cenário de erro estreito não adicionou a linha')
    assert(await page.locator('.users-pending-indicator').count() === 0, 'No viewport estreito, não deveria existir indicador visual pendente')
    assert(await describes(save(), 'Há alterações não salvas.'), 'No viewport estreito, a pendência deveria permanecer acessível por descrição')
    await page.getByRole('textbox', { name: 'Nome do usuário', exact: true }).press('Escape')
    await clickSave('estado de erro estreito')
    await waitFor(() => page.locator('[aria-label="Resumo dos erros"]').isVisible(), 'O cenário de erro estreito não revelou o Alert')
    const narrowErrorMetrics = await page.evaluate(() => {
      const alert = document.querySelector('[aria-label="Resumo dos erros"]')?.getBoundingClientRect()
      const card = document.querySelector('.user-card')?.getBoundingClientRect()
      const feedback = document.querySelector('.users-session-copy [role="status"]')
      const items = [...document.querySelectorAll('[aria-label="Resumo dos erros"] li')]
      const probe = document.createElement('span')
      probe.style.color = 'var(--color-red-600)'
      document.body.append(probe)
      const metrics = {
        alert,
        card,
        feedbackColor: feedback === null ? '' : getComputedStyle(feedback).color,
        errorTokenColor: getComputedStyle(probe).color,
        errorToken: getComputedStyle(document.documentElement).getPropertyValue('--color-red-600').trim(),
        errorItems: items.map((item) => ({
          fontSize: getComputedStyle(item).fontSize,
          listStyleType: getComputedStyle(item).listStyleType,
          width: item.getBoundingClientRect().width,
          height: item.getBoundingClientRect().height,
        })),
        footerBottom: document.querySelector('.users-footer')?.getBoundingClientRect().bottom ?? 0,
        documentHeight: document.documentElement.scrollHeight,
        documentWidth: document.documentElement.scrollWidth,
        footerDocumentBottom: (document.querySelector('.users-footer')?.getBoundingClientRect().bottom ?? 0) + window.scrollY,
        bottomGap: document.documentElement.scrollHeight - ((document.querySelector('.users-footer')?.getBoundingClientRect().bottom ?? 0) + window.scrollY),
      }
      probe.remove()
      return metrics
    })
    assert(narrowErrorMetrics.alert !== undefined && narrowErrorMetrics.card !== undefined, 'O cenário de erro estreito não permitiu medir Alert e card')
    assert(narrowErrorMetrics.alert.left >= narrowErrorMetrics.card.left - 1 && narrowErrorMetrics.alert.right <= narrowErrorMetrics.card.right + 1, 'O Alert estreito excedeu os limites horizontais do card')
    assert(narrowErrorMetrics.errorItems.length > 0 && narrowErrorMetrics.errorItems.every((item) => item.fontSize === '12px' && item.listStyleType === 'disc'), 'Os itens do resumo deveriam usar 12px e bullets disc visíveis')
    assert(narrowErrorMetrics.footerBottom <= narrowErrorMetrics.documentHeight, 'O rodapé não poderia ser cortado após expandir o resumo de erros')
    assert(narrowErrorMetrics.bottomGap >= 30, 'O gutter inferior mobile deveria permanecer após expandir o resumo de erros')
    assert(narrowErrorMetrics.documentWidth === 390, 'O erro estreito não deveria criar overflow horizontal global')
    assert(narrowErrorMetrics.errorToken.length > 0 && narrowErrorMetrics.feedbackColor === narrowErrorMetrics.errorTokenColor, 'O feedback de erro não usou a cor semântica real do DS')
    await page.screenshot({ path: '/tmp/cadastro-usuarios-error.png', fullPage: true })
    await clickDiscard('estado de erro estreito')
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'O cenário de erro estreito não restaurou as linhas')

    await page.setViewportSize({ width: 1440, height: 1000 })
    await exerciseGridIsolation()
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('http://127.0.0.1:5187/')
    await waitFor(() => page.getByText('18 registros', { exact: true }).isVisible(), 'Reload não restaurou os dados seed')
    assert(await cellText('user-001', 'name').then((text) => text.includes('Ana Luísa Ferreira')), 'Reload não restaurou o seed')
    const finalStorage = await page.evaluate(() => JSON.stringify({
      local: Object.fromEntries(Object.entries(localStorage)),
      session: Object.fromEntries(Object.entries(sessionStorage)),
    }))
    assert(finalStorage === initialStorage, 'A aplicação escreveu em browser storage')
    assert(externalRequests.length === 0, `A aplicação realizou requests externos: ${externalRequests.join(', ')}`)
    assert(consoleErrors.length === 0, `O navegador registrou erros: ${consoleErrors.join(' | ')}`)
    await page.screenshot({ path: '/tmp/cadastro-usuarios-desktop.png', fullPage: true })
    console.log('Cadastro de Usuários browser regression: PASS')
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error))
  }

  if (failures.length > 0) throw new Error(failures.join('\n'))
  return { ok: true, screenshots: ['/tmp/cadastro-usuarios-desktop.png', '/tmp/cadastro-usuarios-narrow.png', '/tmp/cadastro-usuarios-error.png'] }
}
