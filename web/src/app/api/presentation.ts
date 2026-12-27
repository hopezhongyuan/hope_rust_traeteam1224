/**
 * 错误展示策略：401/403/409/422/501/超时/网络 各有明确呈现。
 * 脱敏红线：任何 kind 都不得把服务端 message / details / 堆栈 / URL 原样
 * 拼进用户可见文案；422 与 unexpected 使用固定文案 + 请求号，
 * 业务码走白名单映射（取值来自契约 components.Problem.code examples）。
 */
import { ApiError } from './ApiError';
import type { ApiErrorKind } from './problem';

export interface ErrorPresentation {
  title: string;
  description: string;
  /** 是否建议用户重试。 */
  retryable: boolean;
  /** 401 引导重新登录（跳当前端 /access），其余仅提示。 */
  action: 'signin' | 'retry' | 'none';
}

const TITLES: Record<ApiErrorKind, string> = {
  unauthenticated: '登录已失效',
  forbidden: '没有访问权限',
  conflict: '状态已变化',
  validation: '提交内容未通过校验',
  not_implemented: '功能尚未开放',
  server: '服务暂时不可用',
  network: '网络异常',
  timeout: '请求超时',
  invalid_response: '响应格式异常',
  unexpected: '请求失败',
};

/** 契约业务码白名单 → 固定用户文案（不在白名单内的一律用通用文案）。 */
export const BUSINESS_CODE_MESSAGES: Readonly<Record<string, string>> = {
  PRICE_CHANGED: '商品价格已更新，请刷新后重新确认',
  QUOTE_STALE: '报价已失效，请重新获取报价',
  STOCK_SHORT: '库存不足，请调整数量后重试',
  ROUTE_BLOCKED: '该线路暂不可用，请更换配送线路',
  VERSION_CONFLICT: '数据已被他人更新，请刷新后重试',
  IDEMPOTENCY_CONFLICT: '请勿重复提交，请刷新后查看最新状态',
};

export function businessCodeMessage(code: string): string | null {
  return BUSINESS_CODE_MESSAGES[code] ?? null;
}

function withRequestId(text: string, requestId: string): string {
  return requestId ? `${text}（请求号 ${requestId}）` : text;
}

export function presentApiError(error: ApiError): ErrorPresentation {
  const title = TITLES[error.kind];
  const requestId = error.requestId;
  switch (error.kind) {
    case 'unauthenticated':
      return {
        title,
        description: withRequestId('请重新登录后再继续', requestId),
        retryable: false,
        action: 'signin',
      };
    case 'forbidden':
      return {
        title,
        description: withRequestId('当前账号无权执行此操作，如需权限请联系管理员', requestId),
        retryable: false,
        action: 'none',
      };
    case 'conflict': {
      // 409：白名单业务码给固定文案，其余通用文案；不透出服务端 message。
      const business = businessCodeMessage(error.code);
      const description = business
        ? withRequestId(business, requestId)
        : withRequestId('数据已被其他人修改或状态冲突，请刷新后重试', requestId);
      return { title, description, retryable: error.retryable, action: 'retry' };
    }
    case 'validation': {
      // 422：固定文案 + 字段数量提示；字段提示仅来自白名单业务码或字段名计数，
      // 不透出服务端 message / details 内容。
      const business = businessCodeMessage(error.code);
      const fieldCount = error.fieldErrors ? Object.keys(error.fieldErrors).length : 0;
      const parts = [
        business ?? '请检查表单中标红的字段后重试',
        fieldCount > 0 ? `共 ${fieldCount} 项待修正` : '',
      ].filter(Boolean);
      return {
        title,
        description: withRequestId(parts.join('；'), requestId),
        retryable: false,
        action: 'none',
      };
    }
    case 'not_implemented':
      return {
        title,
        description: withRequestId('该功能在本阶段尚未开放', requestId),
        retryable: false,
        action: 'none',
      };
    case 'network':
    case 'timeout':
      return {
        title,
        description: withRequestId('请检查网络后重试', requestId),
        retryable: true,
        action: 'retry',
      };
    case 'server':
      return {
        title,
        description: withRequestId('请稍后重试', requestId),
        retryable: true,
        action: 'retry',
      };
    case 'invalid_response':
    case 'unexpected':
    default:
      // 兜底同样只给固定文案 + 请求号。
      return {
        title,
        description: withRequestId('请求无法完成，请稍后重试或刷新页面', requestId),
        retryable: error.retryable,
        action: error.retryable ? 'retry' : 'none',
      };
  }
}
