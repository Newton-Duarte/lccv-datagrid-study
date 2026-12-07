import { Save, Undo } from 'sbwb-icons'
import { Button, Text } from '@sbwb-design-system/ui-core'
import { useId } from 'react'
import type { ReactElement, Ref } from 'react'
import type { UserFeedback } from '../grid/types.ts'

export type UsersFooterProps = {
  isDirty: boolean
  hasPendingWork: boolean
  busy: boolean
  feedback: UserFeedback | null
  onSave(): Promise<void>
  onDiscard(): void
  saveRef: Ref<HTMLButtonElement>
  discardRef: Ref<HTMLButtonElement>
}

const feedbackClass = (kind: UserFeedback['kind'] | undefined): string => {
  if (kind === 'success') return 'sw:text-green-700'
  if (kind === 'warning') return 'sw:text-amber-700'
  if (kind === 'error') return 'sw:text-red-600'
  return 'sw:text-brand-default'
}

export function UsersFooter({
  isDirty,
  hasPendingWork,
  busy,
  feedback,
  onSave,
  onDiscard,
  saveRef,
  discardRef,
}: UsersFooterProps): ReactElement {
  const disabled = !hasPendingWork || busy
  const saveDescriptionId = useId()
  return (
    <footer className="users-footer">
      <div className="users-footer-main">
        <div className="users-keyboard-hints" aria-label="Atalhos da planilha">
          <span><kbd>F2</kbd> Editar</span>
          <span><kbd>Tab</kbd> Próxima célula</span>
          <span><kbd>Ctrl+C / V</kbd> Copiar e colar</span>
          <span><kbd>Ctrl+Z</kbd> Desfazer</span>
          <span><kbd>Ctrl+Y</kbd> Refazer</span>
        </div>
        <div className="users-session-copy">
          {feedback ? <Text variant="body-sm" colorScheme="default" className={feedbackClass(feedback.kind)} role="status" aria-live="polite" aria-atomic="true">{feedback.message}</Text> : null}
        </div>
      </div>
      <div className="users-footer-actions">
        <Button
          ref={discardRef}
          type="button"
          variant="outline"
          colorScheme="gray"
          disabled={disabled}
          onClick={onDiscard}
        >
          <Undo size={17} aria-hidden="true" />
          Descartar
        </Button>
        {isDirty ? <span id={saveDescriptionId} className="sw:sr-only">Há alterações não salvas.</span> : null}
        <Button
          ref={saveRef}
          type="button"
          disabled={disabled}
          onClick={() => void onSave()}
          aria-describedby={isDirty ? saveDescriptionId : undefined}
        >
          <Save size={17} aria-hidden="true" />
          Salvar alterações
        </Button>
      </div>
    </footer>
  )
}
