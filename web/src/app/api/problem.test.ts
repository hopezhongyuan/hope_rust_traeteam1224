import { describe, expect, it } from 'vitest';

import { kindForStatus, parseProblemBody } from './problem';

describe('parseProblemBody（与 mall problem.rs 对齐）', () => {
  it('解析合法 Problem', () => {
    expect(
      parseProblemBody(
        JSON.stringify({
          request_id: 'req-12345678',
          code: 'not_ready',
          message: '服务未就绪',
          retryable: true,
        }),
      ),
    ).toEqual({
      request_id: 'req-12345678',
      code: 'not_ready',
      message: '服务未就绪',
      retryable: true,
    });
  });

  it('可选业务字段（current_version/available_qty/field_errors/details）解析保留', () => {
    expect(
      parseProblemBody(
        JSON.stringify({
          request_id: 'req-opt-0001',
          code: 'STOCK_SHORT',
          message: '库存不足',
          retryable: false,
          current_version: 'v9',
          available_qty: 3,
          field_errors: { quantity: '数量超过可用库存' },
          details: { sku_id: 'sku-1', available_qty: 3 },
        }),
      ),
    ).toEqual({
      request_id: 'req-opt-0001',
      code: 'STOCK_SHORT',
      message: '库存不足',
      retryable: false,
      current_version: 'v9',
      available_qty: 3,
      field_errors: { quantity: '数量超过可用库存' },
      details: { sku_id: 'sku-1', available_qty: 3 },
    });
  });

  it('可选字段缺省不影响 Problem 成立；类型不符被忽略而非拒绝', () => {
    const base = {
      request_id: 'req-opt-0002',
      code: 'PRICE_CHANGED',
      message: '价格已变化',
      retryable: true,
    };
    expect(parseProblemBody(JSON.stringify(base))).toEqual(base);
    // 类型不符的可选字段被忽略，Problem 仍解析成功
    expect(
      parseProblemBody(JSON.stringify({ ...base, current_version: 9, available_qty: -1, field_errors: 'x' })),
    ).toEqual(base);
  });

  it('details 仅接受契约预期形状，非对象/形状不符一律丢弃', () => {
    const base = {
      request_id: 'req-det-0001',
      code: 'STOCK_SHORT',
      message: '库存不足',
      retryable: false,
    };
    // StockConflict 形状保留
    expect(
      parseProblemBody(
        JSON.stringify({ ...base, details: { sku_id: 'x', available_qty: 3 } }),
      )?.details,
    ).toEqual({ sku_id: 'x', available_qty: 3 });
    // Preview 形状保留
    expect(
      parseProblemBody(JSON.stringify({ ...base, details: { preview_id: 'p1' } }))?.details,
    ).toEqual({ preview_id: 'p1' });
    // 非对象 / 数组 / 未知形状丢弃
    expect(parseProblemBody(JSON.stringify({ ...base, details: 'leak' }))?.details).toBeUndefined();
    expect(parseProblemBody(JSON.stringify({ ...base, details: ['leak'] }))?.details).toBeUndefined();
    expect(parseProblemBody(JSON.stringify({ ...base, details: { other: 1 } }))?.details).toBeUndefined();
    expect(parseProblemBody(JSON.stringify({ ...base, details: null }))?.details).toBeUndefined();
  });

  it('拒绝非 JSON / 非 Problem 形状', () => {
    expect(parseProblemBody('<html>502</html>')).toBeNull();
    expect(parseProblemBody('')).toBeNull();
    expect(parseProblemBody('[]')).toBeNull();
    expect(parseProblemBody('null')).toBeNull();
    for (const broken of [
      {},
      { request_id: 1, code: 'c', message: 'm', retryable: true },
      { request_id: 'r', code: 2, message: 'm', retryable: true },
      { request_id: 'r', code: 'c', message: null, retryable: true },
      { request_id: 'r', code: 'c', message: 'm', retryable: 'yes' },
      { request_id: 'r', code: 'c', message: 'm' }, // 缺 retryable
    ]) {
      expect(parseProblemBody(JSON.stringify(broken))).toBeNull();
    }
  });
});

describe('kindForStatus：401/403/409/422/501 各有明确归类', () => {
  it('指定状态映射', () => {
    expect(kindForStatus(401)).toBe('unauthenticated');
    expect(kindForStatus(403)).toBe('forbidden');
    expect(kindForStatus(409)).toBe('conflict');
    expect(kindForStatus(422)).toBe('validation');
    expect(kindForStatus(501)).toBe('not_implemented');
  });

  it('5xx 归 server，其余 4xx 归 unexpected', () => {
    expect(kindForStatus(500)).toBe('server');
    expect(kindForStatus(503)).toBe('server');
    expect(kindForStatus(400)).toBe('unexpected');
    expect(kindForStatus(404)).toBe('unexpected');
  });
});
