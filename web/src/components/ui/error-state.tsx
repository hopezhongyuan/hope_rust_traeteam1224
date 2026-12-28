import type { ReactNode } from 'react';

import { Icon } from '@/components/ui/icon';
import { CopyButton } from '@/components/ui/copy-button';
import {
  resolveLabelSurface,
  resolveLabels,
  type LabelSurface,
  type PrimitiveLabels,
} from '@/components/ui/labels';
import { cn } from '@/lib/utils';

/**
 * ErrorState（04 规范 §10 / M4 / M7 / M9）：读取失败/离线/超时的统一错误面板。
 * onRetry 只重试读请求；绝不把服务端 message 当 description 传入；
 * requestId 完整可见 + CopyButton 复制完整值（M4，不只靠鼠标 title）；
 * offline 使用警示三角 alert-triangle（43 键注册表内，不用 refresh 误导重试语义），panel 级 min-h-60。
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
  scope?: 'page' | 'panel';
  surface?: LabelSurface;
  labels?: Partial<PrimitiveLabels>;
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
  scope = 'panel',
  surface,
  labels,
  className,
}: ErrorStateProps) {
  const resolvedSurface = resolveLabelSurface(surface);
  const resolved = resolveLabels(resolvedSurface, labels);
  return (
    <div
      role="alert"
      data-scope={scope}
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-8 text-center',
        scope === 'panel' && 'min-h-60',
        scope === 'page' && 'min-h-72 rounded-panel border border-line bg-surface',
        className,
      )}
    >
      <div
        className="flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger"
        aria-hidden="true"
      >
        <Icon
          name={severity === 'offline' ? 'alert-triangle' : severity === 'timeout' ? 'clock' : 'alert-circle'}
          size="lg"
        />
      </div>
      <p className="type-card text-ink text-balance">{title}</p>
      <p className="max-w-[360px] type-body-dense text-muted text-pretty">{description}</p>
      {requestId ? (
        <div className="flex max-w-full flex-wrap items-center justify-center gap-2">
          <span className="type-label text-muted">{resolved.requestId}</span>
          <CopyButton
            value={requestId}
            label={resolved.copyRequestId}
            surface={resolvedSurface}
            {...(labels !== undefined ? { labels } : {})}
            showValue
          />
        </div>
      ) : null}
      {onRetry || backAction ? (
        <div className="mt-1 flex w-full flex-col items-center justify-center gap-2 sm:w-auto sm:flex-row">
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex h-control-backend w-full items-center justify-center gap-2 rounded-control border border-control bg-surface px-4 type-button text-ink transition-colors duration-feedback hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus max-compact:min-h-11 sm:w-auto"
            >
              <Icon name="refresh" size="sm" />
              {retryLabel ?? resolved.retry}
            </button>
          ) : null}
          {backAction}
        </div>
      ) : null}
    </div>
  );
}
