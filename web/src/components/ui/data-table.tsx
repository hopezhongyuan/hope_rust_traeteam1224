import type { ReactNode } from 'react';

import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import {
  formatLabel,
  resolveLabelSurface,
  resolveLabels,
  type LabelSurface,
  type PrimitiveLabels,
} from '@/components/ui/labels';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { SKELETON_TIMING_DEFAULTS, useSkeletonTimingController } from '@/lib/use-skeleton-timing';
import { cn } from '@/lib/utils';

/**
 * DataTable（04 规范 §5 / M7 / M9）：
 * - loading 接入骨架节奏（200ms 延迟挂载、240ms 最短可见、15s 超时换 ErrorState），
 *   0-200ms 仅 aria-busy 预留空白不闪骨架，sr-only 状态文本在骨架挂载时出现。
 * - 骨架行 <tr>/<td> 带 48px min-h-layout-table-row，按列 placeholder/对齐分档占位（宽度固定不随机）。
 * - 空态必须传 02 §2.2 槽位 content（区分首次真空/筛选无结果），不内置「没有匹配的记录」万能文案；
 *   表体跨列 min-h-[280px] 居中，分页栏通过 pagination 整合在表格边框内底部。
 */
export type ColumnPriority = 1 | 2 | 3;
export type ColumnPlaceholder = 'text' | 'title' | 'metric' | 'badge' | 'action';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  priority?: ColumnPriority;
  align?: 'left' | 'right';
  /** 骨架占位形态（未传时右对齐列取 metric、其余取 text）。 */
  placeholder?: ColumnPlaceholder;
  cell: (row: T) => ReactNode;
}

export type DataTableStatus =
  | { kind: 'loading' }
  | { kind: 'empty'; content: ReactNode }
  | { kind: 'error'; content: ReactNode }
  | { kind: 'forbidden'; content: ReactNode }
  | { kind: 'success'; rows: readonly unknown[] };

export interface DataTableProps<T> {
  columns: ReadonlyArray<DataTableColumn<T>>;
  status: DataTableStatus;
  /** 兼容旧调用的空态补充槽位；新代码请在 status.content 传显式本地化 EmptyState。 */
  empty?: ReactNode;
  /** 与表格边框底框整合的分页栏插槽。 */
  pagination?: ReactNode;
  loadingRows?: number;
  caption?: string;
  className?: string;
  surface?: LabelSurface;
  labels?: Partial<PrimitiveLabels>;
  skeletonDelayMs?: number;
  skeletonMinVisibleMs?: number;
  skeletonTimeoutMs?: number;
  /** 请求代次/查询签名：连续切筛选或重试时传入新值以重置骨架计时周期。 */
  skeletonResetKey?: unknown;
  timeoutContent?: ReactNode;
  timeoutTitle?: string;
  timeoutDescription?: string;
  timeoutRequestId?: string;
  onTimeoutRetry?: () => void;
}

const PRIORITY_CLASS: Record<ColumnPriority, string> = {
  1: '',
  2: 'max-md:hidden',
  3: 'max-lg:hidden',
};

function renderColumnSkeleton<T>(column: DataTableColumn<T>) {
  const kind: ColumnPlaceholder =
    column.placeholder ?? (column.align === 'right' ? 'metric' : 'text');
  switch (kind) {
    case 'badge':
      return <Skeleton variant="badge" />;
    case 'title':
      return <Skeleton variant="title" />;
    case 'metric':
      return (
        <Skeleton
          variant="metric"
          className={column.align === 'right' ? 'ml-auto' : undefined}
        />
      );
    case 'action':
      // 02 §5.3：按钮位固定 72px 宽、32px 高内部块，不使用 button 元素。
      return <Skeleton variant="row" className="h-8 w-18" />;
    case 'text':
    default:
      return <Skeleton variant="text" />;
  }
}

