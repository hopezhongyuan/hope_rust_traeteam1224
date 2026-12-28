import type { ReactNode } from 'react';

import { Icon, type IconName } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * EmptyState（02 规范 §2 / M9）：空不是错——禁止 danger；文案由页面传入本地化结果，
 * 组件不内置通用「暂无数据/没有匹配的记录」兜底；最多一个实色主按钮。
 * variant 区分 initial（首次真空，默认 inbox）与 filtered（筛选/搜索无结果，默认 filter 图标）；
 * 动作区窄屏纵向全宽（[&>*]:w-full，sm 起恢复自适应）；inline 档不画 48px 图标井但保留 description。
 */
export type EmptyStateTone = 'neutral' | 'positive' | 'info' | 'warning';
export type EmptyStateVariant = 'initial' | 'filtered';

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
  /** 首次真空（initial）或筛选/搜索无结果（filtered）；组件只调整语义图标与 data 标记，文案仍由页面给定。 */
  variant?: EmptyStateVariant;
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
  variant = 'initial',
  icon,
  tone = 'neutral',
  title,
  description,
  primaryAction,
  secondaryAction,
  size = 'card',
  className,
}: EmptyStateProps) {
  const hasActions = Boolean(primaryAction || secondaryAction);
  if (size === 'inline') {
    return (
      <div
        data-empty-variant={variant}
        className={cn(
          'flex flex-col items-center justify-center gap-2 py-6 text-center sm:flex-row sm:flex-wrap',
          className,
        )}
      >
        <p className="type-body-dense text-muted">{title}</p>
        {description ? (
          <p className="max-w-[360px] type-caption text-muted text-pretty">{description}</p>
        ) : null}
        {hasActions ? (
          <div className="flex w-full flex-col items-stretch justify-center gap-2 [&>*]:w-full sm:w-auto sm:flex-row sm:[&>*]:w-auto">
            {primaryAction}
            {secondaryAction}
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div
      data-empty-variant={variant}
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
        <Icon name={icon ?? (variant === 'filtered' ? 'filter' : TONE_ICON[tone])} size="lg" />
      </div>
      <p className="mt-3 type-card text-ink text-balance">{title}</p>
      {description ? (
        <p className="mt-2 max-w-[360px] type-body-dense text-muted text-pretty">{description}</p>
      ) : null}
      {hasActions ? (
        <div className="mt-5 flex w-full flex-col items-stretch justify-center gap-2 [&>*]:w-full sm:w-auto sm:flex-row sm:[&>*]:w-auto">
          {primaryAction}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
