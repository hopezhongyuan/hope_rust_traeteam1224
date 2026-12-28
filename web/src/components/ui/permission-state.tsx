import type { ReactNode } from 'react';

import { Icon, type IconName } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * PermissionState（04 规范 §10 / 补遗 §4.4）：
 * title、description、primaryAction 均必填（primaryAction 为当前权限/资格状态下的主要下一步出路）；
 * 不给“申请权限”假链接；四 reasonCode 固定映射 lock/mail/building/file-text；
 * page 档白底面板 min-h-72，panel 档 min-h-60；动作窄屏纵向全宽。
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
  /** 必填主下一步动作（原 homeAction 更名）；特殊页面无主动作须先经 Design-01 豁免。 */
  primaryAction: ReactNode;
  secondaryAction?: ReactNode;
  className?: string;
}

export function PermissionState({
  scope = 'page',
  reasonCode = 'no-permission',
  title,
  description,
  primaryAction,
  secondaryAction,
  className,
}: PermissionStateProps) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-8 text-center',
        scope === 'page' ? 'min-h-72 rounded-panel border border-line bg-surface' : 'min-h-60',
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
      <div className="mt-1 flex w-full flex-col items-stretch justify-center gap-2 [&>*]:w-full sm:w-auto sm:flex-row sm:[&>*]:w-auto">
        {primaryAction}
        {secondaryAction}
      </div>
    </div>
  );
}
