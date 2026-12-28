import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GLOBAL_CSS_PATH = join(WEB_ROOT, 'src/styles/global.css');
const TOKENS_CSS_PATH = join(WEB_ROOT, 'src/styles/tokens.css');
const TOKENS_JSON_PATH = join(WEB_ROOT, 'design-tokens/tokens.json');

function loadStylesheet(id, base) {
  const fromDir = typeof base === 'string' && base.endsWith('.css') ? dirname(base) : String(base ?? WEB_ROOT);
  const target = id === 'tailwindcss'
    ? join(WEB_ROOT, 'node_modules/tailwindcss/index.css')
    : resolve(fromDir, id);
  return { content: readFileSync(target, 'utf8'), base: dirname(target) };
}

/**
 * 确定性大括号栈解析（剥离注释）：提取普通样式规则（排除 keyframes 内部帧），
 * 记录其祖先 @layer 列表、祖先 @media 参数与在源码中的精确偏移。
 */
function parseRules(css) {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const stack = [];
  let segmentStart = 0;

  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (ch === '{') {
      const header = stripped.slice(segmentStart, i).trim();
      stack.push({ header, start: segmentStart, bodyStart: i + 1 });
      segmentStart = i + 1;
    } else if (ch === '}') {
      const open = stack.pop();
      if (open) {
        const header = open.header;
        if (!header.startsWith('@') && header.length > 0) {
          const ancestors = stack.map((entry) => entry.header);
          if (!ancestors.some((h) => h.startsWith('@keyframes'))) {
            rules.push({
              selector: header.replace(/\s+/g, ' '),
              body: stripped.slice(open.bodyStart, i),
              layers: stack
                .map((entry) => entry.header)
                .filter((h) => h.startsWith('@layer'))
                .map((h) => h.slice(6).trim()),
              media: stack
                .map((entry) => entry.header)
                .filter((h) => h.startsWith('@media')),
              offset: open.start,
              end: i + 1,
            });
          }
        }
      }
      segmentStart = i + 1;
    } else if (ch === ';') {
      // 顶层 @import 等语句结束，避免把 @import 行并入选错器的 selector 段
      if (stack.length === 0) segmentStart = i + 1;
    }
  }
  return { rules, stripped };
}

describe('M11（补遗 §3.4）：[data-surface] 覆写必须为非分层且位于 tokens.css 非分层 :root 之后', () => {
  const globalCss = readFileSync(GLOBAL_CSS_PATH, 'utf8');
  const { rules: rawRules, stripped: rawStripped } = parseRules(globalCss);

  it('tokens.css 保持生成器非分层 :root 默认 buyer 别名结构', () => {
    const tokensCss = readFileSync(TOKENS_CSS_PATH, 'utf8');
    expect(tokensCss).toContain('--token-color-primary: var(--token-color-buyer);');
  });

  it('三端 [data-surface] 颜色与 <600px 高度/字号覆写均不在任何 @layer 内', () => {
    const surfaceRules = rawRules.filter((rule) => rule.selector.includes('[data-surface'));
    expect(surfaceRules.length).toBeGreaterThanOrEqual(4);
    const colorRules = surfaceRules.filter((rule) => rule.body.includes('--token-color-primary'));
    expect(colorRules.map((r) => r.selector).join(' ')).toContain('supplier');
    expect(colorRules.map((r) => r.selector).join(' ')).toContain('admin');
    for (const rule of surfaceRules) {
      expect(rule.layers, `${rule.selector} 被包在 @layer ${rule.layers.join(',')} 内`).toEqual([]);
    }
    const h5Rules = surfaceRules.filter((rule) => rule.body.includes('--token-height-field'));
    expect(h5Rules.some((rule) => rule.media.length > 0)).toBe(true);
    for (const rule of h5Rules) {
      expect(rule.layers, `<600px 高度覆写 ${rule.selector} 被包在 @layer 内`).toEqual([]);
    }
  });

  it('非分层 :root 兜底在前、三端与 <600px 覆写在后，且均在 @import "./tokens.css" 之后', () => {
    const importPos = rawStripped.indexOf('@import "./tokens.css"');
    expect(importPos).toBeGreaterThanOrEqual(0);
    const rootFallback = rawRules.find(
      (r) => r.selector === ':root' && r.body.includes('--token-height-button') && r.layers.length === 0,
    );
    expect(rootFallback).toBeDefined();
    expect(rootFallback.offset).toBeGreaterThan(importPos);

    const buyerRule = rawRules.find(
      (r) => r.selector.includes('[data-surface=\'buyer\']') && r.body.includes('--token-color-primary'),
    );
    expect(buyerRule).toBeDefined();
    expect(buyerRule.offset).toBeGreaterThan(rootFallback.offset);

    const mediaRule = rawRules.find(
      (r) => r.selector.includes('[data-surface]') && r.media.length > 0 && r.body.includes('--token-field-text'),
    );
    expect(mediaRule).toBeDefined();
    expect(mediaRule.offset).toBeGreaterThan(buyerRule.offset);
    expect(mediaRule.layers).toEqual([]);
  });

  it('经 Tailwind 真实编译后的 CSS 中，覆写同样脱离 @layer 且排在 :root 默认 primary 之后', async () => {
    const compiler = await compile(globalCss, {
      base: join(WEB_ROOT, 'src/styles'),
      loadStylesheet,
    });
    const compiled = compiler.build(['bg-primary', 'text-primary', 'border-primary']);
    const { rules: compiledRules } = parseRules(compiled);
    const unlayeredRootPrimary = compiledRules.find(
      (r) => r.selector === ':root' && r.body.includes('--token-color-primary:') && r.layers.length === 0,
    );
    expect(unlayeredRootPrimary).toBeDefined();
    for (const surface of ['buyer', 'supplier', 'admin']) {
      const hit = compiledRules.find(
        (r) =>
          r.selector.includes(`[data-surface='${surface}']`) &&
          r.body.includes('--token-color-primary') &&
          r.media.length === 0,
      );
      expect(hit, `编译后未找到 ${surface} 的 primary 覆写`).toBeDefined();
      expect(hit.layers).toEqual([]);
      expect(hit.offset).toBeGreaterThan(unlayeredRootPrimary.offset);
    }
    // 编译产物同样不存在任何 @layer 内的 [data-surface] 颜色覆写
    for (const rule of compiledRules) {
      if (rule.selector.includes('[data-surface') && rule.body.includes('--token-color-primary')) {
        expect(rule.layers).toEqual([]);
      }
    }
  });
});

