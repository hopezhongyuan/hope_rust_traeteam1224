import { describe, expect, it } from 'vitest';

import { ApiError } from './ApiError';
import { BUSINESS_CODE_MESSAGES, businessCodeMessage, presentApiError } from './presentation';

function apiError(
  kind: ApiError['kind'],
  overrides: Partial<ConstructorParameters<typeof ApiError>[0]> = {},
): ApiError {
  return new ApiError({
    kind,
    status: null,
    requestId: 'req-demo-0001',
    code: 'demo_code',
    message: 'demo',
    retryable: false,
    ...overrides,
  });
}

describe('presentApiError：401/403/409/422/501/超时各有明确展示', () => {
  it('401 → 引导重新登录', () => {
    const presentation = presentApiError(apiError('unauthenticated', { status: 401 }));
    expect(presentation.title).toBe('登录已失效');
    expect(presentation.action).toBe('signin');
    expect(presentation.description).toContain('req-demo-0001');
  });

  it('403 → 明确无权限，不误导为可重试', () => {
    const presentation = presentApiError(apiError('forbidden', { status: 403 }));
    expect(presentation.title).toBe('没有访问权限');
    expect(presentation.retryable).toBe(false);
    expect(presentation.action).toBe('none');
    expect(presentation.description).toContain('权限');
  });

  it('409 → 状态冲突，白名单业务码给固定文案', () => {
    const whitelisted = presentApiError(
      apiError('conflict', {
        status: 409,
        code: 'VERSION_CONFLICT',
        message: 'version 7 != 9 internal db-state details',
        retryable: true,
      }),
    );
    expect(whitelisted.title).toBe('状态已变化');
    expect(whitelisted.retryable).toBe(true);
    expect(whitelisted.action).toBe('retry');
    // 不透出服务端 message
    expect(whitelisted.description).not.toContain('version 7');
    expect(whitelisted.description).toContain('已被他人更新');
    expect(whitelisted.description).toContain('req-demo-0001');
  });

  it('422 → 固定文案 + 请求号；服务端 message 绝不透出（脱敏红线）', () => {
    const presentation = presentApiError(
      apiError('validation', {
        status: 422,
        message: 'SQLSTATE 23514 at /internal/db/uri stack frame at line 42',
      }),
    );
    expect(presentation.title).toBe('提交内容未通过校验');
    expect(presentation.description).toContain('req-demo-0001');
    expect(presentation.description).not.toContain('SQLSTATE');
    expect(presentation.description).not.toMatch(/https?:\/\//);
    expect(presentation.description).not.toContain('line 42');
    expect(presentation.action).toBe('none');
  });

  it('422 携带 field_errors 时只提示字段数量，不透出字段内容', () => {
    const presentation = presentApiError(
      apiError('validation', {
        status: 422,
        fieldErrors: { quantity: '内部详情A', email: '内部详情B' },
        message: 'raw server detail',
      }),
    );
    expect(presentation.description).toContain('共 2 项待修正');
    expect(presentation.description).not.toContain('内部详情');
    expect(presentation.description).not.toContain('raw server detail');
  });

  it('业务码白名单映射（契约 components.Problem.code examples）', () => {
    for (const code of Object.keys(BUSINESS_CODE_MESSAGES)) {
      expect(businessCodeMessage(code)).not.toBeNull();
    }
    expect(businessCodeMessage('UNKNOWN_CODE_XYZ')).toBeNull();
    const stale = presentApiError(
      apiError('validation', { status: 422, code: 'QUOTE_STALE', message: 'leak' }),
    );
    expect(stale.description).toContain('报价已失效');
    expect(stale.description).not.toContain('leak');
  });

  it('unexpected / invalid_response → 固定文案 + 请求号，不含 URL 与堆栈', () => {
    for (const kind of ['unexpected', 'invalid_response'] as const) {
      const presentation = presentApiError(
        apiError(kind, { status: 400, message: 'bad input http://secret at /stack' }),
      );
      expect(presentation.description).not.toMatch(/https?:\/\//);
      expect(presentation.description).not.toContain('stack');
      expect(presentation.description).not.toContain('bad input');
      expect(presentation.description).toContain('req-demo-0001');
    }
  });

  it('501 → 功能未开放', () => {
    const presentation = presentApiError(apiError('not_implemented', { status: 501 }));
    expect(presentation.title).toBe('功能尚未开放');
    expect(presentation.retryable).toBe(false);
  });

  it('网络/超时 → 可重试', () => {
    for (const kind of ['network', 'timeout'] as const) {
      const presentation = presentApiError(apiError(kind));
      expect(presentation.retryable).toBe(true);
      expect(presentation.action).toBe('retry');
    }
  });
});
