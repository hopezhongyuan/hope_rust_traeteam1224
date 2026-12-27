import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { tokensToCss } from '../scripts/generate-tokens.mjs';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS = JSON.parse(
  readFileSync(join(WEB_ROOT, '../docs/baseline/BL-1/B2B-UI-Tokens.json'), 'utf8'),
);

describe('tokensToCss：UI 令牌 → CSS 变量 + Tailwind 主题', () => {
  const css = tokensToCss(TOKENS);

  it('带禁手改声明头', () => {
    expect(css).toContain('禁止手改');
  });

  it('颜色进入 :root 与 @theme', () => {
    expect(css).toContain('--token-color-ink: #142B3D;');
    expect(css).toContain('--color-ink: var(--token-color-ink);');
    expect(css).toContain('--color-buyer-hover: var(--token-color-buyer-hover);');
    expect(css).toContain('--color-danger: var(--token-color-danger);');
  });

  it('端主色 primary 以 buyer 为默认，供 data-surface 覆写', () => {
    expect(css).toContain('--color-primary: var(--token-color-primary);');
    expect(css).toContain('--token-color-primary: var(--token-color-buyer);');
  });

  it('间距为 4 的倍数并映射 Tailwind 基数', () => {
    expect(css).toContain('--token-spacing-4: 4px;');
    expect(css).toContain('--spacing-1: 4px;');
    expect(css).toContain('--spacing-16: 64px;');
  });

  it('圆角、字号（含行高）映射', () => {
    expect(css).toContain('--radius-control: var(--token-radius-control);');
    expect(css).toContain('--text-h1: var(--token-text-h1);');
    expect(css).toContain('--text-h1--line-height: var(--token-leading-h1);');
    expect(css).toContain('--text-caption--line-height: var(--token-leading-caption);');
  });

  it('控件高度与布局尺寸进入 spacing 命名空间', () => {
    expect(css).toContain('--spacing-control-buyer: var(--token-height-buyer);');
    expect(css).toContain('--spacing-control-h5: var(--token-height-h5);');
    expect(css).toContain('--spacing-layout-sidebar: var(--token-layout-sidebar);');
    expect(css).toContain('--spacing-layout-drawer-1: var(--token-layout-drawer-1);');
    expect(css).toContain('--spacing-layout-dialog: var(--token-layout-dialog);');
  });

  it('动效与断点登记为普通变量', () => {
    expect(css).toContain('--token-duration-feedback: 160ms;');
    expect(css).toContain('--token-duration-reduced: 0ms;');
    expect(css).toContain('--token-viewport-1: 320px;');
  });

  it('拒绝非 4 倍数间距（防基线被污染）', () => {
    expect(() =>
      tokensToCss({ ...TOKENS, spacingPx: [4, 5] }),
    ).toThrowError(/4 的正整数倍/);
  });

  it('在库 tokens.css 与脚本输出一致（生成门禁的旁证）', () => {
    const committed = readFileSync(join(WEB_ROOT, 'src/styles/tokens.css'), 'utf8');
    expect(committed).toBe(css);
  });
});
