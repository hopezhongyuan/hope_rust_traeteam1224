import { cva } from 'class-variance-authority';
import { forwardRef, type ComponentProps, type ReactNode } from 'react';

import { Icon, type IconName } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Alert（04 规范 §7.1）：页内/面板内持久提示，承载重要信息（Toast 的必要补充）。
 * 四变体软底 + 20px 语义图标；danger 新出现且阻断时用 role="alert"，其余 role="status"；
 * 标题用对应语义深色、正文保持 ink/muted，避免整片红字。
 */
export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

const alertVariants = cva('flex gap-3 rounded-media border p-4', {
  variants: {
    variant: {
      info: 'border-focus/20 bg-info-soft',
      success: 'border-line bg-success-soft',
      warning: 'border-line bg-warning-soft',
      danger: 'border-line bg-danger-soft',
    },
  },
  defaultVariants: { variant: 'info' },
});

const ALERT_ICON: Record<AlertVariant, IconName> = {
  info: 'info',
  success: 'check-circle',
  warning: 'alert-triangle',
  danger: 'alert-circle',
};

const ALERT_ICON_CLASS: Record<AlertVariant, string> = {
  info: 'text-focus',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

const ALERT_TITLE_CLASS: Record<AlertVariant, string> = {
  info: 'text-focus',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

export interface AlertProps extends Omit<ComponentProps<'div'>, 'title'> {
  variant?: AlertVariant;
  /** 标题用对应语义深色；ReactNode 而非 HTML title 属性。 */
  title: ReactNode;
  /** 正文：保持 ink/muted 易读，不整段红字。 */
  children?: ReactNode;
  actions?: ReactNode;
}

export const Alert = forwardRef<HTMLDivElement, AlertProps>(
  ({ className, variant = 'info', title, children, actions, role, ...props }, ref) => {
    const tone: AlertVariant = variant ?? 'info';
    return (
      <div
        ref={ref}
        role={role ?? (tone === 'danger' ? 'alert' : 'status')}
        className={cn(alertVariants({ variant: tone }), className)}
        {...props}
      >
        <Icon
          name={ALERT_ICON[tone]}
          size="md"
          className={cn('mt-0.5 shrink-0', ALERT_ICON_CLASS[tone])}
        />
        <div className="min-w-0 flex-1">
          <p className={cn('type-card', ALERT_TITLE_CLASS[tone])}>{title}</p>
          {children ? <div className="mt-1 type-body-dense text-ink">{children}</div> : null}
          {actions ? <div className="mt-3 flex flex-wrap gap-2">{actions}</div> : null}
        </div>
      </div>
    );
  },
);
Alert.displayName = 'Alert';

export { alertVariants };
