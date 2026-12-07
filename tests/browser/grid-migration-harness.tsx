/* eslint-disable react-refresh/only-export-components */
import { useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { ColDef, GridApi } from 'ag-grid-community'
import { createImmutableDataAdapter, DataGrid, useSpreadsheet } from 'sbwb-ds-v2-aggrid'
import type { ColumnBinding } from 'sbwb-ds-v2-aggrid'
import { App } from '../../src/app.tsx'
import '../../src/globals.css'
import 'sbwb-ds-v2-aggrid/styles/theme.css'

type Row = {
  id: string
  text: string
  nullable: string | null
  fragment: string
  custom: string
}

const getRowId = ({ data }: { data: Row }) => data.id
const fields = ['text', 'nullable', 'fragment', 'custom'] as const
const bindings: readonly ColumnBinding<Row>[] = fields.map((field) => ({
  columnId: field,
  read: (row) => row[field],
  write: (row, value) => ({ ...row, [field]: value }),
}))
const columns: ColDef<Row>[] = [
  { field: 'text', editable: true },
  { field: 'nullable', editable: true },
  { field: 'fragment', editable: true, cellRendererParams: { renderContent: () => <></> } },
  { field: 'custom', editable: true, cellRendererParams: { renderContent: () => <span /> } },
]

function EmptyCellGrid() {
  const api = useRef<GridApi<Row> | null>(null)
  const [rowData, setRowData] = useState<Row[]>([
    { id: 'empty', text: '', nullable: null, fragment: '', custom: '' },
    { id: 'target', text: 'destino', nullable: 'destino', fragment: 'destino', custom: 'destino' },
  ])
  const [data] = useState(() => {
    let current = { rows: rowData, version: 0 }
    return createImmutableDataAdapter<Row>({
      getSnapshot: () => current,
      getRowId: (row) => row.id,
      bindings,
      publish: (snapshot) => {
        current = { ...snapshot, rows: [...snapshot.rows] }
        setRowData(current.rows)
      },
    })
  })
  const gridProps = useMemo(() => ({
    rowData,
    columnDefs: columns,
    getRowId,
    onGridReady: ({ api: gridApi }: { api: GridApi<Row> }) => { api.current = gridApi },
  }), [rowData])
  const { hostRef, gridProps: composedGridProps } = useSpreadsheet({ gridProps, data, bindings })

  return (
    <section aria-label="Células vazias">
      <button type="button" onClick={() => {
        api.current?.getRowNode('empty')?.setRowHeight(70)
        api.current?.onRowHeightChanged()
      }}>Redimensionar linha</button>
      <div ref={hostRef} style={{ height: 220 }}>
        <DataGrid {...composedGridProps} />
      </div>
      <output aria-label="Dados da grade vazia">{JSON.stringify(rowData)}</output>
    </section>
  )
}

createRoot(document.getElementById('root')!).render(
  <>
    <EmptyCellGrid />
    <section aria-label="Primeira planilha" className="grid-migration-short"><App /></section>
    <section aria-label="Segunda planilha"><App /></section>
  </>,
)
