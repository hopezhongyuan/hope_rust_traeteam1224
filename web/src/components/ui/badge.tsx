import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * Badge（04 规范 §4）：24px 胶囊，6px 状态圆点 + 12/16 medium 文字（type-micro），
 * 软底深字；纯展示 span（不可点击、不进 Tab 序）。颜色永不单独传义，文字标签必在。
 * 具体业务枚举 → 文案/软色映射由页面层组装，不在基元内置通用“暂无”文案。
 */
const badgeVariants = cva(
  'inline-flex h-6 w-fit items-center gap-1 whitespace-nowrap rounded-badge px-3 type-micro',
  {
    variants: {
      variant: {
        neutral: 'bg-surface-secondary text-muted',
        'neutral-ink': 'bg-surface-secondary text-ink',
        info: 'bg-info-soft text-focus',
        success: 'bg-success-soft text-success',
        warning: 'bg-warning-soft text-warning',
        danger: 'bg-danger-soft text-danger',
      },
      dot: {
        true: '',
        false: '',
      },
    },
    defaultVariants: { variant: 'neutral', dot: true },
  },
);

export interface BadgeProps
  extends ComponentProps<'span'>,
    VariantProps<typeof badgeVariants> {}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant, dot = true, children, ...props }, ref) => (
    <span ref={ref} className={cn(badgeVariants({ variant, dot, className }))} {...props}>
      {dot ? (
        <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      ) : null}
      {children}
    </span>
  ),
);
Badge.displayName = 'Badge';

export { badgeVariants };
