import type { ReactNode } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { LoadingState } from './LoadingState';

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  render: (row: T, index: number) => ReactNode;
  align?: 'left' | 'center' | 'right';
  width?: string;
  sortable?: boolean;
  sortDirection?: 'asc' | 'desc' | null;
  onSort?: () => void;
  className?: string;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  keyExtractor: (row: T, index: number) => string;
  dense?: boolean;
  loading?: boolean;
  loadingText?: string;
  emptyState?: ReactNode;
  footerRow?: ReactNode;
  pagination?: ReactNode;
  onRowClick?: (row: T) => void;
  id?: string;
  className?: string;
}

/**
 * Reusable Clinical Precision DataTable with dense/standard row modes, sorting, subtotal footer, and pagination slot.
 */
export function DataTable<T>({
  columns,
  data,
  keyExtractor,
  dense = false,
  loading = false,
  loadingText,
  emptyState,
  footerRow,
  pagination,
  onRowClick,
  id,
  className = '',
}: DataTableProps<T>) {
  if (loading) {
    return <LoadingState variant="skeleton" rows={5} label={loadingText} />;
  }

  if (data.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  return (
    <div className={`ui-data-table-wrap ${className}`}>
      <div className="ui-data-table-scroll">
        <table id={id} className={`ui-data-table ${dense ? 'ui-data-table--dense' : ''}`}>
          <colgroup>
            {columns.map((col) => (
              <col key={col.key} style={col.width ? { width: col.width } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  style={{ textAlign: col.align || 'left' }}
                  className={col.className}
                >
                  {col.sortable && col.onSort ? (
                    <button type="button" className="ui-th-sort" onClick={col.onSort}>
                      <span>{col.header}</span>
                      {col.sortDirection === 'asc' ? (
                        <ArrowUp size={12} />
                      ) : col.sortDirection === 'desc' ? (
                        <ArrowDown size={12} />
                      ) : (
                        <ArrowUpDown size={12} />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row, rowIndex) => (
              <tr
                key={keyExtractor(row, rowIndex)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={onRowClick ? 'ui-data-table__row--clickable' : undefined}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    style={{ textAlign: col.align || 'left' }}
                    className={col.className}
                  >
                    {col.render(row, rowIndex)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {footerRow && <tfoot>{footerRow}</tfoot>}
        </table>
      </div>
      {pagination}
    </div>
  );
}
