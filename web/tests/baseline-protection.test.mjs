import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BL1_TOKENS_PATH = join(WEB_ROOT, '../docs/baseline/BL-1/B2B-UI-Tokens.json');

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

describe('D-10：BL-1 只读基线保护', () => {
  it('B2B-UI-Tokens.json 的 SHA256 与冻结清单一致', () => {
    const sums = readFileSync(join(WEB_ROOT, '../docs/baseline/BL-1/B2B-BL1.sha256'), 'utf8');
    const expected = sums
      .split('\n')
      .find((line) => line.trimEnd().endsWith('B2B-UI-Tokens.json'))
      ?.trim()
      .split(/\s+/)[0];
    expect(expected).toBeTruthy();
    expect(sha256(BL1_TOKENS_PATH)).toBe(expected);
  });

  it('BL-1 目录无任何文件被本任务改动（生成器不再以其为生产输入）', () => {
    const generator = readFileSync(join(WEB_ROOT, 'scripts/generate-tokens.mjs'), 'utf8');
    expect(generator).toContain('design-tokens/tokens.json');
    expect(generator).not.toContain('docs/baseline/BL-1/B2B-UI-Tokens.json');
  });
});
