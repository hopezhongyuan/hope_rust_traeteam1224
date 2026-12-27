/**
 * 后端 Problem 错误体解析（与 mall 的 app/mall/src/http/common/problem.rs 对齐）：
 * `{ request_id, code, message, retryable }`。
 */

export interface ProblemBody {
  readonly request_id: string;
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
}

export type ApiErrorKind =
  /** 401：未登录或会话失效 */
  | 'unauthenticated'
  /** 403：已登录但无权限（权限按钮隐藏不能替代服务端鉴权） */
  | 'forbidden'
  /** 409：状态冲突 */
  | 'conflict'
  /** 422：提交内容未通过校验 */
  | 'validation'
  /** 501：功能尚未开放 */
  | 'not_implemented'
  /** 5xx：服务端错误 */
  | 'server'
  /** 网络不可达 / 连接失败 */
  | 'network'
  /** 请求超时（客户端主动取消） */
  | 'timeout'
  /** 响应体不是合法 Problem（协议外响应） */
  | 'invalid_response'
  /** 其他 4xx */
  | 'unexpected';

export function kindForStatus(status: number): ApiErrorKind {
  switch (status) {
    case 401:
      return 'unauthenticated';
    case 403:
      return 'forbidden';
    case 409:
      return 'conflict';
    case 422:
      return 'validation';
    case 501:
      return 'not_implemented';
    default:
      return status >= 500 ? 'server' : 'unexpected';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解析 Problem 错误体；不是合法 Problem 时返回 null（调用方回退 invalid_response）。 */
export function parseProblemBody(raw: string): ProblemBody | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const { request_id, code, message, retryable } = parsed;
  if (
    typeof request_id !== 'string' ||
    typeof code !== 'string' ||
    typeof message !== 'string' ||
    typeof retryable !== 'boolean'
  ) {
    return null;
  }
  return { request_id, code, message, retryable };
}

/** 判定 AbortError 是否由外部信号发起（区别于超时）。 */
export function isExternalAbort(externalSignal: AbortSignal | undefined): boolean {
  return externalSignal?.aborted === true;
}
