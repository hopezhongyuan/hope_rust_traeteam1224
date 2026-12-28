import { forwardRef, type SelectHTMLAttributes } from 'react';

import { Icon } from '@/components/ui/icon';
import {
  formatLabel,
  resolveLabels,
  type LabelSurface,
  type PrimitiveLabels,
} from '@/components/ui/labels';
import { cn } from '@/lib/utils';

/**
 * CursorPagination（04 规范 §6 / M6 / M7）：契约只有 items + 可选 next_cursor，无 total/prev。
 * 上一页用内存游标栈，不提供跳页/总数；查询变化必须重置栈（reset）。
 * 标签全部可配置且按端给默认值（buyer 英文），首段文案只表达一次首段语义不重复。
 * 所有交互控件 H5（<600px）触控 >=44px。
 */
export interface CursorPager {
  /** 由 limit + 全部非空查询参数序列化生成（不含幂等键），变化即重置栈。 */
  signature: string;
  /** 初始 [undefined]；每项对应当前结果段的起始游标。 */
  cursorStack: Array<string | undefined>;
  index: number;
}

export function createCursorPager(signature = ''): CursorPager {
  return { signature, cursorStack: [undefined], index: 0 };
}

/** 查询签名或分页参数变化时重置到首段（绝不清空筛选只留第 3 页游标）。 */
export function resetPager(pager: CursorPager, signature: string): CursorPager {
  if (pager.signature === signature) return pager;
  return { signature, cursorStack: [undefined], index: 0 };
}

/** 下一页：仅当响应存在非空 next_cursor 时调用；替换 index+1 之后的旧分支。 */
export function pushCursor(pager: CursorPager, nextCursor: string): CursorPager {
  const stack = [...pager.cursorStack.slice(0, pager.index + 1), nextCursor];
  return { ...pager, cursorStack: stack, index: pager.index + 1 };
}

/** 上一页：栈内已有游标，直接回退（不需要后端 prev_cursor）。 */
export function popCursor(pager: CursorPager): CursorPager {
  if (pager.index === 0) return pager;
  return { ...pager, index: pager.index - 1 };
}

export function pagerCursor(pager: CursorPager): string | undefined {
  return pager.cursorStack[pager.index];
}

export const LIMIT_OPTIONS = [20, 50, 100] as const;

const navButtonClass =
  'inline-flex h-control-backend max-compact:min-h-11 items-center justify-center gap-1 whitespace-nowrap rounded-control border border-control bg-surface px-3 type-button text-ink transition-colors duration-feedback hover:not-disabled:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text';

const selectClass =
  'h-control-backend max-compact:min-h-11 max-compact:min-w-11 rounded-control border border-control bg-surface px-2 text-(length:--token-field-text) leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text';

export interface CursorPaginationProps {
  /** 当前页条数（本页 N 条）。 */
  count: number;
  /** 当前是否结果首段（index === 0）。 */
  isFirstSegment: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  loading?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  limit?: number;
  onLimitChange?: (limit: number) => void;
  limitOptions?: readonly number[];
  surface?: LabelSurface;
  labels?: Partial<PrimitiveLabels>;
  className?: string;
}

const CursorPagination = forwardRef<HTMLDivElement, CursorPaginationProps>(
  (
    {
      count,
      isFirstSegment,
      hasPrev,
      hasNext,
      loading = false,
      onPrev,
      onNext,
      limit,
      onLimitChange,
      limitOptions = LIMIT_OPTIONS,
      surface = 'buyer',
      labels,
      className,
    },
    ref,
  ) => {
    const resolved = resolveLabels(surface, labels);
    const summary = isFirstSegment
      ? formatLabel(count === 0 ? resolved.firstSegmentEmpty : resolved.firstSegmentSummary, { count })
      : formatLabel(resolved.pageSummary, { count });
    const hint = loading
      ? resolved.pageLoading
      : !isFirstSegment && !hasNext
        ? resolved.endOfResults
        : undefined;

    return (
      <div
        ref={ref}
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-surface px-4 py-3',
          className,
        )}
        aria-busy={loading || undefined}
      >
        <p className="type-body-dense tabular-nums text-muted">
          {summary}
          {hint ? <span className="ml-2 text-muted">{hint}</span> : null}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {limit !== undefined && onLimitChange ? (
            <label className="flex items-center gap-2 type-caption text-muted">
              <span>{resolved.perPage}</span>
              <NativeLimitSelect
                value={limit}
                options={limitOptions}
                disabled={loading}
                onChange={onLimitChange}
                aria-label={resolved.perPage}
                className={selectClass}
              />
            </label>
          ) : null}
          <button
            type="button"
            className={navButtonClass}
            disabled={!hasPrev || loading}
            onClick={onPrev}
          >
            <Icon name="chevron-left" size="sm" />
            {resolved.prevPage}
          </button>
          <button
            type="button"
            className={navButtonClass}
            disabled={!hasNext || loading}
            onClick={onNext}
          >
            {resolved.nextPage}
            <Icon name="chevron-right" size="sm" />
          </button>
        </div>
      </div>
    );
  },
);
CursorPagination.displayName = 'CursorPagination';

interface NativeLimitSelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> {
  value: number;
  options: readonly number[];
  onChange: (limit: number) => void;
}

function NativeLimitSelect({ value, options, onChange, className, ...props }: NativeLimitSelectProps) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
      className={className}
      {...props}
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}

export { CursorPagination, NativeLimitSelect };
