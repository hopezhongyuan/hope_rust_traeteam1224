/**
 * 设计令牌转换 v2：web/design-tokens/tokens.json → CSS 变量 + Tailwind v4 主题扩展。
 *
 * - BL-1 的 docs/baseline/BL-1/** 是逐字节只读镜像（D-10），本生成器不以它为生产输入；
 *   产品令牌源为 web/design-tokens/tokens.json（继承自 BL-1 v1.1.0，差异见其 $comment）。
 * - 产物 web/src/styles/tokens.css 禁止手改；--check 校验产物与令牌源一致（CI 门禁）。
 * - 严格 schema：未知顶层组、非法键名、同组 kebab 撞名、非法值一律报错，不静默丢弃设计意图。
 * - 用法：node scripts/generate-tokens.mjs [--check] [--input <仓库内路径>] [--output <仓库内路径>]
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const GENERATED_BANNER =
  '/* 本文件由 web/scripts/generate-tokens.mjs 从 web/design-tokens/tokens.json 生成。禁止手改。 */';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = join(WEB_ROOT, '..');
const DEFAULT_INPUT = join(WEB_ROOT, 'design-tokens/tokens.json');
const DEFAULT_OUTPUT = join(WEB_ROOT, 'src/styles/tokens.css');

const kebab = (value) => value.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
const KEY_PATTERN = /^[a-z][A-Za-z0-9]*$/;

/** 允许的顶层键全集：未知键拒绝，非元数据键全部必填并校验。 */
const META_SECTIONS = ['version', 'status', '$comment'];
const SECTIONS = [
  'baseUnitPx',
  'rootFontSizePx',
  'color',
  'colorAliases',
  'spacingPx',
  'radiusPx',
  'typePx',
  'fontFamily',
  'fontWeight',
  'tracking',
  'motionMs',
  'easing',
  'shadow',
  'zIndex',
  'glass',
  'iconSizePx',
  'iconStrokeWidth',
  'motionTiming',
  'controlHeightPx',
  'viewportMinPx',
  'breakpoints',
  'layoutPx',
];

const isInt = (value) => Number.isInteger(value);
const entriesOf = (tokens, section) => Object.entries(tokens[section]);

function assertKeyNames(section, entries) {
  const seen = new Map();
  for (const [key] of entries) {
    if (!KEY_PATTERN.test(key)) {
      throw new Error(
        `${section} 键名 "${key}" 不符合 camelCase 约定（^[a-z][A-Za-z0-9]*$），避免 kebab 分隔符撞名`,
      );
    }
    const normalized = kebab(key);
    const previous = seen.get(normalized);
    if (previous !== undefined) {
      throw new Error(
        `${section} 键 "${previous}" 与 "${key}" 的 kebab 转换冲突（${normalized}），请改名`,
      );
    }
    seen.set(normalized, key);
  }
}

const nonEmptyString = (section, key, value, label = '') => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(
      `${section}.${key} ${label}必须是非空字符串，收到 ${JSON.stringify(value)}`.replace(/\s+/g, ' ').trim(),
    );
  }
};

const positiveInts = (section, entries) => {
  for (const [key, value] of entries) {
    if (!isInt(value) || value <= 0) {
      throw new Error(`${section}.${key} 必须是正整数，收到 ${JSON.stringify(value)}`);
    }
  }
};

