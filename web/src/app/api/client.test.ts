import { describe, expect, it } from 'vitest';

import { apiRequest, newRequestId, REQUEST_ID_HEADER } from './client';
import { ApiError, isApiError } from './ApiError';

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function problemBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    request_id: 'server-req-0001',
    code: 'some_code',
    message: '服务端消息',
    retryable: false,
    ...overrides,
  };
}

describe('请求号透传', () => {
  it('每个请求携带 x-request-id 请求头', async () => {
    let captured = '';
    await apiRequest({
      path: '/me',
      requestId: 'req-test-0001',
      fetchImpl: async (_input, init) => {
        captured = String(new Headers(init?.headers).get(REQUEST_ID_HEADER));
        return jsonResponse(200, { ok: true });
      },
    });
    expect(captured).toBe('req-test-0001');
  });

  it('自动生成的请求号满足服务端校验规则（8..=128，字母数字-_.）', () => {
    const id = newRequestId(() => 0.123456);
    expect(id.length).toBe(36);
    expect(/^[0-9a-z-]+$/.test(id)).toBe(true);
  });

  it('错误回填响应头请求号（服务端权威）', async () => {
    const error = await apiRequest({
      path: '/orders',
      requestId: 'client-req-0001',
      fetchImpl: async () =>
        jsonResponse(401, problemBody({ request_id: 'ignored-body-id' }), {
          [REQUEST_ID_HEADER]: 'server-header-id',
        }),
    }).catch((error: unknown) => error);
    expect(isApiError(error)).toBe(true);
    expect((error as ApiError).requestId).toBe('server-header-id');
  });
});

describe('Problem 错误体：401/403/409/422/501', () => {
  const cases: Array<[number, string]> = [
    [401, 'unauthenticated'],
    [403, 'forbidden'],
    [409, 'conflict'],
    [422, 'validation'],
    [501, 'not_implemented'],
  ];
  for (const [status, kind] of cases) {
    it(`HTTP ${status} → kind=${kind}，透传 code/message/retryable/request_id`, async () => {
      const error = await apiRequest({
        path: '/orders',
        fetchImpl: async () =>
          jsonResponse(
            status,
            problemBody({
              code: `code_${status}`,
              message: `消息${status}`,
              retryable: status === 409,
            }),
          ),
      }).catch((error: unknown) => error);
      expect(error).toBeInstanceOf(ApiError);
      const apiError = error as ApiError;
      expect(apiError.kind).toBe(kind);
      expect(apiError.status).toBe(status);
      expect(apiError.code).toBe(`code_${status}`);
      expect(apiError.problemMessage).toBe(`消息${status}`);
      expect(apiError.retryable).toBe(status === 409);
    });
  }

  it('错误体不是合法 Problem 时回退 invalid_problem_body 并保留请求号', async () => {
    const error = await apiRequest({
      path: '/x',
      requestId: 'client-req-0002',
      fetchImpl: async () => new Response('<html>boom</html>', { status: 502 }),
    }).catch((error: unknown) => error);
    const apiError = error as ApiError;
    expect(apiError.kind).toBe('server');
    expect(apiError.code).toBe('invalid_problem_body');
    expect(apiError.requestId).toBe('client-req-0002');
    expect(apiError.retryable).toBe(true);
  });
});

describe('成功响应', () => {
  it('200 JSON 解析为对象', async () => {
    const result = await apiRequest<{ value: number }>({
      path: '/me',
      fetchImpl: async () => jsonResponse(200, { value: 7 }),
    });
    expect(result).toEqual({ value: 7 });
  });

  it('204 / 空体返回 undefined', async () => {
    const result = await apiRequest({
      path: '/session',
      method: 'DELETE',
      fetchImpl: async () => new Response(null, { status: 204 }),
    });
    expect(result).toBeUndefined();
  });

  it('query 参数拼接', async () => {
    let url = '';
    await apiRequest({
      path: '/products',
      query: { page: 2, keyword: '螺栓', empty: undefined },
      fetchImpl: async (input) => {
        url = String(input);
        return jsonResponse(200, []);
      },
    });
    expect(url).toBe('/products?page=2&keyword=' + encodeURIComponent('螺栓'));
  });
});

describe('超时与取消', () => {
  it('超时触发 kind=timeout 且可重试', async () => {
    const error = await apiRequest({
      path: '/slow',
      timeoutMs: 20,
      fetchImpl: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    }).catch((error: unknown) => error);
    expect((error as ApiError).kind).toBe('timeout');
    expect((error as ApiError).retryable).toBe(true);
  });

  it('外部 signal 取消时向上抛原始原因，不误报为超时', async () => {
    const external = new AbortController();
    const pending = apiRequest({
      path: '/x',
      timeoutMs: 5000,
      signal: external.signal,
      fetchImpl: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    });
    external.abort();
    await expect(pending).rejects.toThrow(/aborted/i);
  });

  it('外部 signal 已中止时立即抛出且不发出请求', async () => {
    const external = new AbortController();
    external.abort();
    let fetchCalled = false;
    await expect(
      apiRequest({
        path: '/x',
        signal: external.signal,
        fetchImpl: async () => {
          fetchCalled = true;
          return jsonResponse(200, {});
        },
      }),
    ).rejects.toThrow(/aborted/i);
    expect(fetchCalled).toBe(false);
  });

  it('慢响应体同样受超时约束（定时器覆盖到 body 读取完成）', async () => {
    const error = await apiRequest({
      path: '/slow-body',
      timeoutMs: 30,
      requestId: 'req-slow-body-0001',
      fetchImpl: (_input, init) => {
        const signal = init?.signal;
        const hangingBody = {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: () =>
            new Promise<string>((_resolve, reject) => {
              signal?.addEventListener('abort', () =>
                reject(new DOMException('Aborted', 'AbortError')),
              );
            }),
        } as unknown as Response;
        return Promise.resolve(hangingBody);
      },
    }).catch((error: unknown) => error);
    expect((error as ApiError).kind).toBe('timeout');
    expect((error as ApiError).requestId).toBe('req-slow-body-0001');
  });

  it('fetch 网络异常 → kind=network', async () => {
    const error = await apiRequest({
      path: '/x',
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    }).catch((error: unknown) => error);
    expect((error as ApiError).kind).toBe('network');
    expect((error as ApiError).retryable).toBe(true);
  });
});
