import { useEffect, useRef, useState } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * CopyButton（04 规范 §10）：复制成功仅切换 Check + 可见“已复制”2s；
 * 剪贴板权限拒绝时给 inline“请手动复制”提示；不弹长 Toast。
 */
export interface CopyButtonProps {
  value: string;
  /** 可见或 aria-label 的语义文本。 */
  label: string;
  feedbackLabel?: string;
  className?: string;
}

export function CopyButton({ value, label, feedbackLabel = '已复制', className }: CopyButtonProps) {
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
      setState('failed');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setState('idle'), 4000);
    }
  };

  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <button
        type="button"
        aria-label={label}
        onClick={copy}
        className="inline-flex size-8 items-center justify-center rounded-control text-muted transition-colors duration-feedback hover:bg-fill hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Icon name={state === 'copied' ? 'check' : 'copy'} size="sm" />
      </button>
      {state === 'copied' ? <span className="type-caption text-success">{feedbackLabel}</span> : null}
      {state === 'failed' ? (
        <span className="type-caption text-muted" role="status">
          请手动复制
        </span>
      ) : null}
      <span className="sr-only">{value}</span>
    </span>
  );
}
