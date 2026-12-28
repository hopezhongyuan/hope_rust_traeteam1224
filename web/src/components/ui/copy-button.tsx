import { useEffect, useRef, useState } from 'react';

import { Icon } from '@/components/ui/icon';
import { resolveLabels, type LabelSurface, type PrimitiveLabels } from '@/components/ui/labels';
import { cn } from '@/lib/utils';

/**
 * CopyButton（04 规范 §10 / M4 / M7）：复制成功仅切换 Check + 可见反馈文案 2s；
 * 剪贴板权限拒绝时展示可见、可键盘聚焦选择的 readOnly 文本与手动复制提示，
 * failed 状态持久保留（不设自动消失计时器），绝不只给 4 秒后消失的提示。
 */
export interface CopyButtonProps {
  value: string;
  /** 复制按钮 aria-label；未传按 surface 取默认（buyer Copy / supplier 复制）。 */
  label?: string;
  feedbackLabel?: string;
  manualCopyLabel?: string;
  /** 平时也在按钮旁展示可见可选完整值（请求号等场景）。 */
  showValue?: boolean;
  surface?: LabelSurface;
  labels?: Partial<PrimitiveLabels>;
  className?: string;
}

export function CopyButton({
  value,
  label,
  feedbackLabel,
  manualCopyLabel,
  showValue = false,
  surface,
  labels,
  className,
}: CopyButtonProps) {
  const resolved = resolveLabels(surface, labels);
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setState('idle'), 2000);
    } catch {
      // M4：失败提示与可选文本不自动消失，等待用户手动选择复制或下一次操作。
      window.clearTimeout(timer.current);
      setState('failed');
    }
  };

  const buttonLabel = label ?? resolved.copy;

  return (
    <span className={cn('inline-flex max-w-full flex-wrap items-center gap-2', className)}>
      {showValue && state !== 'failed' ? (
        <code className="type-code select-all break-all text-ink">{value}</code>
      ) : null}
      <button
        type="button"
        aria-label={buttonLabel}
        onClick={copy}
        className="inline-flex size-9 max-compact:size-11 shrink-0 items-center justify-center rounded-control text-muted transition-colors duration-feedback hover:bg-fill hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Icon name={state === 'copied' ? 'check' : 'copy'} size="sm" />
      </button>
      {state === 'copied' ? (
        <span className="type-caption text-success">{feedbackLabel ?? resolved.copied}</span>
      ) : null}
      {state === 'failed' ? (
        <span className="flex w-full flex-col items-start gap-1" role="status">
          <span className="type-caption text-muted">{manualCopyLabel ?? resolved.manualCopy}</span>
          <textarea
            readOnly
            rows={2}
            value={value}
            aria-label={manualCopyLabel ?? resolved.manualCopy}
            onFocus={(event) => event.currentTarget.select()}
            className="w-full min-w-48 max-w-full select-text rounded-control border border-control bg-surface p-2 font-mono text-(length:--token-field-text) leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
        </span>
      ) : null}
      {!showValue && state !== 'failed' ? <span className="sr-only">{value}</span> : null}
    </span>
  );
}
