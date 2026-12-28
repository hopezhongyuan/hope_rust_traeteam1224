import { forwardRef, type ComponentProps, type ReactNode, type ThHTMLAttributes, type TdHTMLAttributes } from 'react';

import { cn } from '@/lib/utils';

/**
 * Table（04 规范 §5 / M6）：外层白底 panel + 发丝边框 + 内部横滚；表头 scope="col"；
 * 行高用 min-h（内容可增长不裁切），hover 用不透明浅底。I1 无排序/多选。
 * 可选 footer 插槽渲染在同一圆角边框容器内底部（border-t 分隔），供分页栏与表格底框整合。
 */
export interface TableProps extends ComponentProps<'table'> {
  footer?: ReactNode;
}

const Table = forwardRef<HTMLTableElement, TableProps>(
  ({ className, footer, ...props }, ref) => (
    <div className="w-full max-w-full overflow-hidden rounded-panel border border-line bg-surface">
      <div className="max-w-full overflow-x-auto">
        <table
          ref={ref}
          className={cn('w-full caption-bottom border-collapse type-body-dense', className)}
          {...props}
        />
      </div>
      {footer ? <div className="border-t border-line bg-surface">{footer}</div> : null}
    </div>
  ),
);
Table.displayName = 'Table';

const TableHeader = forwardRef<HTMLTableSectionElement, ComponentProps<'thead'>>(
  ({ className, ...props }, ref) => (
    <thead ref={ref} className={cn('[&_tr]:border-b [&_tr]:border-line', className)} {...props} />
  ),
);
TableHeader.displayName = 'TableHeader';

const TableBody = forwardRef<HTMLTableSectionElement, ComponentProps<'tbody'>>(
  ({ className, ...props }, ref) => (
    <tbody ref={ref} className={cn('[&_tr:last-child]:border-b-0', className)} {...props} />
  ),
);
TableBody.displayName = 'TableBody';

const TableRow = forwardRef<HTMLTableRowElement, ComponentProps<'tr'>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn(
        'min-h-layout-table-row border-b border-line transition-colors duration-feedback hover:bg-surface-secondary',
        className,
      )}
      {...props}
    />
  ),
);
TableRow.displayName = 'TableRow';

const TableHead = forwardRef<HTMLTableCellElement, ThHTMLAttributes<HTMLTableCellElement>>(
  ({ className, scope = 'col', ...props }, ref) => (
    <th
      ref={ref}
      scope={scope}
      className={cn(
        'min-h-layout-table-header px-4 py-3 text-left align-middle type-label text-muted',
        className,
      )}
      {...props}
    />
  ),
);
TableHead.displayName = 'TableHead';

const TableCell = forwardRef<HTMLTableCellElement, TdHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <td
      ref={ref}
      className={cn('min-h-layout-table-row px-4 py-3 align-middle type-body-dense text-ink', className)}
      {...props}
    />
  ),
);
TableCell.displayName = 'TableCell';

export { Table, TableBody, TableCell, TableHead, TableHeader, TableRow };
