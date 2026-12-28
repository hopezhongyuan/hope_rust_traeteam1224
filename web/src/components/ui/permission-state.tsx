import type { ReactNode } from 'react';

import { Icon, type IconName } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * PermissionState（04 规范 §10）：权限不足 / 邮箱未验证 / 无工作区资格 / 入驻待批。
 * 不给“申请权限”假链接（契约无自助申请权限接口）；越权动作不渲染，只解释原因。
 */
export type PermissionReasonCode =
  | 'no-permission'
  | 'unverified-email'
  | 'no-workspace'
  | 'qualification-pending';

const REASON_ICON: Record<PermissionReasonCode, IconName> = {
  'no-permission': 'lock',
  'unverified-email': 'mail',
  'no-workspace': 'building',
  'qualification-pending': 'file-text',
};

export interface PermissionStateProps {
  scope?: 'page' | 'panel';
  reasonCode?: PermissionReasonCode;
  title: string;
  description: string;
  homeAction?: ReactNode;
  secondaryAction?: ReactNode;
  className?: string;
}

export function PermissionState({
  scope = 'page',
  reasonCode = 'no-permission',
  title,
  description,
  homeAction,
  secondaryAction,
  className,
}: PermissionStateProps) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-8 text-center',
        scope === 'page' && 'min-h-72 rounded-panel border border-line bg-surface',
        scope === 'panel' && 'min-h-60',
        className,
      )}
    >
      <div
        className="flex size-12 items-center justify-center rounded-full bg-surface-secondary text-muted"
        aria-hidden="true"
      >
        <Icon name={REASON_ICON[reasonCode]} size="lg" />
      </div>
      <p className="type-card text-ink text-balance">{title}</p>
      <p className="max-w-[360px] type-body-dense text-muted text-pretty">{description}</p>
      {homeAction || secondaryAction ? (
        <div className="mt-1 flex flex-col items-center justify-center gap-2 sm:flex-row">
          {homeAction}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