/** 纯校验：不合法立即抛错（含组存在性、键名与逐组取值规则）。 */
export function assertSchema(tokens) {
  for (const key of Object.keys(tokens)) {
    if (!SECTIONS.includes(key) && !META_SECTIONS.includes(key)) {
      throw new Error(`未知顶层组 "${key}"：生成器不会静默丢弃设计意图，请先扩展生成器 schema`);
    }
  }
  for (const section of SECTIONS) {
    if (tokens[section] === undefined) throw new Error(`tokens.json 缺少 ${section}`);
  }

  if (!isInt(tokens.baseUnitPx) || tokens.baseUnitPx <= 0) {
    throw new Error('baseUnitPx 必须是正整数');
  }
  if (!isInt(tokens.rootFontSizePx) || tokens.rootFontSizePx <= 0) {
    throw new Error('rootFontSizePx 必须是正整数');
  }

  assertKeyNames('color', entriesOf(tokens, 'color'));
  for (const [key, value] of entriesOf(tokens, 'color')) {
    nonEmptyString('color', key, value, '颜色');
  }

  assertKeyNames('colorAliases', entriesOf(tokens, 'colorAliases'));
  for (const [key, target] of entriesOf(tokens, 'colorAliases')) {
    if (tokens.color[target] === undefined) {
      throw new Error(`colorAliases.${key} 别名指向未知颜色 "${target}"`);
    }
  }

  if (!Array.isArray(tokens.spacingPx)) throw new Error('spacingPx 必须是数组');
  for (const px of tokens.spacingPx) {
    if (!isInt(px) || px <= 0 || px % tokens.baseUnitPx !== 0) {
      throw new Error(`spacingPx 必须是 ${tokens.baseUnitPx} 的正整数倍，收到 ${px}`);
    }
  }

  assertKeyNames('radiusPx', entriesOf(tokens, 'radiusPx'));
  for (const [key, value] of entriesOf(tokens, 'radiusPx')) {
    if (!isInt(value) || value < 0) {
      throw new Error(`radiusPx.${key} 圆角必须是非负整数，收到 ${JSON.stringify(value)}`);
    }
  }

  assertKeyNames('typePx', entriesOf(tokens, 'typePx'));
  for (const [key, pair] of entriesOf(tokens, 'typePx')) {
    const [size, lineHeight] = pair ?? [];
    if (!isInt(size) || size <= 0 || !isInt(lineHeight)) {
      throw new Error(`typePx.${key} 的 [字号, 行高] 必须是正整数，收到 ${JSON.stringify(pair)}`);
    }
    if (lineHeight < size) {
      throw new Error(`typePx.${key} 行高 ${lineHeight}px 不得小于字号 ${size}px`);
    }
  }

  assertKeyNames('fontFamily', entriesOf(tokens, 'fontFamily'));
  for (const [key, value] of entriesOf(tokens, 'fontFamily')) {
    nonEmptyString('fontFamily', key, value);
  }

  assertKeyNames('fontWeight', entriesOf(tokens, 'fontWeight'));
  for (const [key, value] of entriesOf(tokens, 'fontWeight')) {
    if (!isInt(value) || value < 1 || value > 1000) {
      throw new Error(`fontWeight.${key} 必须是 1..1000 的整数，收到 ${JSON.stringify(value)}`);
    }
  }

  assertKeyNames('tracking', entriesOf(tokens, 'tracking'));
  for (const [key, value] of entriesOf(tokens, 'tracking')) {
    nonEmptyString('tracking', key, value);
  }

  assertKeyNames('motionMs', entriesOf(tokens, 'motionMs'));
  for (const [key, value] of entriesOf(tokens, 'motionMs')) {
    if (!isInt(value) || value < 0) {
      throw new Error(`motionMs.${key} 必须是非负整数时长，收到 ${JSON.stringify(value)}`);
    }
  }

  assertKeyNames('easing', entriesOf(tokens, 'easing'));
  for (const [key, value] of entriesOf(tokens, 'easing')) {
    nonEmptyString('easing', key, value, '缓动曲线');
  }

  assertKeyNames('shadow', entriesOf(tokens, 'shadow'));
  for (const [key, value] of entriesOf(tokens, 'shadow')) {
    nonEmptyString('shadow', key, value, '阴影');
  }

  assertKeyNames('zIndex', entriesOf(tokens, 'zIndex'));
  for (const [key, value] of entriesOf(tokens, 'zIndex')) {
    if (!isInt(value) || value < 0) {
      throw new Error(`zIndex.${key} 必须是非负整数层级，收到 ${JSON.stringify(value)}`);
    }
  }

  positiveInts('glass', entriesOf(tokens, 'glass'));
  positiveInts('iconSizePx', entriesOf(tokens, 'iconSizePx'));

  if (typeof tokens.iconStrokeWidth !== 'number' || tokens.iconStrokeWidth <= 0) {
    throw new Error(`iconStrokeWidth 必须是正数，收到 ${JSON.stringify(tokens.iconStrokeWidth)}`);
  }

  positiveInts('motionTiming', entriesOf(tokens, 'motionTiming'));
  positiveInts('controlHeightPx', entriesOf(tokens, 'controlHeightPx'));

  if (!Array.isArray(tokens.viewportMinPx)) throw new Error('viewportMinPx 必须是数组');
  for (const px of tokens.viewportMinPx) {
    if (!isInt(px) || px <= 0) {
      throw new Error(`viewportMinPx 必须是正整数，收到 ${JSON.stringify(px)}`);
    }
  }

  positiveInts('breakpoints', entriesOf(tokens, 'breakpoints'));

  assertKeyNames('layoutPx', entriesOf(tokens, 'layoutPx'));
  for (const [key, value] of entriesOf(tokens, 'layoutPx')) {
    const values = Array.isArray(value) ? value : [value];
    if (values.some((px) => !isInt(px) || px <= 0)) {
      throw new Error(`layoutPx.${key} 必须是正整数或正整数数组，收到 ${JSON.stringify(value)}`);
    }
  }
}

