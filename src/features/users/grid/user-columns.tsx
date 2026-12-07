import type { ColDef } from 'ag-grid-community'
import {
  SpreadsheetNumberEditor,
  SpreadsheetTextEditor,
} from 'sbwb-ds-v2-aggrid'
import { BRL_FORMAT } from '../../../utils/currency.ts'
import { formatDateBR } from '../../../utils/date.ts'
import { DateEditor } from '../components/editors/date-editor.tsx'
import { RoleEditor } from '../components/editors/role-editor.tsx'
import type { UserRecord } from '../types.ts'

export function createUserColumns(): ColDef<UserRecord>[] {
  return [
    {
      field: 'name',
      colId: 'name',
      headerName: 'Nome',
      editable: true,
      flex: 1,
      minWidth: 260,
      cellEditor: SpreadsheetTextEditor<UserRecord>,
      cellEditorParams: { inputAriaLabel: 'Nome do usuário' },
    },
    {
      field: 'role',
      colId: 'role',
      headerName: 'Perfil',
      editable: true,
      width: 190,
      minWidth: 160,
      maxWidth: 220,
      cellEditor: RoleEditor,
      cellEditorParams: { inputAriaLabel: 'Perfil' },
    },
    {
      field: 'birthDate',
      colId: 'birthDate',
      headerName: 'Data de nascimento',
      editable: true,
      width: 170,
      minWidth: 150,
      maxWidth: 190,
      cellEditor: DateEditor,
      cellEditorParams: { inputAriaLabel: 'Data de nascimento' },
      valueFormatter: ({ value }) => formatDateBR(typeof value === 'string' ? value : ''),
    },
    {
      field: 'salary',
      colId: 'salary',
      headerName: 'Salário mensal (R$)',
      editable: true,
      width: 180,
      minWidth: 160,
      maxWidth: 210,
      type: 'numericColumn',
      cellDataType: 'number',
      cellEditor: SpreadsheetNumberEditor<UserRecord>,
      cellEditorParams: { inputAriaLabel: 'Salário mensal em reais' },
      valueFormatter: ({ value }) => typeof value === 'number' && Number.isFinite(value) ? BRL_FORMAT.format(value) : '',
      cellClass: ['user-editor-cell', 'ag-right-aligned-cell'],
    },
  ] as ColDef<UserRecord>[]
}
