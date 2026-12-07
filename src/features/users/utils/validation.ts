import type { FieldErrors, Resolver, UseFormReturn } from 'react-hook-form'
import type { SpreadsheetCellValidation } from 'sbwb-ds-v2-aggrid'
import { USER_FIELDS, USER_FIELD_LABELS } from '../constants.ts'
import type { UserField, UserRecord, UsersFormValues } from '../types.ts'

export type UserValidationError = {
  id: string
  rowId: string
  field: UserField
  text: string
}

export type UserValidation = ReadonlyMap<string, Partial<Record<UserField, SpreadsheetCellValidation>>>

export function createUserValidator(resolve: Resolver<UsersFormValues>, getVersion: () => number) {
  let latestRequest = 0
  const isCurrent = ({ version, request }: { version: number; request: number }): boolean =>
    getVersion() === version && latestRequest === request

  return {
    isCurrent,
    async check(snapshot: UsersFormValues) {
      const stamp = { version: getVersion(), request: ++latestRequest }
      try {
        // Own the checked values and errors together instead of reading the
        // shared RHF error state after an asynchronous trigger.
        const { errors } = await resolve(snapshot, undefined, { fields: {}, shouldUseNativeValidation: false })
        if (!isCurrent(stamp)) return null
        return {
          ...stamp,
          checked: captureUserValidation(snapshot.users, errors),
          valid: Object.keys(errors).length === 0,
        }
      } catch (error) {
        if (!isCurrent(stamp)) return null
        throw error
      }
    },
  }
}

export function isVisibleUserError(
  state: { error?: unknown; isTouched: boolean },
  showAllErrors: boolean,
): boolean {
  return state.error !== undefined && (showAllErrors || state.isTouched)
}

export function captureUserValidation(
  rows: readonly UserRecord[],
  errors: FieldErrors<UsersFormValues>,
): UserValidation {
  const validation = new Map<string, Partial<Record<UserField, SpreadsheetCellValidation>>>()
  rows.forEach((row, index) => {
    const cells: Partial<Record<UserField, SpreadsheetCellValidation>> = {}
    for (const field of USER_FIELDS) {
      const error = errors.users?.[index]?.[field]
      if (error !== undefined) {
        cells[field] = { acceptedValue: row[field], message: error.message ?? 'Valor inválido.' }
      }
    }
    validation.set(row.id, cells)
  })
  return validation
}

export function getVisibleUserValidation(
  rows: readonly UserRecord[],
  touched: UseFormReturn<UsersFormValues>['formState']['touchedFields'],
  validation: UserValidation,
  showAllErrors: boolean,
  idPrefix: string,
) {
  const errors: UserValidationError[] = []
  const cells = new Map<string, Partial<Record<UserField, SpreadsheetCellValidation>>>()
  const nameCounts = new Map<string, number>()
  for (const row of rows) {
    const name = row.name.trim()
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
  }

  rows.forEach((row, index) => {
    const checked = validation.get(row.id)
    if (checked === undefined) return
    const visible: Partial<Record<UserField, SpreadsheetCellValidation>> = {}
    const name = row.name.trim()
    const label = name || 'Novo usuário'
    const rowLabel = !name || (nameCounts.get(name) ?? 0) > 1
      ? `${label} (linha ${index + 1})`
      : label

    for (const field of USER_FIELDS) {
      const error = checked[field]
      if (error === undefined || !Object.is(error.acceptedValue, row[field])
        || !isVisibleUserError({ error, isTouched: touched.users?.[index]?.[field] === true }, showAllErrors)) continue
      visible[field] = error
      errors.push({
        id: `${idPrefix}-${row.id}-${field}`,
        rowId: row.id,
        field,
        text: `${rowLabel} · ${USER_FIELD_LABELS[field]}: ${error.message}`,
      })
    }
    cells.set(row.id, visible)
  })
  return { cells, errors }
}
