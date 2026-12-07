import { zodResolver } from '@hookform/resolvers/zod'
import { useCallback, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useFieldArray, useForm, useFormState, useWatch } from 'react-hook-form'
import type { SpreadsheetEditorSnapshot } from 'sbwb-ds-v2-aggrid'
import { USER_FIELDS } from '../constants.ts'
import { createMockUsers } from '../data/mock-users.ts'
import { usersFormSchema } from '../schema.ts'
import type { UserGridControls, UserGridProps, UserFeedback } from '../grid/types.ts'
import type { UserField, UsersFormValues } from '../types.ts'
import { cloneUsers, createUserDraft } from '../utils/user-record.ts'
import { createUserValidator, getVisibleUserValidation } from '../utils/validation.ts'
import type { UserValidation } from '../utils/validation.ts'

const resolveUsers = zodResolver(usersFormSchema)
const emptyValidation: UserValidation = new Map()
const idleEditor: SpreadsheetEditorSnapshot = { status: 'idle', revision: 0, lastAttempt: null }
const getIdleEditor = () => idleEditor
const subscribeIdleEditor = () => () => {}

function hasPendingDraft(snapshot: SpreadsheetEditorSnapshot): boolean {
  return snapshot.status === 'editing' && snapshot.pendingChanges
}

const editRejected = 'A edição não foi aplicada. Verifique o valor informado.'
const editCancelled = 'A edição foi cancelada.'
const uncertainOperation = 'Não foi possível confirmar o resultado da operação. Confira os valores da planilha.'

export function useUsersForm() {
  const idPrefix = useId()
  const [initialValues] = useState<UsersFormValues>(() => ({ users: createMockUsers() }))
  const savedBaseline = useRef<UsersFormValues>(cloneUsers(initialValues))
  const [controls, setControls] = useState<UserGridControls | null>(null)
  const transitioning = useRef(false)
  const [dataVersion] = useState(() => {
    let version = 0
    return { get: () => version, set: (next: number) => { version = next } }
  })
  const [validator] = useState(() => createUserValidator(resolveUsers, dataVersion.get))
  const [validation, setValidation] = useState(emptyValidation)
  const [busy, setBusy] = useState(false)
  const [showAllErrors, setShowAllErrors] = useState(false)
  const [feedback, setFeedback] = useState<UserFeedback | null>({ kind: 'info', message: 'Pronto para editar.' })

  const form = useForm<UsersFormValues>({
    defaultValues: initialValues,
    shouldUnregister: false,
    resolver: resolveUsers,
  })
  const { append } = useFieldArray({ control: form.control, name: 'users', shouldUnregister: false })
  const users = useWatch({ control: form.control, name: 'users' })
  const { isDirty, touchedFields } = useFormState({ control: form.control })
  const store = controls?.editor
  const editor = useSyncExternalStore(store?.subscribe ?? subscribeIdleEditor, store?.getSnapshot ?? getIdleEditor)
  const hasPendingWork = isDirty || hasPendingDraft(editor)

  const visible = useMemo(() => getVisibleUserValidation(
    users, touchedFields, validation, showAllErrors, idPrefix,
  ), [users, touchedFields, validation, showAllErrors, idPrefix])

  const getCellValidation = useCallback<UserGridProps['getCellValidation']>(({ rowId, columnId }) => {
    if (!USER_FIELDS.includes(columnId as UserField)) return null
    return visible.cells.get(rowId)?.[columnId as UserField] ?? null
  }, [visible])

  const validate = useCallback(async (snapshot: UsersFormValues = cloneUsers(form.getValues())) => {
    const result = await validator.check(snapshot)
    if (result === null || !validator.isCurrent(result)) return null
    setValidation(result.checked)
    return result
  }, [form, validator])

  const onRowsCommitted = useCallback(() => {
    void validate().catch(() => setFeedback({ kind: 'error', message: 'Não foi possível validar a planilha.' }))
  }, [validate])

  const complete = useCallback(async (reason: 'api' | 'save') => {
    if (controls === null) return false
    const outcome = await controls.finishEditing({ reason })
    if (outcome.status === 'applied' || outcome.status === 'unchanged') return true
    setFeedback({ kind: 'error', message: outcome.status === 'rejected' ? editRejected : editCancelled })
    return false
  }, [controls])

  const addUser = useCallback(async () => {
    if (controls === null || transitioning.current) return
    transitioning.current = true
    setBusy(true)
    try {
      if (!await complete('api')) return
      const draft = createUserDraft()
      append(draft, { shouldFocus: false })
      controls.synchronizeExternalData()
      const viewWasReset = controls.revealNewRow(draft.id)
      setShowAllErrors(false)
      setFeedback({
        kind: 'success',
        message: viewWasReset
          ? 'Novo usuário adicionado. Filtros e ordenação foram limpos para revelar a nova linha.'
          : 'Novo usuário adicionado. Digite o nome para começar.',
      })
    } catch {
      setFeedback({ kind: 'error', message: uncertainOperation })
    } finally {
      transitioning.current = false
      setBusy(false)
    }
  }, [append, complete, controls])

  const save = useCallback(async () => {
    if (controls === null || transitioning.current
      || (!isDirty && !hasPendingDraft(controls.editor.getSnapshot()))) return
    transitioning.current = true
    setBusy(true)
    try {
      if (!await complete('save')) return
      const snapshot = cloneUsers(form.getValues())
      const result = await validate(snapshot)
      if (result === null || !validator.isCurrent(result)) {
        setFeedback({ kind: 'warning', message: 'A planilha mudou durante a validação. Revise as alterações antes de salvar.' })
        return
      }
      if (!result.valid) {
        setShowAllErrors(true)
        setFeedback({ kind: 'error', message: 'Corrija os campos destacados antes de salvar.' })
        controls.focusFirstError(getVisibleUserValidation(snapshot.users, {}, result.checked, true, idPrefix).errors)
        return
      }
      savedBaseline.current = cloneUsers(snapshot)
      form.resetDefaultValues(snapshot, { keepIsValid: true })
      setShowAllErrors(false)
      setFeedback({ kind: 'success', message: 'Alterações salvas nesta sessão' })
    } catch {
      setFeedback({ kind: 'error', message: uncertainOperation })
    } finally {
      transitioning.current = false
      setBusy(false)
    }
  }, [complete, controls, form, idPrefix, isDirty, validate, validator])

  const discard = useCallback(() => {
    if (controls === null || transitioning.current) return
    controls.cancelEditing()
    form.reset(cloneUsers(savedBaseline.current))
    controls.synchronizeExternalData(true)
    setValidation(emptyValidation)
    setShowAllErrors(false)
    setFeedback({ kind: 'info', message: 'Alterações descartadas' })
  }, [controls, form])

  return {
    form, dataVersion, users, errors: visible.errors, getCellValidation, onRowsCommitted,
    isDirty, hasPendingWork, busy, feedback, controls, addUser, save, discard,
    onReady: setControls, onFeedback: setFeedback,
  }
}