/** 语义排版工具类：只负责字形几何，不锁文字颜色；颜色由组件基元配对。 */
const TYPE_UTILITIES = [
  { name: 'type-display', size: '--token-text-h1', leading: '--token-leading-h1', weight: '--token-weight-heading', tracking: '--token-tracking-tight', textWrap: 'balance' },
  { name: 'type-page', size: '--token-text-h1-compact', leading: '--token-leading-h1-compact', weight: '--token-weight-heading', tracking: '--token-tracking-snug', textWrap: 'balance' },
  { name: 'type-section', size: '--token-text-h2', leading: '--token-leading-h2', weight: '--token-weight-semibold', tracking: '--token-tracking-snug', textWrap: 'balance' },
  { name: 'type-card', size: '--token-text-h3', leading: '--token-leading-h3', weight: '--token-weight-semibold', tracking: '--token-tracking-normal', textWrap: 'pretty' },
  { name: 'type-body', size: '--token-text-body', leading: '--token-leading-body', weight: '--token-weight-regular', tracking: '--token-tracking-normal', textWrap: 'pretty' },
  { name: 'type-body-dense', size: '--token-text-backend', leading: '--token-leading-backend', weight: '--token-weight-regular', tracking: '--token-tracking-normal', textWrap: 'pretty' },
  { name: 'type-button', size: '--token-text-backend', leading: '--token-leading-backend', weight: '--token-weight-medium', tracking: '--token-tracking-normal' },
  { name: 'type-label', size: '--token-text-label', leading: '--token-leading-label', weight: '--token-weight-medium', tracking: '--token-tracking-label' },
  { name: 'type-caption', size: '--token-text-caption', leading: '--token-leading-caption', weight: '--token-weight-regular', tracking: '--token-tracking-normal', textWrap: 'pretty' },
  { name: 'type-micro', size: '--token-text-micro', leading: '--token-leading-micro', weight: '--token-weight-medium', tracking: '--token-tracking-normal' },
  { name: 'type-metric', size: '--token-text-metric', leading: '--token-leading-metric', weight: '--token-weight-heading', tracking: '--token-tracking-snug', extra: ['font-variant-numeric: tabular-nums;', 'white-space: nowrap;'] },
];

function renderTypeUtilities() {
  // 12 个 type-* 各自显式声明规范字距（5 个非零 + 7 个 normal），避免继承父级字距（补遗 §5.1）。
  const blocks = TYPE_UTILITIES.map(({ name, size, leading, weight, tracking, textWrap, extra }) => {
    const lines = [
      `@utility ${name} {`,
      `  font-size: var(${size});`,
      `  line-height: var(${leading});`,
      `  font-weight: var(${weight});`,
      `  letter-spacing: var(${tracking});`,
    ];
    if (textWrap) lines.push(`  text-wrap: ${textWrap};`);
    if (extra) lines.push(...extra.map((line) => `  ${line}`));
    lines.push('}');
    return lines.join('\n');
  });
  blocks.push(
    [
      '@utility type-code {',
      '  font-family: var(--token-font-mono);',
      '  font-size: var(--token-text-backend);',
      '  line-height: var(--token-leading-backend);',
      '  letter-spacing: var(--token-tracking-normal);',
      '  overflow-wrap: anywhere;',
      '}',
    ].join('\n'),
  );
  return blocks.join('\n');
}

