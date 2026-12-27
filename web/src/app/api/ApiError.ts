/**
 * ApiError：把 Problem / 网络层失败归一为带 kind 的错误对象。
 * kind 决定展示策略（见 presentation.ts），401/403/409/422/501 各有明确语义。
 */
export type { ApiErrorKind, ProblemBody, kindForStatus, parseProblemBody } from './problem';

import { ApiErrorKind } from './problem';

export interface ApiErrorInit {
  kind: ApiErrorKind;
  status: number | null;
  requestId: string;
  code: string;
  message: string;
  retryable: boolean;
  /** Problem 可选业务字段（契约 components.Problem）。 */
  currentVersion?: string;
  availableQty?: number;
  fieldErrors?: Readonly<Record<string, string>>;
  details?: unknown;
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly requestId: string;
  readonly code: string;
  readonly problemMessage: string;
  readonly retryable: boolean;
  readonly currentVersion: string | undefined;
  readonly availableQty: number | undefined;
  readonly fieldErrors: Readonly<Record<string, string>> | undefined;
  readonly details: unknown;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.kind = init.kind;
    this.status = init.status;
    this.requestId = init.requestId;
    this.code = init.code;
    this.problemMessage = init.message;
    this.retryable = init.retryable;
    this.currentVersion = init.currentVersion;
    this.availableQty = init.availableQty;
    this.fieldErrors = init.fieldErrors;
    this.details = init.details;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
