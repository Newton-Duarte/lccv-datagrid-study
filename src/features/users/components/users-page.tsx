import { useCallback } from 'react'
import type { ReactElement } from 'react'
import { UserGrid } from './user-grid.tsx'
import { UsersErrorSummary } from './users-error-summary.tsx'
import { UsersFooter } from './users-footer.tsx'
import { UsersHeader } from './users-header.tsx'
import { useUsersForm } from '../hooks/use-users-form.ts'

export function UsersPage(): ReactElement {
  const controller = useUsersForm()
  const register = controller.controls?.registerEditorAction
  const addRef = useCallback((button: HTMLButtonElement | null) => {
    if (button !== null) return register?.(button, 'complete')
  }, [register])
  const saveRef = useCallback((button: HTMLButtonElement | null) => {
    if (button !== null) return register?.(button, 'complete')
  }, [register])
  const discardRef = useCallback((button: HTMLButtonElement | null) => {
    // Hold the editor through pointer-down. The button's click cancels it.
    if (button !== null) return register?.(button, 'complete')
  }, [register])

  return (
    <main className="sw:container user-page">
      <section className="user-card" aria-label="Cadastro de usuários">
        <UsersHeader
          count={controller.users.length}
          onAdd={controller.addUser}
          disabled={controller.busy || controller.controls === null}
          addRef={addRef}
        />
        <UsersErrorSummary errors={controller.errors} />
        <UserGrid
          form={controller.form}
          dataVersion={controller.dataVersion}
          getCellValidation={controller.getCellValidation}
          onRowsCommitted={controller.onRowsCommitted}
          onReady={controller.onReady}
          onFeedback={controller.onFeedback}
        />
        <UsersFooter
          isDirty={controller.isDirty}
          hasPendingWork={controller.hasPendingWork}
          busy={controller.busy}
          feedback={controller.feedback}
          onSave={controller.save}
          onDiscard={controller.discard}
          saveRef={saveRef}
          discardRef={discardRef}
        />
      </section>
    </main>
  )
}
