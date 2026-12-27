import { describe, expect, it } from 'vitest';

import { jsonLiteralType } from '../scripts/generate-api.mjs';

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
