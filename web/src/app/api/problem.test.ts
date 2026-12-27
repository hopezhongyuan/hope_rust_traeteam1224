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
