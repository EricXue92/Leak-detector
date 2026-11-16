import { App, Table, type TableProps } from 'antd'
import type { SorterResult } from 'antd/es/table/interface'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState, ErrorState } from './States'

export interface TableState {
  page: number
  pageSize: number
  /** API sort string: `field` or `-field`. */
  sort: string | undefined
  setPage: (page: number) => void
  /** Go back to page 1 — call whenever a filter changes. */
  resetPage: () => void
  /** Spread into the API query: `{ ...table.params, status }`. */
  params: { page: number; pageSize: number; sort?: string }
  /** Pass to <DataTable onChange>. */
  onChange: NonNullable<TableProps<never>['onChange']>
}

/** Paging and sorting state for a server-side table. */
export function useTableState(initial: { pageSize?: number; sort?: string } = {}): TableState {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(initial.pageSize ?? 20)
  const [sort, setSort] = useState(initial.sort)
  const onChange = useCallback<TableState['onChange']>((pagination, _filters, sorter) => {
    setPage(pagination.current ?? 1)
    setPageSize(pagination.pageSize ?? 20)
    const s = (Array.isArray(sorter) ? sorter[0] : sorter) as SorterResult<never> | undefined
    const field = s?.field ? (Array.isArray(s.field) ? s.field.join('.') : String(s.field)) : undefined
    setSort(s?.order && field ? (s.order === 'descend' ? `-${field}` : field) : undefined)
  }, [])
  return useMemo(
    () => ({ page, pageSize, sort, setPage, resetPage: () => setPage(1), params: { page, pageSize, ...(sort ? { sort } : {}) }, onChange }),
    [page, pageSize, sort, onChange],
  )
}

interface DataTableProps<T> extends Omit<TableProps<T>, 'dataSource' | 'pagination' | 'loading' | 'onChange'> {
  /** TanStack query returning a page `{ items, total }` (or a plain `{ items }`). */
  query: { data: { items: T[]; total?: number } | undefined; isPending: boolean; isFetching: boolean; isError: boolean; error: unknown; refetch: () => unknown }
  /** From useTableState(). Omit for a table without paging. */
  table?: TableState
  onRowClick?: (row: T) => void
  emptyTitle?: string
  emptyHint?: string
  /** True when filters are applied, to show "no results" instead of "nothing here yet". */
  filtered?: boolean
}

/**
 * Table wired to a list query: loading, empty and error states, server paging and sorting.
 *
 *   const table = useTableState({ sort: '-occurredAt' })
 *   const q = useQuery({ queryKey: ['alarms', table.params, filters], queryFn: … })
 *   <DataTable rowKey="id" columns={columns} query={q} table={table} onRowClick={open} />
 */
export function DataTable<T extends object>({ query, table, onRowClick, emptyTitle, emptyHint, filtered, ...rest }: DataTableProps<T>) {
  const { t } = useTranslation()
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  return (
    <Table<T>
      size="middle"
      scroll={{ x: 'max-content' }}
      {...rest}
      dataSource={query.data?.items ?? []}
      loading={query.isPending || (query.isFetching && !query.data)}
      onChange={table?.onChange as TableProps<T>['onChange']}
      onRow={onRowClick ? (row) => ({ onClick: () => onRowClick(row), className: 'row-clickable' }) : rest.onRow}
      locale={{
        emptyText: query.isPending ? ' ' : <EmptyState compact title={filtered ? t('messages.noResults') : emptyTitle} hint={filtered ? t('messages.noResultsHint') : emptyHint} />,
      }}
      pagination={
        table
          ? {
              current: table.page,
              pageSize: table.pageSize,
              total: query.data?.total ?? 0,
              showSizeChanger: true,
              pageSizeOptions: [10, 20, 50, 100],
              showTotal: (total, [from, to]) => t('table.range', { from, to, total }),
              style: { padding: '0 16px' },
            }
          : false
      }
    />
  )
}

/** Confirmation dialog for destructive actions: `confirmDelete(name, () => mutate())`. */
export function useConfirmDelete() {
  const { modal } = App.useApp()
  const { t } = useTranslation()
  return useCallback(
    (name: string, onOk: () => Promise<unknown> | void) =>
      modal.confirm({
        title: t('messages.confirmDeleteTitle', { name }),
        content: t('messages.confirmDeleteBody'),
        okText: t('actions.delete'),
        okButtonProps: { danger: true },
        cancelText: t('actions.cancel'),
        onOk,
      }),
    [modal, t],
  )
}
