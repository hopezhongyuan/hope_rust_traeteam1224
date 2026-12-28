import { forwardRef, type TextareaHTMLAttributes } from 'react';

import { cn } from '@/lib/utils';

/**
 * Textarea（04 规范 §3.1）：纵向 resize、4px 网格最小高（min-h-24 = 96px），
 * 边界/禁用/错误态与 Input 同规；字数计数接近上限时常显（不截断输入）。
 */
export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** 传入契约上限（如 4000）时，≥ max-1000 起常显计数，仍不截断输入。 */
  maxLength?: number;
  showCount?: boolean;
  value?: string | number | readonly string[];
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, maxLength, showCount = false, value, ...props }, ref) => {
    const length = typeof value === 'string' ? value.length : 0;
    const countVisible =
      maxLength !== undefined && (showCount || length >= Math.max(maxLength - 1000, 1));
    return (
      <div className="w-full">
        <textarea
          ref={ref}
          value={value}
          maxLength={maxLength}
          className={cn(
            'flex min-h-24 w-full resize-y rounded-control border border-control bg-surface p-3 text-(length:--token-field-text) text-ink',
            'placeholder:text-placeholder transition-colors duration-feedback',
            'focus-visible:outline-none focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus',
            'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text',
            'aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger',
            className,
          )}
          {...props}
        />
        {countVisible ? (
          <p className="mt-1 text-right type-caption text-muted tabular-nums">
            {length} / {maxLength}
          </p>
        ) : null}
      </div>
    );
  },
);
Textarea.displayName = 'Textarea';
