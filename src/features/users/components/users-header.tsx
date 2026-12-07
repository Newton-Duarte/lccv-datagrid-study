import { Add, Person } from 'sbwb-icons'
import { Badge, Button, Text } from '@sbwb-design-system/ui-core'
import type { ReactElement, Ref } from 'react'

export type UsersHeaderProps = {
  count: number
  onAdd(): Promise<void>
  disabled: boolean
  addRef: Ref<HTMLButtonElement>
}

export function UsersHeader({ count, onAdd, disabled, addRef }: UsersHeaderProps): ReactElement {
  return (
    <header className="users-header">
      <div className="users-title-group">
        <div className="users-title-icon" aria-hidden="true"><Person size={24} /></div>
        <div>
          <div className="users-title-line">
            <Text as="h1" variant="title-md" className="users-title sw:text-[20px] sw:font-semibold sw:leading-tight">Usuários</Text>
            <Badge variant="fill" colorScheme="gray" size="sm">{count} registros</Badge>
          </div>
          <Text variant="body-md" colorScheme="muted" className="users-subtitle sw:text-xs">Cadastre e atualize os dados diretamente nas células.</Text>
        </div>
      </div>
      <Button ref={addRef} type="button" disabled={disabled} onClick={() => void onAdd()}>
        <Add size={18} aria-hidden="true" />
        Novo usuário
      </Button>
    </header>
  )
}
