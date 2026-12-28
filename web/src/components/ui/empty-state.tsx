import type { ReactNode } from 'react';

import { Icon, type IconName } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * EmptyState（02 规范 §2）：空不是错——禁止 danger；文案由页面传入本地化结果，
 * 组件不内置通用“暂无数据”；最多一个实色主按钮。inline 档不渲染 48px 图标井。
 */
export type EmptyStateTone = 'neutral' | 'positive' | 'info' | 'warning';

const TONE_WELL: Record<EmptyStateTone, string> = {
  neutral: 'bg-surface-secondary text-muted',
  positive: 'bg-success-soft text-success',
  info: 'bg-info-soft text-focus',
  warning: 'bg-warning-soft text-warning',
};

const TONE_ICON: Record<EmptyStateTone, IconName> = {
  neutral: 'inbox',
  positive: 'check-circle',
  info: 'info',
  warning: 'alert-triangle',
};

export interface EmptyStateProps {
  icon?: IconName;
  tone?: EmptyStateTone;
  title: string;
  description?: string;
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
  size?: 'inline' | 'card' | 'page';
  className?: string;
}

export function EmptyState({
  icon,
  tone = 'neutral',
  title,
  description,
  primaryAction,
  secondaryAction,
  size = 'card',
  className,
}: EmptyStateProps) {
  if (size === 'inline') {
    return (
      <div className={cn('flex items-center justify-center gap-2 py-6 text-center', className)}>
        <p className="type-body-dense text-muted">{title}</p>
        {primaryAction}
        {secondaryAction}
      </div>
    );
  }
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center px-6 py-8 text-center',
        size === 'page' && 'min-h-72 rounded-panel border border-line bg-surface p-6 md:p-8',
        className,
      )}
    >
      <div
        className={cn(
          'flex size-12 items-center justify-center rounded-full',
          TONE_WELL[tone],
        )}
        aria-hidden="true"
      >
        <Icon name={icon ?? TONE_ICON[tone]} size="lg" />
      </div>
      <p className="mt-3 type-card text-ink text-balance">{title}</p>
      {description ? (
        <p className="mt-2 max-w-[360px] type-body-dense text-muted text-pretty">{description}</p>
      ) : null}
      {primaryAction || secondaryAction ? (
        <div className="mt-5 flex w-full flex-col items-center justify-center gap-2 sm:w-auto sm:flex-row">
          {primaryAction}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
