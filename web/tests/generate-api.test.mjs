import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { generateExpected, jsonLiteralType } from '../scripts/generate-api.mjs';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('生成物漂移门禁（测试不落盘，漂移必须失败）', () => {
  it('在库 api.d.ts / extensions.d.ts 与契约重新生成的结果逐字节一致', () => {
    const { apiDts, extensionsDts } = generateExpected();
    const committedApi = readFileSync(join(WEB_ROOT, 'src/generated/api.d.ts'), 'utf8');
    const committedExtensions = readFileSync(
      join(WEB_ROOT, 'src/generated/extensions.d.ts'),
      'utf8',
    );
    expect(committedApi).toBe(apiDts);
    expect(committedExtensions).toBe(extensionsDts);
  });
});

describe('jsonLiteralType（扩展索引类型序列化）', () => {
  it('基本类型', () => {
    expect(jsonLiteralType(null)).toBe('null');
    expect(jsonLiteralType('public')).toBe('"public"');
    expect(jsonLiteralType(3)).toBe('3');
    expect(jsonLiteralType(1.5)).toBe('1.5');
    expect(jsonLiteralType(true)).toBe('true');
  });

  it('数组与空数组', () => {
    expect(jsonLiteralType([])).toBe('readonly []');
    expect(jsonLiteralType(['a', 'b'])).toBe('readonly ["a", "b"]');
  });

  it('对象键序稳定', () => {
    expect(jsonLiteralType({ b: 1, a: 'x' })).toBe('{\n  "a": "x";\n  "b": 1;\n}');
    expect(jsonLiteralType({})).toBe('Record<string, never>');
  });

  it('嵌套结构', () => {
    const type = jsonLiteralType({ rules: [{ op: 'gte', value: 0 }] });
    expect(type).toContain('"rules": readonly [{');
    expect(type).toContain('"op": "gte"');
  });
});
