import { describe, expect, it } from 'vitest';

import { ApiError } from './ApiError';
import { presentApiError } from './presentation';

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

  it('409 → 状态冲突，按 Problem 的 retryable 提示', () => {
    const retryable = presentApiError(apiError('conflict', { status: 409, retryable: true }));
    expect(retryable.title).toBe('状态已变化');
    expect(retryable.retryable).toBe(true);
    expect(retryable.action).toBe('retry');
    const strict = presentApiError(apiError('conflict', { status: 409, retryable: false }));
    expect(strict.retryable).toBe(false);
  });

  it('422 → 展示服务端校验消息', () => {
    const presentation = presentApiError(
      apiError('validation', { status: 422, message: '邮箱格式不正确' }),
    );
    expect(presentation.title).toBe('提交内容未通过校验');
    expect(presentation.description).toContain('邮箱格式不正确');
    expect(presentation.action).toBe('none');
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

  it('脱敏：描述只含请求号，不含 URL / 堆栈', () => {
    const presentation = presentApiError(
      apiError('unexpected', { status: 400, message: 'bad input' }),
    );
    expect(presentation.description).not.toMatch(/https?:\/\//);
    expect(presentation.description).not.toMatch(/at /);
    expect(presentation.description).toContain('req-demo-0001');
  });
});
