import type { ReactNode } from 'react';

import { EmptyState } from '@/components/ui/empty-state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/**
 * DataTable（04 规范 §5.2）：columns 配置 + 统一状态渲染插槽。
 * I1 无排序无多选；行内不嵌套可点 tr；loading 时 tbody 输出骨架并 aria-busy，
 * empty/error/forbidden 用 colSpan 整行替换但保留真实表头。
 * 列优先级：priority 2 在 <768px 隐藏、priority 3 在 <1024px 隐藏（列数按完整配置计数）。
 */
export type ColumnPriority = 1 | 2 | 3;

export interface DataTableColumn<T> {
  key: string;
  header: string;
  priority?: ColumnPriority;
  align?: 'left' | 'right';
  cell: (row: T) => ReactNode;
}

export type DataTableStatus =
  | { kind: 'loading' }
  | { kind: 'empty'; content?: ReactNode }
  | { kind: 'error'; content: ReactNode }
  | { kind: 'forbidden'; content: ReactNode }
  | { kind: 'success'; rows: readonly unknown[] };

export interface DataTableProps<T> {
  columns: ReadonlyArray<DataTableColumn<T>>;
  status: DataTableStatus;
  /** 空态默认内容（未提供 status.content 时使用）。 */
  empty?: ReactNode;
  loadingRows?: number;
  caption?: string;
  className?: string;
}

const PRIORITY_CLASS: Record<ColumnPriority, string> = {
  1: '',
  2: 'max-md:hidden',
  3: 'max-lg:hidden',
};

export function DataTable<T>({
  columns,
  status,
  empty,
  loadingRows = 6,
  caption,
  className,
}: DataTableProps<T>) {
  const colSpan = columns.length;
  const alignClass = (column: DataTableColumn<T>) => (column.align === 'right' ? 'text-right tabular-nums' : 'text-left');

  return (
    <Table className={className}>
      {caption ? <caption className="sr-only">{caption}</caption> : null}
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {columns.map((column) => (
            <TableHead key={column.key} scope="col" className={cn(PRIORITY_CLASS[column.priority ?? 1], alignClass(column))}>
              {column.header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody aria-busy={status.kind === 'loading' || undefined}>
        {status.kind === 'loading' ? (
          <>
            <tr className="sr-only" role="status">
              <td colSpan={colSpan}>正在加载列表</td>
            </tr>
            {Array.from({ length: loadingRows }, (_, rowIndex) => (
              <tr key={rowIndex}>
                {columns.map((column) => (
                  <td key={column.key} className={cn('px-4 py-3 align-middle', PRIORITY_CLASS[column.priority ?? 1])}>
                    <Skeleton variant={column.align === 'right' ? 'metric' : 'text'} className={column.align === 'right' ? 'ml-auto' : undefined} />
                  </td>
                ))}
              </tr>
            ))}
          </>
        ) : null}
        {status.kind === 'empty' ? (
          <tr>
            <td colSpan={colSpan} className="px-0 py-0">
              {status.content ?? empty ?? <EmptyState title="没有匹配的记录" size="inline" />}
            </td>
          </tr>
        ) : null}
        {status.kind === 'error' ? (
          <tr>
            <td colSpan={colSpan} className="px-0 py-0">
              {status.content}
            </td>
          </tr>
        ) : null}
        {status.kind === 'forbidden' ? (
          <tr>
            <td colSpan={colSpan} className="px-0 py-0">
              {status.content}
            </td>
          </tr>
        ) : null}
        {status.kind === 'success'
          ? status.rows.map((row, rowIndex) => (
              <TableRow key={rowIndex}>
                {columns.map((column) => (
                  <TableCell key={column.key} className={cn(PRIORITY_CLASS[column.priority ?? 1], alignClass(column))}>
                    {column.cell(row as T)}
                  </TableCell>
                ))}
              </TableRow>
            ))
          : null}
      </TableBody>
    </Table>
  );
}
