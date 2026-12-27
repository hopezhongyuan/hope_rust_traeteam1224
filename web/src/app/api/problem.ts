/**
 * 后端 Problem 错误体解析（与 mall problem.rs 及契约 components.Problem 对齐）：
 * 必填 `{ request_id, code, message, retryable }`；
 * 可选业务字段 `current_version / available_qty / field_errors / details`
 * 解析保留但缺省/类型不符不参与合法性判定（不破坏回退规则）。
 */

export interface ProblemBody {
  readonly request_id: string;
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
  /** 不透明并发版本，原样回传（冲突场景）。 */
  readonly current_version?: string;
  /** 库存冲突场景的可用数量（整数最小单位）。 */
  readonly available_qty?: number;
  /** 422 字段级错误：字段名 → 提示（服务端脱敏文案）。 */
  readonly field_errors?: Readonly<Record<string, string>>;
  /** 结构化冲突详情（Preview | StockConflict），业务自行收窄。 */
  readonly details?: unknown;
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
  // 可选业务字段：类型匹配才保留，不匹配一律忽略，不影响 Problem 的成立。
  const body: ProblemBody = { request_id, code, message, retryable };
  // current_version：空串按缺失丢弃
  if (typeof parsed.current_version === 'string' && parsed.current_version.length > 0) {
    (body as { current_version?: string }).current_version = parsed.current_version;
  }
  if (
    typeof parsed.available_qty === 'number' &&
    Number.isInteger(parsed.available_qty) &&
    parsed.available_qty >= 0 &&
    parsed.available_qty <= Number.MAX_SAFE_INTEGER
  ) {
    (body as { available_qty?: number }).available_qty = parsed.available_qty;
  }
  if (isRecord(parsed.field_errors)) {
    const fieldErrors: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed.field_errors)) {
      if (typeof value === 'string') fieldErrors[key] = value;
    }
    (body as { field_errors?: Record<string, string> }).field_errors = fieldErrors;
  }
  if ('details' in parsed && parsed.details !== undefined) {
    const details = sanitizeDetails(parsed.details);
    if (details !== null) {
      (body as { details?: Record<string, unknown> }).details = details;
    }
  }
  return body;
}

/**
 * details 细粒度校验（契约 additionalProperties: false）：
 * - StockConflict：sku_id 非空字符串 + available_qty 非负安全整数，仅保留这两键；
 * - Preview：preview_id 非空字符串，其余仅按契约字段白名单与类型保留；
 * - 形状不符 / 未知字段（如 secret_url、sqlstate）一律裁掉或整条丢弃。
 */
function sanitizeDetails(details: unknown): Record<string, unknown> | null {
  if (typeof details !== 'object' || details === null || Array.isArray(details)) return null;
  const raw = details as Record<string, unknown>;
  if (
    typeof raw.sku_id === 'string' &&
    raw.sku_id.length > 0 &&
    typeof raw.available_qty === 'number' &&
    Number.isInteger(raw.available_qty) &&
    raw.available_qty >= 0 &&
    raw.available_qty <= Number.MAX_SAFE_INTEGER
  ) {
    return { sku_id: raw.sku_id, available_qty: raw.available_qty };
  }
  if (typeof raw.preview_id === 'string' && raw.preview_id.length > 0) {
    const sanitized: Record<string, unknown> = { preview_id: raw.preview_id };
    for (const key of ['version', 'route_status', 'terms', 'expires_at', 'ship_from'] as const) {
      const value = raw[key];
      if (typeof value === 'string' && value.length > 0) sanitized[key] = value;
    }
    if (Array.isArray(raw.lines)) sanitized.lines = raw.lines;
    if (Array.isArray(raw.methods)) sanitized.methods = raw.methods;
    if (
      typeof raw.totals === 'object' &&
      raw.totals !== null &&
      !Array.isArray(raw.totals)
    ) {
      sanitized.totals = raw.totals;
    }
    return sanitized;
  }
  return null;
}

/** 判定 AbortError 是否由外部信号发起（区别于超时）。 */
export function isExternalAbort(externalSignal: AbortSignal | undefined): boolean {
  return externalSignal?.aborted === true;
}
