/**
 * 设计令牌转换：docs/baseline/BL-1/B2B-UI-Tokens.json → CSS 变量 + Tailwind v4 主题扩展。
 *
 * 产物 web/src/styles/tokens.css 禁止手改；--check 模式校验产物与当前令牌一致（CI 门禁）。
 * 用法：node scripts/generate-tokens.mjs [--check]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GENERATED_BANNER =
  '/* 本文件由 web/scripts/generate-tokens.mjs 从 docs/baseline/BL-1/B2B-UI-Tokens.json 生成。禁止手改。 */';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS_JSON = join(WEB_ROOT, '../docs/baseline/BL-1/B2B-UI-Tokens.json');
const OUTPUT = join(WEB_ROOT, 'src/styles/tokens.css');

const kebab = (value) => value.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

/** 纯转换函数，供测试直接覆盖。 */
export function tokensToCss(tokens) {
  assertShape(tokens);
  const root = [];
  const theme = [];

  // 颜色：--token-color-* 原值入 :root；@theme inline 映射为 Tailwind 颜色工具类。
  for (const [name, value] of Object.entries(tokens.color)) {
    root.push(`  --token-color-${kebab(name)}: ${value};`);
    theme.push(`  --color-${kebab(name)}: var(--token-color-${kebab(name)});`);
  }
  // Surface 主色：组件统一用 bg-primary / hover:bg-primary-hover，由各入口按端覆写。
  root.push('  --token-color-primary: var(--token-color-buyer);');
  root.push('  --token-color-primary-hover: var(--token-color-buyer-hover);');
  theme.push('  --color-primary: var(--token-color-primary);');
  theme.push('  --color-primary-hover: var(--token-color-primary-hover);');

  // 间距：令牌为 4 的倍数（4..64px），与 Tailwind 基数 --spacing: 4px 一致，
  // 命名 spacing 同时登记为显式变量，供需要语义名处直接引用。
  for (const px of tokens.spacingPx) {
    if (!Number.isInteger(px) || px <= 0 || px % 4 !== 0) {
      throw new Error(`spacingPx 必须是 4 的正整数倍，收到 ${px}`);
    }
    root.push(`  --token-spacing-${px}: ${px}px;`);
    theme.push(`  --spacing-${px / 4}: ${px}px;`);
  }

  // 圆角：--radius-* → rounded-control / rounded-panel / rounded-badge。
  for (const [name, px] of Object.entries(tokens.radiusPx)) {
    root.push(`  --token-radius-${kebab(name)}: ${px}px;`);
    theme.push(`  --radius-${kebab(name)}: var(--token-radius-${kebab(name)});`);
  }

  // 字号：[字号, 行高] → text-h1 等工具类（含行高）。
  for (const [name, [size, lineHeight]] of Object.entries(tokens.typePx)) {
    root.push(`  --token-text-${kebab(name)}: ${size}px;`);
    root.push(`  --token-leading-${kebab(name)}: ${lineHeight}px;`);
    theme.push(`  --text-${kebab(name)}: var(--token-text-${kebab(name)});`);
    theme.push(`  --text-${kebab(name)}--line-height: var(--token-leading-${kebab(name)});`);
  }

  // 控件高度：→ --spacing-control-*（w-/h- 均可用，如 h-control-buyer）。
  for (const [name, px] of Object.entries(tokens.controlHeightPx)) {
    root.push(`  --token-height-${kebab(name)}: ${px}px;`);
    theme.push(`  --spacing-control-${kebab(name)}: var(--token-height-${kebab(name)});`);
  }

  // 布局尺寸：→ --spacing-*（w-sidebar、max-w-max-width 等）。
  for (const [name, value] of Object.entries(tokens.layoutPx)) {
    const values = Array.isArray(value) ? value : [value];
    values.forEach((px, index) => {
      const suffix = values.length > 1 ? `-${index + 1}` : '';
      root.push(`  --token-layout-${kebab(name)}${suffix}: ${px}px;`);
      theme.push(`  --spacing-layout-${kebab(name)}${suffix}: var(--token-layout-${kebab(name)}${suffix});`);
    });
  }

  // 动效时长：非工具类命名空间，登记为普通变量（transition-duration: var(--token-duration-*)）。
  for (const [name, ms] of Object.entries(tokens.motionMs)) {
    root.push(`  --token-duration-${kebab(name)}: ${ms}ms;`);
  }

  // 断点：viewportMinPx 登记为普通变量，供媒体查询按令牌引用；
  // 不覆写 Tailwind 默认 sm/md/lg 断点，避免破坏组件库通用语义。
  tokens.viewportMinPx.forEach((px, index) => {
    root.push(`  --token-viewport-${index + 1}: ${px}px;`);
  });

  return [
    GENERATED_BANNER,
    '',
    ':root {',
    ...root,
    '}',
    '',
    '@theme inline {',
    ...theme,
    '}',
    '',
  ].join('\n');
}

function assertShape(tokens) {
  for (const key of [
    'color',
    'spacingPx',
    'radiusPx',
    'typePx',
    'motionMs',
    'controlHeightPx',
    'viewportMinPx',
    'layoutPx',
  ]) {
    if (tokens[key] === undefined) throw new Error(`B2B-UI-Tokens.json 缺少 ${key}`);
  }
}

function main() {
  const check = process.argv.includes('--check');
  const css = tokensToCss(JSON.parse(readFileSync(TOKENS_JSON, 'utf8')));
  if (check) {
    const current = readFileSync(OUTPUT, 'utf8');
    if (current !== css) {
      console.error('generate-tokens: tokens.css 与基线令牌不一致，请运行 pnpm gen:tokens');
      process.exit(1);
    }
    console.log('generate-tokens: OK (tokens.css 与基线一致)');
    return;
  }
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, css);
  console.log(`generate-tokens: written ${OUTPUT}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
