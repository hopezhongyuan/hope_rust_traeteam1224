import { forwardRef, type HTMLAttributes } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Spinner（04 规范 §10）：LoaderCircle 线性图标 900ms linear 旋转；
 * 减少动效下静止（global.css 归零），配合可见文字“加载中…”传达状态。
 */
export interface SpinnerProps extends HTMLAttributes<HTMLSpanElement> {
  size?: 'sm' | 'md';
  /** 视觉隐藏的加载文案（role="status"），默认“加载中”。 */
  label?: string;
}

export const Spinner = forwardRef<HTMLSpanElement, SpinnerProps>(
  ({ className, size = 'sm', label = '加载中', ...props }, ref) => (
    <span
      ref={ref}
      role="status"
      className={cn('inline-flex items-center gap-2 text-muted', className)}
      {...props}
    >
      <Icon name="loader" size={size} className="animate-spinner" />
      <span className="sr-only">{label}</span>
    </span>
  ),
);
Spinner.displayName = 'Spinner';
