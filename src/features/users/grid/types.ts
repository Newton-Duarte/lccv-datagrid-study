import type { UseFormReturn } from 'react-hook-form'
import type { SpreadsheetBinding, SpreadsheetOptions } from 'sbwb-ds-v2-aggrid'
import type { UserField, UserRecord, UsersFormValues } from '../types.ts'

type UserSpreadsheet = SpreadsheetBinding<UserRecord>

export type UserGridControls = {
  editor: UserSpreadsheet['editor']
  finishEditing: UserSpreadsheet['controller']['finishEditing']
  cancelEditing: UserSpreadsheet['controller']['cancelEditing']
  registerEditorAction: UserSpreadsheet['registerEditorAction']
  synchronizeExternalData(resetView?: boolean): void
  revealNewRow(rowId: string): boolean
  focusFirstError(errors: readonly { rowId: string; field: UserField }[]): void
}

export type UserFeedback = {
  kind: 'info' | 'success' | 'warning' | 'error'
  message: string
}

export type UserGridProps = {
  form: UseFormReturn<UsersFormValues>
  dataVersion: { get(): number; set(version: number): void }
  getCellValidation: NonNullable<SpreadsheetOptions<UserRecord>['getCellValidation']>
  onRowsCommitted(): void
  onReady(controls: UserGridControls | null): void
  onFeedback(feedback: UserFeedback): void
}
