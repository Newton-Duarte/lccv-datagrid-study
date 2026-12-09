import { AG_GRID_LOCALE_PT_BR } from '@ag-grid-community/locale'
import type { GridApi, GridReadyEvent } from 'ag-grid-community'
import { createImmutableDataAdapter, useSpreadsheet } from 'sbwb-ds-v2-aggrid'
import type { DataAcknowledgment, OperationResult } from 'sbwb-ds-v2-aggrid'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { USER_FIELDS } from '../constants.ts'
import { createUserColumns } from '../grid/user-columns.tsx'
import type { UserGridControls, UserGridProps } from '../grid/types.ts'
import { USER_BINDINGS } from '../grid/user-bindings.ts'
import type { UserField, UserRecord } from '../types.ts'
import { cloneUserRows } from '../utils/user-record.ts'

export function useUserSpreadsheet({
  form, dataVersion, getCellValidation, onReady, onFeedback, onRowsCommitted,
}: UserGridProps) {
  const users = useWatch({ control: form.control, name: 'users' })
  const apiRef = useRef<GridApi<UserRecord> | null>(null)
  const pendingRevealRef = useRef<string | null>(null)
  const pendingFocusRef = useRef<{ rowId: string; columnId: UserField } | null>(null)
  const [acknowledgment, setAcknowledgment] = useState<DataAcknowledgment>()
  const [showDraftError, setShowDraftError] = useState(false)
  const [data] = useState(() => createImmutableDataAdapter<UserRecord>({
    getSnapshot: () => ({ version: dataVersion.get(), rows: cloneUserRows(form.getValues('users')) }),
    getRowId: (row) => row.id,
    bindings: USER_BINDINGS,
    publish: (next, ack) => {
      const current = form.getValues('users')
      const currentById = new Map(current.map((row, index) => [row.id, { row, index }]))
      for (const row of next.rows) {
        const entry = currentById.get(row.id)
        if (entry === undefined) continue
        for (const field of USER_FIELDS) {
          if (Object.is(entry.row[field], row[field])) continue
          form.setValue(`users.${entry.index}.${field}`, row[field], {
            shouldDirty: true, shouldTouch: true, shouldValidate: false,
          })
        }
      }
      dataVersion.set(next.version)
      setAcknowledgment(ack)
      queueMicrotask(onRowsCommitted)
    },
  }))

  const tryRevealOrFocus = useCallback(() => {
    const api = apiRef.current
    if (api === null) return

    const pendingFocus = pendingFocusRef.current
    if (pendingFocus !== null) {
      const node = api.getRowNode(pendingFocus.rowId)
      if (node?.rowIndex != null) {
        pendingFocusRef.current = null
        api.ensureNodeVisible(node, 'middle')
        api.ensureColumnVisible(pendingFocus.columnId)
        api.setFocusedCell(node.rowIndex, pendingFocus.columnId)
      }
    }

    const rowId = pendingRevealRef.current
    if (rowId === null) return
    const node = api.getRowNode(rowId)
    if (node?.rowIndex == null) return
    pendingRevealRef.current = null
    api.ensureNodeVisible(node, 'middle')
    api.ensureColumnVisible('name')
    api.setFocusedCell(node.rowIndex, 'name')
    // Let the model update finish before asking the grid to open the editor.
    requestAnimationFrame(() => {
      const currentNode = api.getRowNode(rowId)
      if (api.isDestroyed() || currentNode?.rowIndex == null
        || !form.getValues('users').some((user) => user.id === rowId)) return
      api.startEditingCell({ rowIndex: currentNode.rowIndex, colKey: 'name' })
    })
  }, [form])

  const revealNewRow = useCallback((rowId: string) => {
    const api = apiRef.current
    pendingRevealRef.current = rowId
    if (api === null) return false
    const hasFilter = Object.keys(api.getFilterModel()).length > 0
    const hasSort = api.getColumnState().some((column) => column.sort != null)
    if (hasFilter) api.setFilterModel(null)
    if (hasSort) api.applyColumnState({ defaultState: { sort: null } })
    tryRevealOrFocus()
    return hasFilter || hasSort
  }, [tryRevealOrFocus])

  const focusFirstError = useCallback((errors: readonly { rowId: string; field: UserField }[]) => {
    const first = errors[0]
    if (first === undefined) return
    pendingFocusRef.current = { rowId: first.rowId, columnId: first.field }
    const api = apiRef.current
    if (api?.getRowNode(first.rowId)?.rowIndex == null) api?.setFilterModel(null)
    tryRevealOrFocus()
  }, [tryRevealOrFocus])

  const [columns] = useState(createUserColumns)
  const gridDefaults = useMemo(() => ({
    getRowId: ({ data }: { data: UserRecord }) => data.id,
    defaultColDef: {
      minWidth: 140,
      sortable: true,
      filter: true,
      resizable: true,
      cellClass: 'user-editor-cell',
    },
    localeText: AG_GRID_LOCALE_PT_BR,
    onGridReady: (event: GridReadyEvent<UserRecord>) => {
      apiRef.current = event.api
      tryRevealOrFocus()
    },
    onModelUpdated: tryRevealOrFocus,
  }), [tryRevealOrFocus])
  const rowData = useMemo(() => cloneUserRows(users), [users])
  const gridProps = useMemo(() => ({
    ...gridDefaults, rowData, columnDefs: columns, readOnlyEdit: true,
  }), [columns, gridDefaults, rowData])

  const handleResult = useCallback((result: OperationResult) => {
    if (result.rejected.length === 0) {
      if (result.changes.length > 0) onFeedback({ kind: 'success', message: 'Operação aplicada nesta sessão.' })
      return
    }
    onFeedback({
      kind: result.changes.length > 0 ? 'warning' : 'error',
      message: result.changes.length > 0
        ? 'Algumas células não foram atualizadas. Verifique os dados informados.'
        : result.rejected[0]?.message ?? 'Não foi possível atualizar as células selecionadas.',
    })
  }, [onFeedback])

  const handleSpreadsheetError = useCallback(() => {
    onFeedback({
      kind: 'error',
      message: 'Não foi possível confirmar o resultado da operação. Confira os valores da planilha.',
    })
  }, [onFeedback])

  const { hostRef, gridProps: composedGridProps, controller, selection, editor, registerEditorAction } = useSpreadsheet({
    gridProps,
    data,
    bindings: USER_BINDINGS,
    acknowledgment,
    getCellValidation,
    editing: { retainInvalidDrafts: true },
    copySelectedRows: false,
    onResult: handleResult,
    onError: handleSpreadsheetError,
  })

  useEffect(() => {
    let frame: number | undefined
    let rejectedSession: string | undefined
    const unsubscribe = editor.subscribe(() => {
      const snapshot = editor.getSnapshot()
      if (snapshot.status === 'idle') {
        rejectedSession = undefined
        setShowDraftError(false)
        return
      }
      if (snapshot.lastAttempt?.status === 'rejected' && snapshot.lastAttempt.sessionId === snapshot.sessionId) {
        rejectedSession = snapshot.sessionId
      }
      setShowDraftError(snapshot.sessionId === rejectedSession)
      if (snapshot.sessionId !== rejectedSession || frame !== undefined || snapshot.isComposing) return

      // After a rejected completion, refresh the native border as the user corrects the draft.
      frame = requestAnimationFrame(() => {
        frame = undefined
        const current = editor.getSnapshot()
        const api = apiRef.current
        if (current.status === 'editing' && current.sessionId === rejectedSession
          && !current.isComposing && api !== null && !api.isDestroyed()) {
          api.validateEdit()
        }
      })
    })
    return () => {
      unsubscribe()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [editor])

  const synchronizeExternalData = useCallback((resetView = false) => {
    dataVersion.set(dataVersion.get() + 1)
    setAcknowledgment(undefined)
    if (resetView) {
      pendingFocusRef.current = null
      pendingRevealRef.current = null
      apiRef.current?.clearFocusedCell()
      selection.dispatch({ type: 'clear' })
    }
    controller.synchronize()
  }, [controller, dataVersion, selection])

  useEffect(() => {
    const controls: UserGridControls = {
      editor,
      finishEditing: controller.finishEditing,
      cancelEditing: controller.cancelEditing,
      registerEditorAction,
      synchronizeExternalData,
      revealNewRow,
      focusFirstError,
    }
    onReady(controls)
    return () => onReady(null)
  }, [controller, editor, focusFirstError, onReady, registerEditorAction, revealNewRow, synchronizeExternalData])

  return { hostRef, gridProps: composedGridProps, showDraftError }
}
