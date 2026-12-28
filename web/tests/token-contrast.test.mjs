import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS = JSON.parse(readFileSync(join(WEB_ROOT, 'design-tokens/tokens.json'), 'utf8'));
const GLOBAL_CSS = readFileSync(join(WEB_ROOT, 'src/styles/global.css'), 'utf8');

/** WCAG 2.x 相对亮度与对比度。 */
function luminance(hex) {
  const value = hex.replace('#', '');
  const channels = [0, 2, 4].map((offset) => {
    const raw = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return raw <= 0.03928 ? raw / 12.92 : ((raw + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(foreground, background) {
  const l1 = luminance(foreground);
  const l2 = luminance(background);
  const [lighter, darker] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (lighter + 0.05) / (darker + 0.05);
}

const c = TOKENS.color;

describe('对比度硬性门禁（01 规范 §2.3）', () => {
  const textPairs45 = [
    ['ink on surface', c.ink, c.surface],
    ['ink on canvas', c.ink, c.canvas],
    ['muted on surface', c.muted, c.surface],
    ['muted on canvas', c.muted, c.canvas],
    ['muted on surfaceSecondary', c.muted, c.surfaceSecondary],
    ['placeholder on surface', c.placeholder, c.surface],
    ['disabledText on surfaceSecondary', c.disabledText, c.surfaceSecondary],
    ['buyer on buyerSoft', c.buyer, c.buyerSoft],
    ['supplier on supplierSoft', c.supplier, c.supplierSoft],
    ['admin on adminSoft', c.admin, c.adminSoft],
    ['onPrimary on buyer', c.onPrimary, c.buyer],
    ['onPrimary on supplier', c.onPrimary, c.supplier],
    ['onPrimary on admin', c.onPrimary, c.admin],
    ['success on successSoft', c.success, c.successSoft],
    ['warning on warningSoft', c.warning, c.warningSoft],
    ['danger on dangerSoft', c.danger, c.dangerSoft],
    ['danger on surface', c.danger, c.surface],
    ['focus on infoSoft', c.focus, c.infoSoft],
  ];

  it.each(textPairs45)('正文与标签 ≥4.5:1：%s', (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  const nonTextPairs3 = [
    ['control 输入边界 on surface', c.control, c.surface],
    ['focus 焦点环 on surface', c.focus, c.surface],
  ];

  it.each(nonTextPairs3)('非文本边界与焦点环 ≥3:1：%s', (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(3);
  });

  it('control 不再达标为文本色（禁止用于小字），placeholder 才是占位文字', () => {
    expect(contrastRatio(c.control, c.surface)).toBeLessThan(4.5);
    expect(contrastRatio(c.placeholder, c.surface)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('global.css 三端 surface 覆盖', () => {
  const surfaces = ['buyer', 'supplier', 'admin'];

  it.each(surfaces)('%s 端同时覆盖 primary / primary-hover / primary-soft', (surface) => {
    const block = GLOBAL_CSS.slice(
      GLOBAL_CSS.indexOf(`[data-surface='${surface}']`),
      GLOBAL_CSS.indexOf('}', GLOBAL_CSS.indexOf(`[data-surface='${surface}']`)),
    );
    expect(block).toContain('--token-color-primary:');
    expect(block).toContain('--token-color-primary-hover:');
    expect(block).toContain('--token-color-primary-soft:');
  });

  it('根字号固定 16px，不随后台 14px 缩放（01 规范 §3.1）', () => {
    expect(GLOBAL_CSS).toContain('font-size: var(--token-root-font-size)');
    expect(TOKENS.rootFontSizePx).toBe(16);
  });

  it('body 显式声明系统字体栈与墨色（拍板 3）', () => {
    expect(GLOBAL_CSS).toMatch(/body\s*{[^}]*font-family:\s*var\(--token-font-sans\)/s);
    expect(GLOBAL_CSS).toMatch(/body\s*{[^}]*color:\s*var\(--token-color-ink\)/s);
  });

  it('毛玻璃仅吸顶顶栏且带不透明回退（拍板 5）', () => {
    expect(GLOBAL_CSS).toContain('.glass-header');
    expect(GLOBAL_CSS).toContain('@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))');
    expect(GLOBAL_CSS).toContain('prefers-reduced-transparency');
  });

  it('软底色文字在三端运行时变量下保持 ≥4.5（直接断言三端配对）', () => {
    expect(contrastRatio(c.buyer, c.buyerSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.supplier, c.supplierSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.admin, c.adminSoft)).toBeGreaterThanOrEqual(4.5);
  });
});
