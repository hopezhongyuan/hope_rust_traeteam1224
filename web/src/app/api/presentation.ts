/**
 * 错误展示策略：401/403/409/422/501/超时/网络 各有明确呈现；
 * 展示文案只含请求号，不含 URL、堆栈等敏感信息（脱敏要求）。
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

export function presentApiError(error: ApiError): ErrorPresentation {
  const title = TITLES[error.kind];
  const detail = error.problemMessage.length > 0 ? error.problemMessage : error.code;
  const requestIdSuffix = error.requestId ? `（请求号 ${error.requestId}）` : '';
  switch (error.kind) {
    case 'unauthenticated':
      return {
        title,
        description: `请重新登录后再继续${requestIdSuffix}`,
        retryable: false,
        action: 'signin',
      };
    case 'forbidden':
      return {
        title,
        description: `当前账号无权执行此操作，如需权限请联系管理员${requestIdSuffix}`,
        retryable: false,
        action: 'none',
      };
    case 'conflict':
      return {
        title,
        description: `数据已被其他人修改或状态冲突，请刷新后重试${requestIdSuffix}`,
        retryable: error.retryable,
        action: 'retry',
      };
    case 'validation':
      return {
        title,
        description: `${detail}${requestIdSuffix}`,
        retryable: false,
        action: 'none',
      };
    case 'not_implemented':
      return {
        title,
        description: `该功能在本阶段尚未开放${requestIdSuffix}`,
        retryable: false,
        action: 'none',
      };
    case 'network':
    case 'timeout':
      return {
        title,
        description: `请检查网络后重试${requestIdSuffix}`,
        retryable: true,
        action: 'retry',
      };
    case 'server':
      return {
        title,
        description: `请稍后重试${requestIdSuffix}`,
        retryable: true,
        action: 'retry',
      };
    case 'invalid_response':
    case 'unexpected':
    default:
      return {
        title,
        description: `${detail}${requestIdSuffix}`,
        retryable: error.retryable,
        action: error.retryable ? 'retry' : 'none',
      };
  }
}
