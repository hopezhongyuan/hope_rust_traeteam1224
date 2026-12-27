/**
 * 薄请求封装（D-08：类型来自 web/src/generated，本层只做横切关注点）：
 * - 请求号透传：每请求生成 x-request-id，服务端响应头回传的请求号优先回填错误体；
 * - 超时与取消：超时定时器覆盖到响应体读取完成；外部 signal 已中止时直接抛出、
 *   不发请求；外部中断全程可取消且不误报为超时；
 * - 授权失效与错误：非 2xx 统一解析 Problem，封装为 ApiError(kind)；
 * - 防旧响应覆盖新页面：调用方可传 signal，页面卸载即取消。
 * 重复提交的幂等由服务端保证，前端不做拦截。
 */
import { ApiError, type ApiErrorInit } from './ApiError';
import {
  isExternalAbort,
  kindForStatus,
  parseProblemBody,
  type ProblemBody,
} from './problem';

export const DEFAULT_TIMEOUT_MS = 15_000;
export const REQUEST_ID_HEADER = 'x-request-id';

export interface ApiRequestOptions {
  /** 契约路径，如 /orders（相对当前入口 Host，服务端按 Host 分域） */
  path: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** 外部取消信号（页面卸载、竞态控制）；触发后向上抛原始 AbortError。 */
  signal?: AbortSignal;
  /** 请求号注入（测试用）；缺省自动生成。 */
  requestId?: string;
  /** fetch 注入（测试用）。 */
  fetchImpl?: typeof fetch;
  /** 同源部署下通常留空；显式注入仅用于测试。 */
  baseUrl?: string;
}

export type QueryValue = NonNullable<ApiRequestOptions['query']>[string];

/** 请求号：与服务端 request_id 校验规则兼容（UUID 即合法）。 */
export function newRequestId(random: () => number = Math.random): string {
  const hex = (digits: number): string => {
    let out = '';
    for (let index = 0; index < digits; index += 1) {
      out += Math.floor(random() * 16).toString(16);
    }
    return out;
  };
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

function appendQuery(path: string, query: Record<string, QueryValue> | undefined): string {
  if (!query) return path;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded.length > 0 ? `${path}?${encoded}` : path;
}

function abortClassError(signal: AbortSignal | undefined, error: unknown): unknown {
  return signal?.reason ?? error;
}

export async function apiRequest<T = unknown>(options: ApiRequestOptions): Promise<T> {
  const {
    path,
    method = 'GET',
    query,
    body,
    headers,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    signal,
    requestId = newRequestId(),
    fetchImpl = fetch,
    baseUrl = '',
  } = options;

  // 已中止的外部信号：立即抛出，绝不发出请求。
  if (signal?.aborted) {
    throw signal.reason ?? new DOMException('Aborted', 'AbortError');
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);

  const cleanup = (): void => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  };

  // 失败归类：超时（含响应体阶段）/ 外部中止 / 网络异常。
  function mapFailure(error: unknown): never {
    cleanup();
    if (isExternalAbort(signal)) throw abortClassError(signal, error);
    if (timedOut) {
      throw new ApiError({
        kind: 'timeout',
        status: null,
        requestId,
        code: 'timeout',
        message: '请求超时',
        retryable: true,
      });
    }
    throw new ApiError({
      kind: 'network',
      status: null,
      requestId,
      code: 'network_error',
      message: '网络异常，请检查连接后重试',
      retryable: true,
    });
  }

  let response: Response;
  try {
    const hasBody = body !== undefined;
    response = await fetchImpl(`${baseUrl}${appendQuery(path, query)}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
        [REQUEST_ID_HEADER]: requestId,
      },
      ...(hasBody ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
  } catch (error) {
    mapFailure(error);
  }

  // 请求号回填：响应头 x-request-id（服务端权威）优先于错误体内的 request_id。
  const responseHeaderRequestId = response.headers.get(REQUEST_ID_HEADER);

  // 超时约束覆盖到响应体读取完成（慢响应体同样会被中止）。
  let rawBody: string;
  try {
    rawBody = await response.text();
  } catch (error) {
    mapFailure(error);
  }

  cleanup();

  if (response.ok) {
    if (response.status === 204 || rawBody.length === 0) return undefined as T;
    try {
      return JSON.parse(rawBody) as T;
    } catch {
      throw new ApiError({
        kind: 'invalid_response',
        status: response.status,
        requestId: responseHeaderRequestId ?? requestId,
        code: 'invalid_json',
        message: '响应不是合法 JSON',
        retryable: false,
      });
    }
  }

  const problem = parseProblemBody(rawBody);
  const status = response.status;
  if (problem) {
    throw problemError(status, problem, responseHeaderRequestId, requestId);
  }
  throw new ApiError({
    kind: kindForStatus(status),
    status,
    requestId: responseHeaderRequestId ?? requestId,
    code: 'invalid_problem_body',
    message: '服务返回了无法解析的错误体',
    retryable: status >= 500,
  });
}

function problemError(
  status: number,
  problem: ProblemBody,
  headerRequestId: string | null,
  clientRequestId: string,
): ApiError {
  const init: ApiErrorInit = {
    kind: kindForStatus(status),
    status,
    requestId: headerRequestId ?? (problem.request_id || clientRequestId),
    code: problem.code,
    message: problem.message,
    retryable: problem.retryable,
  };
  if (problem.current_version !== undefined) init.currentVersion = problem.current_version;
  if (problem.available_qty !== undefined) init.availableQty = problem.available_qty;
  if (problem.field_errors !== undefined) init.fieldErrors = problem.field_errors;
  if (problem.details !== undefined) init.details = problem.details;
  return new ApiError(init);
}
