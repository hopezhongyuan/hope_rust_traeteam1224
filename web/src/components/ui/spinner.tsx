import { forwardRef, type HTMLAttributes } from 'react';

import { Icon } from '@/components/ui/icon';
import { resolveLabels, type LabelSurface } from '@/components/ui/labels';
import { cn } from '@/lib/utils';

/**
 * Spinner（04 规范 §10）：LoaderCircle 线性图标 900ms linear 旋转；
 * 默认 label 视觉隐藏（sr-only），showLabel=true 时可视展示文案（04 §10「有 label 时 gap-2」）。
 */
export interface SpinnerProps extends HTMLAttributes<HTMLSpanElement> {
  size?: 'sm' | 'md';
  /** 加载文案，默认按 surface 取本地化文案。 */
  label?: string;
  /** true 时 label 可视显示，默认 false 仅读屏可读。 */
  showLabel?: boolean;
  surface?: LabelSurface;
}

export const Spinner = forwardRef<HTMLSpanElement, SpinnerProps>(
  ({ className, size = 'sm', label, showLabel = false, surface = 'buyer', ...props }, ref) => {
    const text = label ?? resolveLabels(surface).loading;
    return (
      <span
        ref={ref}
        role="status"
        className={cn('inline-flex items-center gap-2 text-muted', className)}
        {...props}
      >
        <Icon name="loader" size={size} className="animate-spinner motion-reduce:animate-none" />
        <span className={cn('type-body-dense', !showLabel && 'sr-only')}>{text}</span>
      </span>
    );
  },
);
Spinner.displayName = 'Spinner';
