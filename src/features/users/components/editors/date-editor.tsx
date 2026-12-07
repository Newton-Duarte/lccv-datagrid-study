import { useGridCellEditor } from 'ag-grid-react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useSpreadsheetEditor } from 'sbwb-ds-v2-aggrid'
import { AppDatePicker } from '../../../../components/app-datepicker.tsx'
import { formatDateBR, getTodayIsoDate, parseDateInput } from '../../../../utils/date.ts'
import type { UserCellEditorProps } from '../../grid/editor-types.ts'

export function DateEditor(props: UserCellEditorProps): ReactElement {
  const initialValue = props.value ?? props.initialValue ?? ''
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pickerValue, setPickerValue] = useState(initialValue)
  const maxDate = getTodayIsoDate()
  const editor = useSpreadsheetEditor({
    address: { rowId: props.data.id, columnId: props.column.getColId() },
    registerEditor: props.registerEditor,
    initialDraft: formatDateBR(initialValue),
    prepare: (draft) => {
      const parsed = parseDateInput(draft)
      return parsed.ok && parsed.value > maxDate
        ? { ok: false, message: 'A data informada está depois do limite permitido.' }
        : parsed
    },
    close: () => props.api.stopEditing(true),
    cancel: () => {
      props.api.stopEditing(true)
      queueMicrotask(() => {
        if (document.activeElement === document.body && props.eGridCell.isConnected) {
          props.eGridCell.focus({ preventScroll: true })
        }
      })
    },
    focus: () => input.current?.focus({ preventScroll: true }),
    ownsTarget: (target) => target instanceof Node
      && (root.current?.contains(target) === true || content.current?.contains(target) === true),
  })

  const setDraft = editor.setDraft
  const seeded = useRef(false)
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true })
    if (!props.cellStartedEdit || props.eventKey?.length !== 1 || seeded.current) return
    seeded.current = true
    setDraft(props.eventKey)
  }, [props.cellStartedEdit, props.eventKey, setDraft])

  useGridCellEditor({
    getValidationErrors: editor.getValidationErrors,
    getValidationElement: (tooltip) => tooltip ? input.current : root.current,
  })

  return (
    <div ref={root} className="user-date-editor-root">
      <AppDatePicker
        ref={input}
        value={pickerValue}
        onValueChange={setPickerValue}
        maxDate={maxDate}
        ariaLabel="Data de nascimento"
        density="cell"
        inputDraft={editor.draft}
        open={open}
        onOpenChange={setOpen}
        contentRef={content}
        onCalendarSelect={(value) => {
          setDraft(formatDateBR(value))
          void editor.finishEditing({ reason: 'popup' }).then((outcome) => {
            if (outcome.status === 'applied' || outcome.status === 'unchanged') {
              props.eGridCell.focus({ preventScroll: true })
            }
          }).catch(() => {
            // The Spreadsheet reports contract failures through onError.
          })
        }}
        iconTriggerProps={{
          onPointerDown: (event) => {
            event.preventDefault()
            event.stopPropagation()
          },
        }}
        inputProps={{
          className: 'user-date-editor',
          ...editor.getInputValidationProps(),
          onChange: (event) => setDraft(event.currentTarget.value, {
            isComposing: (event.nativeEvent as InputEvent).isComposing,
          }),
          onKeyDown: (event) => {
            if (event.key !== 'Tab' || event.defaultPrevented || event.nativeEvent.isComposing
              || event.ctrlKey || event.metaKey || event.altKey
              || editor.draft === formatDateBR(initialValue)) return
            // Tab can reach the calendar from a clean input. A changed input
            // completes the cell before moving to the next grid column.
            event.preventDefault()
            event.stopPropagation()
            const backwards = event.shiftKey
            void editor.finishEditing({ reason: 'tab' }).then((outcome) => {
              if ((outcome.status !== 'applied' && outcome.status !== 'unchanged')
                || props.api.isDestroyed() || props.api.getEditingCells().length > 0) return
              const moved = backwards ? props.api.tabToPreviousCell() : props.api.tabToNextCell()
              const next = moved ? props.api.getFocusedCell() : null
              if (next && !next.rowPinned) {
                props.api.startEditingCell({ rowIndex: next.rowIndex, colKey: next.column.getColId() })
              }
            }).catch(() => {
              // The Spreadsheet reports contract failures through onError.
            })
          },
          onCompositionStart: editor.compositionStart,
          onCompositionEnd: (event) => {
            if (event.data !== '') setDraft(event.currentTarget.value, { isComposing: false })
            editor.compositionEnd()
          },
        }}
        contentProps={{
          className: 'ag-custom-component-popup user-date-editor__content',
        }}
      />
      {editor.validationDescriptions.map(({ id, message }) => (
        <span key={id} id={id} className="sw:sr-only">{message}</span>
      ))}
    </div>
  )
}