export function DataTable<T>({
  columns,
  status,
  empty,
  pagination,
  loadingRows = 6,
  caption,
  className,
  surface,
  labels,
  skeletonDelayMs,
  skeletonMinVisibleMs,
  skeletonTimeoutMs,
  skeletonResetKey,
  timeoutContent,
  timeoutTitle,
  timeoutDescription,
  timeoutRequestId,
  onTimeoutRetry,
}: DataTableProps<T>) {
  const colSpan = columns.length;
  const resolvedSurface = resolveLabelSurface(surface);
  const resolved = resolveLabels(resolvedSurface, labels);
  const alignClass = (column: DataTableColumn<T>) =>
    column.align === 'right' ? 'text-right tabular-nums' : 'text-left';

  const { snapshot: timing, restart: restartSkeleton } = useSkeletonTimingController({
    loading: status.kind === 'loading',
    delayMs: skeletonDelayMs ?? SKELETON_TIMING_DEFAULTS.delayMs,
    minVisibleMs: skeletonMinVisibleMs ?? SKELETON_TIMING_DEFAULTS.minVisibleMs,
    timeoutMs: skeletonTimeoutMs ?? SKELETON_TIMING_DEFAULTS.timeoutMs,
    resetKey: skeletonResetKey,
  });

  const effectiveTimeoutMs = skeletonTimeoutMs ?? SKELETON_TIMING_DEFAULTS.timeoutMs;
  const timeoutSeconds =
    effectiveTimeoutMs % 1000 === 0
      ? effectiveTimeoutMs / 1000
      : Number((effectiveTimeoutMs / 1000).toFixed(3));

  const handleTimeoutRetry = () => {
    restartSkeleton();
    onTimeoutRetry?.();
  };

  const timedOutLoading = status.kind === 'loading' && timing.timedOut;
  const renderLoadingBody =
    !timedOutLoading &&
    (status.kind === 'loading' || (status.kind === 'success' && timing.isBusy));

  return (
    <Table
      className={className}
      footer={pagination}
    >
      {caption ? <caption className="sr-only">{caption}</caption> : null}
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {columns.map((column) => (
            <TableHead
              key={column.key}
              scope="col"
              className={cn(PRIORITY_CLASS[column.priority ?? 1], alignClass(column))}
            >
              {column.header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody aria-busy={renderLoadingBody && timing.isBusy ? true : undefined}>
        {renderLoadingBody ? (
          <>
            {timing.showSkeleton ? (
              <tr className="sr-only">
                <td colSpan={colSpan} role="status">
                  {resolved.loadingList}
                </td>
              </tr>
            ) : null}
            {timing.showSkeleton
              ? Array.from({ length: loadingRows }, (_, rowIndex) => (
                  <tr key={rowIndex} className="min-h-layout-table-row border-b border-line">
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cn(
                          'min-h-layout-table-row px-4 py-3 align-middle',
                          PRIORITY_CLASS[column.priority ?? 1],
                          alignClass(column),
                        )}
                      >
                        {renderColumnSkeleton(column)}
                      </td>
                    ))}
                  </tr>
                ))
              : Array.from({ length: loadingRows }, (_, rowIndex) => (
                  // 0-200ms 预留空白容器：仅占位高度，不挂骨架块，不误导内容。
                  <tr key={`reserve-${rowIndex}`} aria-hidden="true" className="min-h-layout-table-row border-b border-line">
                    <td colSpan={colSpan} className="h-12 px-4 py-3" />
                  </tr>
                ))}
          </>
        ) : null}
        {timedOutLoading ? (
          <tr className="border-b border-line">
            <td colSpan={colSpan} className="p-0">
              <div className="flex min-h-[280px] items-center justify-center">
                {timeoutContent ?? (
                  <ErrorState
                    scope="panel"
                    severity="timeout"
                    title={timeoutTitle ?? resolved.timeoutTitle}
                    description={formatLabel(timeoutDescription ?? resolved.timeoutDescription, {
                      seconds: timeoutSeconds,
                    })}
                    surface={resolvedSurface}
                    {...(labels !== undefined ? { labels } : {})}
                    {...(timeoutRequestId !== undefined ? { requestId: timeoutRequestId } : {})}
                    onRetry={handleTimeoutRetry}
                  />
                )}
              </div>
            </td>
          </tr>
        ) : null}
        {!renderLoadingBody && status.kind === 'empty' ? (
          <tr>
            <td colSpan={colSpan} className="p-0">
              <div className="flex min-h-[280px] items-center justify-center">
                {status.content ?? empty ?? null}
              </div>
            </td>
          </tr>
        ) : null}
        {status.kind === 'error' ? (
          <tr>
            <td colSpan={colSpan} className="p-0">
              {status.content}
            </td>
          </tr>
        ) : null}
        {status.kind === 'forbidden' ? (
          <tr>
            <td colSpan={colSpan} className="p-0">
              {status.content}
            </td>
          </tr>
        ) : null}
        {status.kind === 'success' && !renderLoadingBody
          ? status.rows.map((row, rowIndex) => (
              <TableRow key={rowIndex}>
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    className={cn(PRIORITY_CLASS[column.priority ?? 1], alignClass(column))}
                  >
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

export { EmptyState };
