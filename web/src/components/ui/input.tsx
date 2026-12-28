import { forwardRef, type InputHTMLAttributes } from 'react';

import { cn } from '@/lib/utils';

/**
 * Input（04 规范 §3.1）：高度与字号按端取变量（buyer 44/16、后台 36/14、H5 48/16）；
 * 边界用 control（非文本对比 ≥3:1），placeholder 用专用 token（≥4.5:1），
 * 禁用为独立浅底深字而非透明度；错误态边框 danger，聚焦环保持 focus 蓝（M5）。
 */
export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-(--token-height-field) w-full rounded-control border border-control bg-surface px-3 text-(length:--token-field-text) leading-6 text-ink',
        'placeholder:text-placeholder transition-colors duration-feedback',
        'focus-visible:outline-none focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus',
        'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text',
        'aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:border-danger aria-[invalid=true]:focus-visible:ring-focus',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
