import { describe, expect, it } from 'vitest';

import { cn } from '@/lib/utils';

const TYPE_UTILITIES = [
  'type-display',
  'type-page',
  'type-section',
  'type-card',
  'type-body',
  'type-body-dense',
  'type-button',
  'type-label',
  'type-caption',
  'type-micro',
  'type-metric',
  'type-code',
];

const FONT_SIZES = [
  'text-h1',
  'text-h1-compact',
  'text-h2',
  'text-h3',
  'text-body',
  'text-backend',
  'text-label',
  'text-caption',
  'text-micro',
  'text-metric',
];

const TOKEN_COLORS = [
  'text-ink',
  'text-muted',
  'text-placeholder',
  'text-disabled-text',
  'text-surface',
  'text-surface-secondary',
  'text-primary',
  'text-primary-hover',
  'text-primary-foreground',
  'text-primary-soft',
  'text-success',
  'text-warning',
  'text-danger',
  'text-focus',
];

describe('M5：cn() 注册设计令牌分组（extendTailwindMerge）', () => {
  it('type-* 归入同一排版组：同组后者覆盖前者，且不被当作 text 颜色/字号', () => {
    expect(cn('type-body', 'type-page')).toBe('type-page');
    expect(cn('type-body-dense', 'type-metric')).toBe('type-metric');
    for (const token of TYPE_UTILITIES) {
      expect(cn('type-body', token), `${token} 应归入 type 组`).toBe(token);
      expect(cn(token, 'text-ink'), `${token} 不应吞掉 text-ink`).toContain(token);
      expect(cn(token, 'text-ink').split(' ')).toContain('text-ink');
    }
  });

  it('text 字号组与颜色组分离：text-body/text-backend 等字号不再被当成颜色吞掉', () => {
    for (const size of FONT_SIZES) {
      for (const color of TOKEN_COLORS) {
        const merged = cn(size, color);
        expect(merged.split(' '), `${size} + ${color}`).toContain(size);
        expect(merged.split(' '), `${size} + ${color}`).toContain(color);
        expect(cn(color, size).split(' '), `${color} + ${size}`).toContain(size);
      }
    }
    expect(cn('text-body', 'text-backend')).toBe('text-backend');
    expect(cn('text-label', 'text-caption')).toBe('text-caption');
    expect(cn('text-h1', 'text-metric')).toBe('text-metric');
    expect(cn('text-ink', 'text-danger')).toBe('text-danger');
    expect(cn('text-body', 'text-ink', 'text-backend')).toBe('text-ink text-backend');
  });

  it('保留 input/textarea/select 的任意长度变量字号，不与颜色互吞', () => {
    expect(cn('text-(length:--token-field-text)', 'text-ink')).toBe(
      'text-(length:--token-field-text) text-ink',
    );
    expect(cn('text-ink', 'text-(length:--token-field-text)', 'placeholder:text-placeholder')).toContain(
      'text-ink',
    );
  });

  it('rounded 令牌组（含 check 与方向变体）同组覆盖', () => {
    expect(cn('rounded-panel', 'rounded-control')).toBe('rounded-control');
    expect(cn('rounded-check', 'rounded-control')).toBe('rounded-control');
    expect(cn('rounded-sm', 'rounded-check')).toBe('rounded-check');
    expect(cn('rounded-media', 'rounded-overlay')).toBe('rounded-overlay');
    expect(cn('rounded-badge', 'rounded-badge')).toBe('rounded-badge');
    expect(cn('rounded-l-overlay', 'rounded-l-panel')).toBe('rounded-l-panel');
    expect(cn('rounded-tl-panel', 'rounded-tl-control')).toBe('rounded-tl-control');
    expect(cn('rounded-control', 'rounded-full')).toBe('rounded-full');
  });

  it('h-control-* 与 min-h-control-* 归入高度组，可与 Tailwind 数值高度互相覆盖', () => {
    expect(cn('h-control-backend', 'h-11')).toBe('h-11');
    expect(cn('h-11', 'h-control-backend')).toBe('h-control-backend');
    expect(cn('h-control-buyer', 'h-control-h5')).toBe('h-control-h5');
    expect(cn('h-control-risk', 'h-10')).toBe('h-10');
    expect(cn('min-h-control-backend', 'min-h-11')).toBe('min-h-11');
    expect(cn('min-h-11', 'min-h-control-backend')).toBe('min-h-control-backend');
  });

  it('size-icon-* 归入 size 组：size-3 不再是死类（后传覆盖前传）', () => {
    expect(cn('size-icon-sm', 'size-3')).toBe('size-3');
    expect(cn('size-3', 'size-icon-sm')).toBe('size-icon-sm');
    expect(cn('size-icon-md', 'size-4')).toBe('size-4');
    expect(cn('w-icon-sm', 'w-3')).toBe('w-3');
    expect(cn('size-icon-lg', 'size-icon-sm')).toBe('size-icon-sm');
  });
});
