import { useGridCellEditor } from 'ag-grid-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useSpreadsheetEditor } from 'sbwb-ds-v2-aggrid'
import { AppSelect } from '../../../../components/app-select.tsx'
import { USER_ROLES } from '../../constants.ts'
import type { UserCellEditorProps } from '../../grid/editor-types.ts'
import { parseRole } from '../../grid/user-bindings.ts'

const roleOptions = USER_ROLES.map((role) => ({ value: role, label: role }))

export function RoleEditor(props: UserCellEditorProps): ReactElement {
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(true)
  const editor = useSpreadsheetEditor<string>({
    address: { rowId: props.data.id, columnId: props.column.getColId() },
    registerEditor: props.registerEditor,
    initialDraft: props.value ?? props.initialValue ?? '',
    prepare: parseRole,
    close: () => props.api.stopEditing(true),
    cancel: () => {
      props.api.stopEditing(true)
      queueMicrotask(() => {
        if (document.activeElement === document.body && props.eGridCell.isConnected) {
          props.eGridCell.focus({ preventScroll: true })
        }
      })
    },
    focus: () => trigger.current?.focus({ preventScroll: true }),
    ownsTarget: (target) => target instanceof Node
      && (root.current?.contains(target) === true || content.current?.contains(target) === true),
  })

  useGridCellEditor({
    getValidationErrors: editor.getValidationErrors,
    getValidationElement: (tooltip) => tooltip ? trigger.current : root.current,
  })

  const { setDraft, finishEditing } = editor
  const commit = useCallback((value: string) => {
    setDraft(value)
    void finishEditing({ reason: 'popup' }).then((outcome) => {
      if (outcome.status === 'applied' || outcome.status === 'unchanged') {
        props.eGridCell.focus({ preventScroll: true })
      }
    }).catch(() => {
      // The Spreadsheet reports contract failures through onError.
    })
  }, [finishEditing, props.eGridCell, setDraft])

  const getOptionValue = useCallback((target: EventTarget | null) => {
    const option = target instanceof Element && target.closest<HTMLElement>('[data-option-value]')
    if (!option || !content.current?.contains(option) || option.getAttribute('aria-disabled') === 'true') return
    return option.dataset.optionValue
  }, [])

  useEffect(() => {
    if (!open) return
    const selectHighlightedOption = (event: KeyboardEvent) => {
      if ((event.key !== 'Enter' && event.key !== ' ') || event.isComposing
        || event.ctrlKey || event.metaKey || event.altKey) return
      const value = getOptionValue(event.target)
      if (value === undefined || (event.key === ' ' && value !== editor.draft)) return
      // Enter must reach the option before the grid completes the old draft.
      // Space on the current option closes the listbox without a value-change event.
      event.preventDefault()
      event.stopPropagation()
      commit(value)
    }
    window.addEventListener('keydown', selectHighlightedOption, true)
    return () => window.removeEventListener('keydown', selectHighlightedOption, true)
  }, [commit, editor.draft, getOptionValue, open])

  return (
    <div ref={root} className="user-role-editor">
      <AppSelect
        ref={trigger}
        value={editor.draft}
        options={roleOptions}
        ariaLabel="Perfil"
        placeholder="Selecione um perfil"
        density="cell"
        open={open}
        onOpenChange={setOpen}
        contentRef={content}
        onValueChange={commit}
        triggerProps={editor.getInputValidationProps()}
        contentProps={{
          className: 'ag-custom-component-popup user-role-editor__content',
          onPointerUpCapture: (event) => {
            if (event.pointerType !== 'mouse' || event.button !== 0 || getOptionValue(event.target) !== editor.draft) return
            event.preventDefault()
            event.stopPropagation()
            commit(editor.draft)
          },
          onClickCapture: (event) => {
            if (getOptionValue(event.target) !== editor.draft) return
            event.preventDefault()
            event.stopPropagation()
            commit(editor.draft)
          },
        }}
      />
      {editor.validationDescriptions.map(({ id, message }) => (
        <span key={id} id={id} className="sw:sr-only">{message}</span>
      ))}
    </div>
  )
}
