import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC_ROOT = join(WEB_ROOT, 'src');

function listFiles(dir, extensionPattern) {
  const result = [];
  const walk = (current) => {
    for (const entry of readdirSync(current)) {
      const full = join(current, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (extensionPattern.test(entry) && !entry.endsWith('.test.tsx') && !entry.endsWith('.test.ts')) {
        result.push(full);
      }
    }
  };
  walk(dir);
  return result;
}

const sourceFiles = listFiles(SRC_ROOT, /\.(ts|tsx|css)$/);

const EMOJI_PATTERNS = [
  [/[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}]/u, 'emoji 象形/旗帜区段'],
  [/[\u{2600}-\u{27BF}]\u{FE0F}?/u, '易作 emoji 的符号区段'],
  [/\u{FE0F}/u, 'emoji 变体选择符'],
];

describe('源码级卫生门禁（04 规范 §12.4 / 05 §6）', () => {
  it('web/src 不使用 emoji 或变体选择符做图标', () => {
    const offenders = [];
    for (const file of sourceFiles) {
      const content = readFileSync(file, 'utf8');
      for (const [pattern, label] of EMOJI_PATTERNS) {
        if (pattern.test(content)) offenders.push(`${file}: ${label}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('components/ui 不出现字面字符 ✕/× 伪图标（改用 Icon name="close"）', () => {
    const uiDir = join(SRC_ROOT, 'components/ui');
    const offenders = [];
    for (const file of listFiles(uiDir, /\.tsx$/)) {
      if (file.endsWith('.test.tsx')) continue;
      const content = readFileSync(file, 'utf8');
      if (content.includes('\u2715') || content.includes('\u00D7')) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it('不再引用未生成 CSS 的 animate-in/out 家族（未引入 tailwindcss-animate）', () => {
    const offenders = [];
    for (const file of sourceFiles) {
      const content = readFileSync(file, 'utf8');
      if (/animate-in|animate-out|fade-in-0|zoom-in-95|slide-in-from|slide-out-to/.test(content)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('小字不再使用 text-control（对比度 <4.5，占位文字用 text-placeholder、描述用 text-muted）', () => {
    const offenders = sourceFiles.filter((file) => /(^|[^-])\btext-control\b/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('组件层不使用 Tailwind 默认大阴影 shadow-lg（按拍板 5 用 shadow-card/popover/dialog）', () => {
    const offenders = sourceFiles.filter((file) => /shadow-lg|shadow-xl|shadow-2xl/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('Button sm 尺寸不再使用 rounded-badge 胶囊（拍板 2：badge 圆角只留给胶囊徽标）', () => {
    const button = readFileSync(join(SRC_ROOT, 'components/ui/button.tsx'), 'utf8');
    expect(button).not.toContain('rounded-badge');
  });

  it('统一从封装 Icon 组件用图标（仅 icon.tsx 允许直接 import lucide-react）', () => {
    const offenders = [];
    for (const file of listFiles(join(SRC_ROOT, 'components/ui'), /\.tsx$/)) {
      const base = file.split('/').pop();
      if (base === 'icon.tsx' || base.endsWith('.test.tsx')) continue;
      if (/from 'lucide-react'/.test(readFileSync(file, 'utf8'))) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