/** 纯转换函数，供测试直接覆盖。 */
export function tokensToCss(tokens) {
  assertSchema(tokens);
  const root = [];
  const theme = [];

  root.push(`  --token-root-font-size: ${tokens.rootFontSizePx}px;`);

  // 颜色：--token-color-* 原值入 :root；@theme inline 映射为 Tailwind 颜色工具类。
  for (const [name, value] of entriesOf(tokens, 'color')) {
    root.push(`  --token-color-${kebab(name)}: ${value};`);
    theme.push(`  --color-${kebab(name)}: var(--token-color-${kebab(name)});`);
  }
  // 端主色别名族：primary/-hover/-soft/-foreground 由入口 data-surface 按端覆写 soft 及取值。
  for (const [name, target] of entriesOf(tokens, 'colorAliases')) {
    root.push(`  --token-color-${kebab(name)}: var(--token-color-${kebab(target)});`);
    theme.push(`  --color-${kebab(name)}: var(--token-color-${kebab(name)});`);
  }

  // 间距：令牌为基数的倍数，与 Tailwind --spacing 基础变量一致。
  for (const px of tokens.spacingPx) {
    root.push(`  --token-spacing-${px}: ${px}px;`);
    theme.push(`  --spacing-${px / tokens.baseUnitPx}: ${px}px;`);
  }

  // 圆角：--radius-* → rounded-check / rounded-control / rounded-media / rounded-panel / rounded-overlay / rounded-badge。
  for (const [name, px] of entriesOf(tokens, 'radiusPx')) {
    root.push(`  --token-radius-${kebab(name)}: ${px}px;`);
    theme.push(`  --radius-${kebab(name)}: var(--token-radius-${kebab(name)});`);
  }

  // 字号：[字号, 行高] → text-* 工具类（含行高）。
  for (const [name, [size, lineHeight]] of entriesOf(tokens, 'typePx')) {
    root.push(`  --token-text-${kebab(name)}: ${size}px;`);
    root.push(`  --token-leading-${kebab(name)}: ${lineHeight}px;`);
    theme.push(`  --text-${kebab(name)}: var(--token-text-${kebab(name)});`);
    theme.push(`  --text-${kebab(name)}--line-height: var(--token-leading-${kebab(name)});`);
  }

  // 字体栈与字重/字距：显式 --font-*、--font-weight-*、--tracking-* 命名空间。
  for (const [name, value] of entriesOf(tokens, 'fontFamily')) {
    root.push(`  --token-font-${kebab(name)}: ${value};`);
    theme.push(`  --font-${kebab(name)}: var(--token-font-${kebab(name)});`);
  }
  for (const [name, value] of entriesOf(tokens, 'fontWeight')) {
    root.push(`  --token-weight-${kebab(name)}: ${value};`);
    theme.push(`  --font-weight-${kebab(name)}: var(--token-weight-${kebab(name)});`);
  }
  for (const [name, value] of entriesOf(tokens, 'tracking')) {
    root.push(`  --token-tracking-${kebab(name)}: ${value};`);
    theme.push(`  --tracking-${kebab(name)}: var(--token-tracking-${kebab(name)});`);
  }

  // 动效：同时输出 :root 普通变量与 @theme inline 的 --transition-duration-*，
  // 让 duration-feedback 等类真实存在（修复 v1 只写 token 变量导致类失效的问题）。
  for (const [name, ms] of entriesOf(tokens, 'motionMs')) {
    root.push(`  --token-duration-${kebab(name)}: ${ms}ms;`);
    theme.push(`  --transition-duration-${kebab(name)}: var(--token-duration-${kebab(name)});`);
  }

  // 缓动曲线与阴影：ease-* / shadow-* 命名空间。
  for (const [name, value] of entriesOf(tokens, 'easing')) {
    root.push(`  --token-ease-${kebab(name)}: ${value};`);
    theme.push(`  --ease-${kebab(name)}: var(--token-ease-${kebab(name)});`);
  }
  for (const [name, value] of entriesOf(tokens, 'shadow')) {
    root.push(`  --token-shadow-${kebab(name)}: ${value};`);
    theme.push(`  --shadow-${kebab(name)}: var(--token-shadow-${kebab(name)});`);
  }

  // 层级：Tailwind 4 实测命名空间是 --z-index-*（--z-* 不会生成 z-dialog 等类）。
  for (const [name, value] of entriesOf(tokens, 'zIndex')) {
    root.push(`  --token-z-${kebab(name)}: ${value};`);
    theme.push(`  --z-index-${kebab(name)}: var(--token-z-${kebab(name)});`);
  }

  // 毛玻璃参数（仅吸顶顶栏使用）与图标尺寸/描边、骨架节奏。
  root.push(`  --token-glass-blur: ${tokens.glass.blurPx}px;`);
  root.push(`  --token-glass-saturate: ${tokens.glass.saturatePct}%;`);
  for (const [name, px] of entriesOf(tokens, 'iconSizePx')) {
    root.push(`  --token-icon-${kebab(name)}: ${px}px;`);
    theme.push(`  --spacing-icon-${kebab(name)}: var(--token-icon-${kebab(name)});`);
  }
  root.push(`  --token-icon-stroke-width: ${tokens.iconStrokeWidth};`);
  for (const [name, ms] of entriesOf(tokens, 'motionTiming')) {
    root.push(`  --token-motion-${kebab(name).replace(/-ms$/, '')}: ${ms}ms;`);
  }

  // 控件高度：→ --spacing-control-*（h-/w- 均可用，如 h-control-buyer）。
  for (const [name, px] of entriesOf(tokens, 'controlHeightPx')) {
    root.push(`  --token-height-${kebab(name)}: ${px}px;`);
    theme.push(`  --spacing-control-${kebab(name)}: var(--token-height-${kebab(name)});`);
  }

  // 布局尺寸：数组键用 -1/-2 后缀（w-layout-drawer-1/2）。
  for (const [name, value] of entriesOf(tokens, 'layoutPx')) {
    const values = Array.isArray(value) ? value : [value];
    values.forEach((px, index) => {
      const suffix = values.length > 1 ? `-${index + 1}` : '';
      root.push(`  --token-layout-${kebab(name)}${suffix}: ${px}px;`);
      theme.push(
        `  --spacing-layout-${kebab(name)}${suffix}: var(--token-layout-${kebab(name)}${suffix});`,
      );
    });
  }

  // 断点：viewportMinPx 只作只读参考变量（媒体查询条件中不能引用自定义属性）。
  tokens.viewportMinPx.forEach((px, index) => {
    root.push(`  --token-viewport-${index + 1}: ${px}px;`);
  });

  const breakpointLines = entriesOf(tokens, 'breakpoints').map(
    ([name, px]) => `  --breakpoint-${kebab(name)}: ${px}px;`,
  );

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
    '@theme {',
    ...breakpointLines,
    '}',
    '',
    '@theme {',
    '  --animate-skeleton: skeleton-pulse var(--token-duration-skeleton-pulse) var(--token-ease-standard) infinite;',
    '  @keyframes skeleton-pulse {',
    '    0%, 100% { opacity: 1; }',
    '    50% { opacity: 0.55; }',
    '  }',
    '}',
    '',
    '@theme {',
    '  --animate-spinner: icon-spin var(--token-duration-spinner) var(--token-ease-linear) infinite;',
    '  @keyframes icon-spin {',
    '    to { transform: rotate(360deg); }',
    '  }',
    '}',
    '',
    renderTypeUtilities(),
    '',
  ].join('\n');
}