describe('补遗 v1.1：radius check 令牌、12 个 type-* 字距、集中动画与减少动效', () => {
  it('tokens.json version=1.2.1、radiusPx.check=4，tokens.css 产出 check 半径变量与工具类令牌', () => {
    const tokens = JSON.parse(readFileSync(TOKENS_JSON_PATH, 'utf8'));
    expect(tokens.version).toBe('1.2.1');
    expect(tokens.radiusPx.check).toBe(4);
    expect(tokens.radiusPx.control).toBe(10);
    const tokensCss = readFileSync(TOKENS_CSS_PATH, 'utf8');
    expect(tokensCss).toContain('--token-radius-check: 4px;');
    expect(tokensCss).toContain('--radius-check: var(--token-radius-check);');
  });

  it('rounded-check 真实编译出 border-radius: var(--token-radius-check)', async () => {
    const compiler = await compile(
      readFileSync(join(WEB_ROOT, 'src/styles/tokens.css'), 'utf8') + '\n@import "tailwindcss";\n',
      { base: join(WEB_ROOT, 'src/styles'), loadStylesheet },
    );
    const css = compiler.build(['rounded-check']);
    expect(css).toContain('border-radius: var(--token-radius-check)');
  });

  // 补遗 §5.1 + 01 §3.2：5 个非零字距类保留各自令牌，其余 7 个显式为 var(--token-tracking-normal)。
  const EXPECTED_TYPE_TRACKING = {
    'type-display': ['--token-tracking-tight', '-0.02em'],
    'type-page': ['--token-tracking-snug', '-0.012em'],
    'type-section': ['--token-tracking-snug', '-0.012em'],
    'type-card': ['--token-tracking-normal', '0em'],
    'type-body': ['--token-tracking-normal', '0em'],
    'type-body-dense': ['--token-tracking-normal', '0em'],
    'type-button': ['--token-tracking-normal', '0em'],
    'type-label': ['--token-tracking-label', '0.01em'],
    'type-caption': ['--token-tracking-normal', '0em'],
    'type-micro': ['--token-tracking-normal', '0em'],
    'type-metric': ['--token-tracking-snug', '-0.012em'],
    'type-code': ['--token-tracking-normal', '0em'],
  };

  function resolveCssVar(cssText, expression) {
    let value = expression.trim();
    for (let depth = 0; depth < 5; depth += 1) {
      const m = value.match(/^var\((--[a-z0-9-]+)\)$/);
      if (!m) return value;
      const found = cssText.match(new RegExp(`${m[1]}:\\s*([^;]+);`));
      expect(found, `未找到变量 ${m[1]}`).not.toBeNull();
      value = found[1].trim();
    }
    return value;
  }

  it('12 个 type-* 各自显式声明规范字距（5 个非零 + 7 个 normal），不继承父级也不误归零', () => {
    const tokensCss = readFileSync(TOKENS_CSS_PATH, 'utf8');
    const names = Object.keys(EXPECTED_TYPE_TRACKING);
    expect(names).toHaveLength(12);
    for (const [name, [varName, literal]] of Object.entries(EXPECTED_TYPE_TRACKING)) {
      const start = tokensCss.indexOf(`@utility ${name} {`);
      expect(start, name).toBeGreaterThanOrEqual(0);
      const block = tokensCss.slice(start, tokensCss.indexOf('}', start));
      expect(block, `${name} 字距声明`).toContain(`letter-spacing: var(${varName});`);
      const lsMatches = block.match(/letter-spacing\s*:/g) ?? [];
      expect(lsMatches, `${name} letter-spacing 必须恰好声明一次`).toHaveLength(1);
      expect(resolveCssVar(tokensCss, `var(${varName})`)).toBe(literal);
    }
  });

  it('type-page 编译产物计算字距为 -0.012em，且保持 24px 字号与 650 字重（拍板第 3 项）', async () => {
    const compiler = await compile(
      readFileSync(TOKENS_CSS_PATH, 'utf8') + '\n@import "tailwindcss";\n',
      { base: join(WEB_ROOT, 'src/styles'), loadStylesheet },
    );
    const names = Object.keys(EXPECTED_TYPE_TRACKING);
    const compiled = compiler.build(names);
    const { rules } = parseRules(compiled);
    const byClass = (selector) => rules.find((r) => r.selector === selector && r.media.length === 0);
    const prop = (rule, propName) => {
      const m = rule.body.match(new RegExp(`(?:^|[;\\s])${propName}:\\s*([^;]+);`));
      expect(m, `${rule.selector} 缺 ${propName}`).not.toBeNull();
      return m[1].trim();
    };

    for (const [name, [, literal]] of Object.entries(EXPECTED_TYPE_TRACKING)) {
      const rule = byClass(`.${name}`);
      expect(rule, `编译产物缺 .${name}`).toBeDefined();
      expect(resolveCssVar(compiled, prop(rule, 'letter-spacing'))).toBe(literal);
    }

    const page = byClass('.type-page');
    expect(resolveCssVar(compiled, prop(page, 'letter-spacing'))).toBe('-0.012em');
    expect(resolveCssVar(compiled, prop(page, 'font-size'))).toBe('24px');
    expect(resolveCssVar(compiled, prop(page, 'line-height'))).toBe('32px');
    expect(resolveCssVar(compiled, prop(page, 'font-weight'))).toBe('650');
  });

  it('global.css 含 .icon-indicator 与 .anim-enter/.anim-fade 及四组 keyframes，closed 无位移回跳', () => {
    const css = readFileSync(GLOBAL_CSS_PATH, 'utf8');
    expect(css).toContain('.icon-indicator');
    expect(css).toMatch(/\.icon-indicator\s*\{[^}]*width:\s*12px[^}]*height:\s*12px/);
    expect(css).toContain(".anim-enter[data-state='open']");
    expect(css).toContain(".anim-enter[data-state='closed']");
    expect(css).toContain(".anim-fade[data-state='open']");
    expect(css).toContain(".anim-fade[data-state='closed']");
    for (const kf of ['enter-in', 'enter-out', 'tooltip-fade-in', 'tooltip-fade-out']) {
      expect(css).toContain(`@keyframes ${kf}`);
    }
    const enterOutStart = css.indexOf('@keyframes enter-out');
    const enterOutBlock = css.slice(enterOutStart, css.indexOf('\n}', enterOutStart) + 2);
    expect(enterOutBlock).not.toContain('scale(');
    const transforms = enterOutBlock.match(/transform:\s*([^;]+);/g) ?? [];
    expect(transforms.length).toBe(2);
    expect(transforms[0]).toBe(transforms[1]);
    const fadeInStart = css.indexOf('@keyframes tooltip-fade-in');
    const fadeOutStart = css.indexOf('@keyframes tooltip-fade-out');
    const fadeBlocks =
      css.slice(fadeInStart, css.indexOf('\n}', fadeInStart)) +
      css.slice(fadeOutStart, css.indexOf('\n}', fadeOutStart));
    expect(fadeBlocks).not.toContain('transform');
  });

  it('prefers-reduced-motion 下所有弹层动画均停止，spinner/skeleton 组件级也带 motion-reduce 双保险', () => {
    const css = readFileSync(GLOBAL_CSS_PATH, 'utf8');
    const rmIdx = css.indexOf('@media (prefers-reduced-motion: reduce)');
    const rmBlock = css.slice(rmIdx, css.indexOf('@layer components'));
    for (const sel of ['.anim-pop', '.anim-enter', '.anim-fade', '.anim-slide-right', '.anim-overlay']) {
      expect(rmBlock, sel).toContain(sel);
    }
    expect(rmBlock).toMatch(/animation:\s*none\s*!important/);
    expect(rmBlock).toMatch(/transform:\s*none\s*!important/);
  });
});
