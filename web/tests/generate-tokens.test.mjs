import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { tokensToCss } from '../scripts/generate-tokens.mjs';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PRODUCT_TOKENS_PATH = join(WEB_ROOT, 'design-tokens/tokens.json');

const TOKENS = JSON.parse(readFileSync(PRODUCT_TOKENS_PATH, 'utf8'));

describe('产品令牌源 web/design-tokens/tokens.json', () => {
  it('记录版本、状态与继承自 BL-1 v1.1.0 的变更摘要', () => {
    expect(TOKENS.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(TOKENS.status).toBe('confirmed');
    expect(String(TOKENS.$comment)).toContain('BL-1 v1.1.0');
  });

  it('品牌与状态色与 BL-1 v1.1.0 逐值一致（拍板 1 选 A：10 色 + surface 不变）', () => {
    const bl1 = JSON.parse(
      readFileSync(join(WEB_ROOT, '../docs/baseline/BL-1/B2B-UI-Tokens.json'), 'utf8'),
    );
    const unchanged = [
      'buyer',
      'buyerHover',
      'supplier',
      'supplierHover',
      'admin',
      'adminHover',
      'success',
      'warning',
      'danger',
      'focus',
      'surface',
    ];
    for (const name of unchanged) {
      expect(TOKENS.color[name], `color.${name}`).toBe(bl1.color[name]);
    }
  });
});

describe('tokensToCss：严格 schema 校验', () => {
  it('拒绝未知顶层组（防止设计意图被静默丢弃）', () => {
    expect(() => tokensToCss({ ...TOKENS, shadowNew: { x: '1px' } })).toThrowError(
      /未知顶层组/,
    );
  });

  it('拒绝同组 kebab 撞名（fooBar 与 fooBAR）', () => {
    expect(() =>
      tokensToCss({
        ...TOKENS,
        color: { ...TOKENS.color, fooBar: '#111111', fooBAR: '#222222' },
      }),
    ).toThrowError(/冲突/);
  });

  it('拒绝非法键名字符集（kebab 命名键 primary-soft）', () => {
    expect(() =>
      tokensToCss({ ...TOKENS, color: { ...TOKENS.color, 'primary-soft': '#ffffff' } }),
    ).toThrowError(/键名/);
  });

  it('拒绝空字符串颜色与未知别名目标', () => {
    expect(() =>
      tokensToCss({ ...TOKENS, color: { ...TOKENS.color, ink: '' } }),
    ).toThrowError(/颜色/);
    expect(() =>
      tokensToCss({ ...TOKENS, colorAliases: { ...TOKENS.colorAliases, primary: 'nope' } }),
    ).toThrowError(/别名/);
  });

  it('字号组要求正整数且行高不小于字号', () => {
    expect(() =>
      tokensToCss({ ...TOKENS, typePx: { ...TOKENS.typePx, body: [16, 14] } }),
    ).toThrowError(/行高/);
    expect(() =>
      tokensToCss({ ...TOKENS, typePx: { ...TOKENS.typePx, body: [16.5, 24] } }),
    ).toThrowError(/正整数/);
  });

  it('拒绝负数或非整数动效时长与层级', () => {
    expect(() =>
      tokensToCss({ ...TOKENS, motionMs: { ...TOKENS.motionMs, hover: -1 } }),
    ).toThrowError(/时长/);
    expect(() =>
      tokensToCss({ ...TOKENS, zIndex: { ...TOKENS.zIndex, dialog: 1.5 } }),
    ).toThrowError(/整数/);
  });

  it('拒绝非 4 倍数间距与负圆角（防基线被污染）', () => {
    expect(() => tokensToCss({ ...TOKENS, spacingPx: [4, 5] })).toThrowError(/4 的正整数倍/);
    expect(() =>
      tokensToCss({ ...TOKENS, radiusPx: { ...TOKENS.radiusPx, control: -2 } }),
    ).toThrowError(/圆角/);
  });

  it('拒绝未知别名或非法缓动/阴影空串', () => {
    expect(() => tokensToCss({ ...TOKENS, easing: { ...TOKENS.easing, standard: '' } })).toThrowError(
      /缓动/,
    );
    expect(() => tokensToCss({ ...TOKENS, shadow: { ...TOKENS.shadow, card: ' ' } })).toThrowError(
      /阴影/,
    );
  });
});

describe('tokensToCss：v2 输出（@theme inline 全命名空间）', () => {
  const css = tokensToCss(TOKENS);

  it('带禁手改声明头且指向产品令牌源', () => {
    expect(css).toContain('禁止手改');
    expect(css).toContain('web/design-tokens/tokens.json');
  });

  it('三端 soft 与 primary 别名族完整（拍板 1）', () => {
    expect(css).toContain('--token-color-primary-soft: var(--token-color-buyer-soft);');
    expect(css).toContain('--token-color-primary-foreground: var(--token-color-on-primary);');
    expect(css).toContain('--color-primary-soft: var(--token-color-primary-soft);');
    expect(css).toContain('--color-primary-foreground: var(--token-color-primary-foreground);');
    expect(css).toContain('--token-color-buyer-soft: #E7F3F1;');
    expect(css).toContain('--token-color-supplier-soft: #EBF2FB;');
    expect(css).toContain('--token-color-admin-soft: #F0EEFB;');
  });

  it('中性色为 Apple 取向冷灰（拍板 1）', () => {
    expect(css).toContain('--token-color-ink: #1D1D1F;');
    expect(css).toContain('--token-color-canvas: #F5F5F7;');
    expect(css).toContain('--token-color-line: #E5E7EB;');
    expect(css).toContain('--token-color-control: #86868B;');
    expect(css).toContain('--token-color-placeholder: #6E6E73;');
  });

  it('圆角升级为 10/12/16/20/999（拍板 2）', () => {
    expect(css).toContain('--token-radius-control: 10px;');
    expect(css).toContain('--token-radius-media: 12px;');
    expect(css).toContain('--token-radius-panel: 16px;');
    expect(css).toContain('--token-radius-overlay: 20px;');
    expect(css).toContain('--token-radius-badge: 999px;');
  });

  it('间距序列补充 20/40/80/96（拍板 2）', () => {
    expect(css).toContain('--spacing-5: 20px;');
    expect(css).toContain('--spacing-10: 40px;');
    expect(css).toContain('--spacing-20: 80px;');
    expect(css).toContain('--spacing-24: 96px;');
  });

  it('字号保留 6 组原值并补 h3/label/micro/metric（拍板 3）', () => {
    expect(css).toContain('--text-h1-compact: var(--token-text-h1-compact);');
    for (const name of ['h3', 'label', 'micro', 'metric']) {
      expect(css).toContain(`--text-${name}: var(--token-text-${name});`);
      expect(css).toContain(`--text-${name}--line-height: var(--token-leading-${name});`);
    }
    expect(css).toContain('--token-text-metric: 28px;');
  });

  it('零外部字体系统字体栈与字重（拍板 3，不含 emoji 字体）', () => {
    expect(css).toContain('--font-sans: var(--token-font-sans);');
    expect(css).toContain('PingFang SC');
    expect(css).not.toContain('Apple Color Emoji');
    expect(css).toContain('--font-weight-heading: var(--token-weight-heading);');
    expect(css).toContain('--token-weight-heading: 650;');
  });

  it('时长与缓动进入 @theme inline（修复 duration-feedback 不生成问题）', () => {
    expect(css).toContain(
      '--transition-duration-feedback: var(--token-duration-feedback);',
    );
    expect(css).toContain('--transition-duration-drawer: var(--token-duration-drawer);');
    expect(css).toContain('--ease-standard: var(--token-ease-standard);');
  });

  it('阴影与 z-index 使用 Tailwind 4 实测命名空间（拍板 5）', () => {
    expect(css).toContain('--shadow-card: var(--token-shadow-card);');
    expect(css).toContain('--shadow-popover: var(--token-shadow-popover);');
    expect(css).toContain('--shadow-dialog: var(--token-shadow-dialog);');
    expect(css).toContain('--z-index-dialog: var(--token-z-dialog);');
    expect(css).toContain('--z-index-alert: var(--token-z-alert);');
    expect(css).not.toContain('--z-dialog:');
  });

  it('图标尺寸与发丝线/玻璃/遮罩令牌可用（拍板 4/5）', () => {
    expect(css).toContain('--spacing-icon-sm: var(--token-icon-sm);');
    expect(css).toContain('--token-icon-stroke-width: 1.75;');
    expect(css).toContain('--token-color-glass: rgba(255, 255, 255, 0.82);');
    expect(css).toContain('--token-color-overlay: rgba(20, 43, 61, 0.36);');
  });

  it('断点以 @theme 输出 h5/compact（编译期媒体查询）', () => {
    expect(css).toContain('@theme {');
    expect(css).toContain('--breakpoint-h5: 360px;');
    expect(css).toContain('--breakpoint-compact: 600px;');
  });

  it('骨架动画只用透明度脉冲，不引入 tailwindcss-animate', () => {
    expect(css).toContain('--animate-skeleton: skeleton-pulse');
    expect(css).toContain('@keyframes skeleton-pulse');
    expect(css).toContain('opacity: 0.55;');
    expect(css).not.toContain('tailwindcss-animate');
  });

  it('输出 12 个语义排版 @utility 类（拍板 3）', () => {
    for (const name of [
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
    ]) {
      expect(css).toContain(`@utility ${name} {`);
    }
  });

  it('排版工具类只管字形几何，不锁文字颜色', () => {
    const utilityBlocks = css.slice(css.indexOf('@utility'));
    for (const block of utilityBlocks.split('@utility').slice(1)) {
      const body = block.split('}')[0] ?? '';
      expect(body).not.toMatch(/(^|[;{])\s*color:/);
    }
  });
});

describe('tokensToCss：确定性与产物一致', () => {
  it('同输入两次生成字节一致', () => {
    const a = tokensToCss(JSON.parse(JSON.stringify(TOKENS)));
    const b = tokensToCss(JSON.parse(JSON.stringify(TOKENS)));
    expect(a).toBe(b);
  });

  it('在库 tokens.css 与脚本输出一致（生成门禁的旁证）', () => {
    const committed = readFileSync(join(WEB_ROOT, 'src/styles/tokens.css'), 'utf8');
    expect(committed).toBe(tokensToCss(TOKENS));
  });
});

describe('CLI：--input/--output 仓库边界与 --check 幂等（05 规范 §3）', () => {
  const SCRIPT = join(WEB_ROOT, 'scripts/generate-tokens.mjs');

  it('--check 不一致时非零退出且不写文件', () => {
    const dir = mkdtempSync(join(WEB_ROOT, 'tests/.tmp-tokens-'));
    try {
      const input = join(dir, 'tokens.json');
      const output = join(dir, 'tokens.css');
      writeFileSync(input, JSON.stringify(TOKENS));
      execFileSync(process.execPath, [SCRIPT, '--input', input, '--output', output]);
      const before = readFileSync(output, 'utf8');
      const drifted = { ...TOKENS, radiusPx: { ...TOKENS.radiusPx, panel: 24 } };
      writeFileSync(input, JSON.stringify(drifted));
      const result = spawnSync(process.execPath, [
        SCRIPT,
        '--check',
        '--input',
        input,
        '--output',
        output,
      ]);
      expect(result.status).not.toBe(0);
      expect(readFileSync(output, 'utf8')).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('拒绝仓库外的 --input / --output 与符号链接逃逸', () => {
    const dir = mkdtempSync(join(WEB_ROOT, 'tests/.tmp-tokens-'));
    try {
      const input = join(dir, 'tokens.json');
      writeFileSync(input, JSON.stringify(TOKENS));
      const outside = '/tmp/hope-i1-tokens-outside.css';

      const run = (args) =>
        spawnSync(process.execPath, [SCRIPT, '--input', input, '--output', ...args]);

      expect(run([outside]).status).not.toBe(0);
      expect(existsSync(outside)).toBe(false);

      const link = join(dir, 'escape.css');
      symlinkSync(outside, link);
      expect(run([link]).status).not.toBe(0);
      expect(existsSync(outside)).toBe(false);

      const result = spawnSync(process.execPath, [SCRIPT, '--input', outside, '--output', input]);
      expect(result.status).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('type-* 工具类字距（01 §3.2 + 补遗 §5.1）', () => {
  it('12 个 type-* 全部显式输出 letter-spacing，5 个非零字距不被 normal 覆盖', () => {
    const css = tokensToCss(TOKENS);
    const expected = {
      'type-display': '--token-tracking-tight',
      'type-page': '--token-tracking-snug',
      'type-section': '--token-tracking-snug',
      'type-card': '--token-tracking-normal',
      'type-body': '--token-tracking-normal',
      'type-body-dense': '--token-tracking-normal',
      'type-button': '--token-tracking-normal',
      'type-label': '--token-tracking-label',
      'type-caption': '--token-tracking-normal',
      'type-micro': '--token-tracking-normal',
      'type-metric': '--token-tracking-snug',
      'type-code': '--token-tracking-normal',
    };
    for (const [name, tokenVar] of Object.entries(expected)) {
      const start = css.indexOf(`@utility ${name} {`);
      expect(start, name).toBeGreaterThanOrEqual(0);
      const block = css.slice(start, css.indexOf('}', start));
      expect(block).toContain(`letter-spacing: var(${tokenVar});`);
    }
    expect(css).toContain('--token-tracking-snug: -0.012em;');
  });
});