/** --input/--output 解析后限制在仓库根内，拒绝符号链接逃逸（安全边界）。 */
export function resolveWithinRepo(candidate, label = '路径') {
  const repoReal = realpathSync(REPO_ROOT);
  const resolved = resolve(candidate);
  if (resolved !== repoReal && !resolved.startsWith(repoReal + sep)) {
    throw new Error(`${label} 必须位于仓库内（${relative(repoReal, resolved) || '.'}）：${candidate}`);
  }
  let probe = resolved;
  while (!existsSync(probe)) probe = dirname(probe);
  const probeReal = realpathSync(probe);
  if (!probeReal.startsWith(repoReal + sep)) {
    throw new Error(`${label} 经符号链接逃逸仓库边界：${candidate}`);
  }
  let stat = null;
  try {
    stat = lstatSync(resolved);
  } catch {
    // 目标不存在：不存在符号链接逃逸问题。
  }
  if (stat?.isSymbolicLink()) {
    throw new Error(`${label} 不允许是符号链接：${candidate}`);
  }
  return resolved;
}

function parseArgs(argv) {
  const take = (flag) => {
    const index = argv.indexOf(flag);
    if (index < 0) return undefined;
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`${flag} 需要路径参数`);
    return value;
  };
  return {
    check: argv.includes('--check'),
    input: take('--input'),
    output: take('--output'),
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const input = args.input ? resolveWithinRepo(args.input, '--input') : DEFAULT_INPUT;
  const output = args.output ? resolveWithinRepo(args.output, '--output') : DEFAULT_OUTPUT;
  const css = tokensToCss(JSON.parse(readFileSync(input, 'utf8')));
  if (args.check) {
    const current = readFileSync(output, 'utf8');
    if (current !== css) {
      console.error('generate-tokens: tokens.css 与 web/design-tokens/tokens.json 不一致，请运行 pnpm gen:tokens');
      process.exit(1);
    }
    console.log('generate-tokens: OK (tokens.css 与产品令牌源一致)');
    return;
  }
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, css);
  console.log(`generate-tokens: written ${output}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
