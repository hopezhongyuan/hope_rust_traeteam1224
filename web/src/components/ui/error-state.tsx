import type { ReactNode } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * ErrorState（04 规范 §10）：读取失败/离线/超时的统一错误面板。
 * onRetry 只重试读请求；绝不把服务端 message 当 description 传入；
 * request_id 短显 + 完整复制，便于支持排查。
 */
export type ErrorSeverity = 'error' | 'offline' | 'timeout';

export interface ErrorStateProps {
  title: string;
  description: string;
  requestId?: string;
  retryLabel?: string;
  onRetry?: () => void;
  backAction?: ReactNode;
  severity?: ErrorSeverity;
  className?: string;
}

export function ErrorState({
  title,
  description,
  requestId,
  retryLabel,
  onRetry,
  backAction,
  severity = 'error',
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-8 text-center',
        className,
      )}
    >
      <div
        className="flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger"
        aria-hidden="true"
      >
        <Icon name={severity === 'offline' ? 'refresh' : 'alert-circle'} size="lg" />
      </div>
      <p className="type-card text-ink text-balance">{title}</p>
      <p className="max-w-[360px] type-body-dense text-muted text-pretty">{description}</p>
      {requestId ? (
        <p className="type-code text-muted" title={requestId}>
          请求号 {requestId.slice(0, 8)}
        </p>
      ) : null}
      {onRetry || backAction ? (
        <div className="mt-1 flex flex-col items-center justify-center gap-2 sm:flex-row">
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex h-control-backend items-center justify-center gap-2 rounded-control border border-control bg-surface px-4 type-button text-ink transition-colors duration-feedback hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Icon name="refresh" size="sm" />
              {retryLabel ?? '重试'}
            </button>
          ) : null}
          {backAction}
        </div>
      ) : null}
    </div>
  );
}
