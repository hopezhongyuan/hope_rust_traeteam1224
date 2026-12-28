import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ChangeEvent, type TextareaHTMLAttributes } from 'react';

import { cn } from '@/lib/utils';

/**
 * Textarea（04 规范 §3.1 / M2）：纵向 resize、min-h-24（96px）。
 * maxLength 只作为契约上限元数据与计数阈值，绝不透传原生 maxLength 硬截断输入：
 * 计数只在 maxLength>=1000 时自动常显（showCount 可显式强制），maxLength-1000 起 text-warning，
 * 达到上限起 text-danger；同时正确跟踪非受控 defaultValue 与受控 value 的长度。
 */
export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** 契约上限（如 4000）：≥1000 时常显计数，≥ max-1000 高亮警告，绝不截断输入。 */
  maxLength?: number;
  /** 显式强制显示/隐藏计数；未传时按 maxLength>=1000 自动判断。 */
  showCount?: boolean;
}

function textLength(value: unknown): number {
  if (typeof value === 'string') return value.length;
  if (typeof value === 'number') return String(value).length;
  if (Array.isArray(value)) return value.join('').length;
  return 0;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, maxLength, showCount, value, defaultValue, onChange, ...props }, forwardedRef) => {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);
    useImperativeHandle(forwardedRef, () => innerRef.current as HTMLTextAreaElement, []);

    const [uncontrolledLength, setUncontrolledLength] = useState(() =>
      value !== undefined ? textLength(value) : textLength(defaultValue),
    );
    const length = value !== undefined ? textLength(value) : uncontrolledLength;

    useEffect(() => {
      if (value === undefined && innerRef.current) {
        const domLength = innerRef.current.value.length;
        setUncontrolledLength((prev) => (prev === domLength ? prev : domLength));
      }
    }, [value]);

    const countVisible = showCount ?? (maxLength !== undefined && maxLength >= 1000);
    const countColor =
      maxLength !== undefined && length >= maxLength
        ? 'text-danger'
        : maxLength !== undefined && maxLength >= 1000 && length >= maxLength - 1000
          ? 'text-warning'
          : 'text-muted';

    const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
      if (value === undefined) setUncontrolledLength(event.currentTarget.value.length);
      onChange?.(event);
    };

    return (
      <div className="w-full">
        <textarea
          ref={innerRef}
          value={value}
          defaultValue={defaultValue}
          onChange={handleChange}
          className={cn(
            'flex min-h-24 w-full resize-y rounded-control border border-control bg-surface p-3 text-(length:--token-field-text) leading-6 text-ink',
            'placeholder:text-placeholder transition-colors duration-feedback',
            'focus-visible:outline-none focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus',
            'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text',
            'aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:border-danger aria-[invalid=true]:focus-visible:ring-focus',
            className,
          )}
          {...props}
        />
        {countVisible ? (
          <p className={cn('mt-1 text-right type-caption tabular-nums', countColor)}>
            {maxLength !== undefined ? `${length} / ${maxLength}` : length}
          </p>
        ) : null}
      </div>
    );
  },
);
Textarea.displayName = 'Textarea';
