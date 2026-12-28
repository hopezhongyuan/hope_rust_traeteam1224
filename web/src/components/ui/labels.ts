import { configuredHosts, normalizeHost, resolveSurface } from '@/app/hosts';

/**
 * 共享基础组件的可配置文案表（M7 / B-4 / 02 §3 / 04 §6.2、§7.2、§8、§10）。
 * 按端给默认值：buyer 默认英文；supplier / admin 默认简体中文。
 * 默认 surface 统一走 resolveLabelSurface（显式 prop > 根 data-surface > Host 推导），不再写死 buyer。
 * 任何文案都可通过组件 labels 或具体 label prop 覆盖，基元源码不锁死中文。
 */
export type LabelSurface = 'buyer' | 'supplier' | 'admin';

export interface PrimitiveLabels {
  close: string;
  closeDetails: string;
  closeNotification: string;
  requestId: string;
  copyRequestId: string;
  retry: string;
  loading: string;
  loadingList: string;
  loadingData: string;
  prevPage: string;
  nextPage: string;
  perPage: string;
  pageLoading: string;
  endOfResults: string;
  /** 首段非空摘要模板，支持 {count}；整句只表达一次首段语义，不再叠「（当前为结果首段）」。 */
  firstSegmentSummary: string;
  /** 首段空集摘要（空态本身已说明原因）。 */
  firstSegmentEmpty: string;
  /** 非首段本页条数模板，支持 {count}。 */
  pageSummary: string;
  copy: string;
  copied: string;
  manualCopy: string;
  /** Radix Toast 读屏播报前缀（ToastProvider label，中文端本地化不带英文 Notification）。 */
  toastLabel: string;
  /** Toast 视口 region aria-label，{hotkey} 由 Radix 替换。 */
  toastViewportLabel: string;
  timeoutTitle: string;
  timeoutDescription: string;
}

const EN_LABELS: PrimitiveLabels = {
  close: 'Close',
  closeDetails: 'Close details',
  closeNotification: 'Dismiss notification',
  requestId: 'Request ID',
  copyRequestId: 'Copy request ID',
  retry: 'Retry',
  loading: 'Loading',
  loadingList: 'Loading list',
  loadingData: 'Loading data',
  prevPage: 'Previous',
  nextPage: 'Next',
  perPage: 'Rows per page',
  pageLoading: 'Loading page…',
  endOfResults: 'End of current results',
  firstSegmentSummary: 'First segment · {count} items',
  firstSegmentEmpty: 'First segment',
  pageSummary: '{count} items on this page',
  copy: 'Copy',
  copied: 'Copied',
  manualCopy: 'Copy manually',
  toastLabel: 'Notification',
  toastViewportLabel: 'Notifications ({hotkey})',
  timeoutTitle: 'Request timed out',
  timeoutDescription: 'The request took longer than {seconds} seconds. Retry to load again.',
};

const ZH_LABELS: PrimitiveLabels = {
  close: '关闭',
  closeDetails: '关闭详情',
  closeNotification: '关闭通知',
  requestId: '请求号',
  copyRequestId: '复制请求号',
  retry: '重试',
  loading: '加载中',
  loadingList: '正在加载列表',
  loadingData: '正在加载数据',
  prevPage: '上一页',
  nextPage: '下一页',
  perPage: '每页条数',
  pageLoading: '正在翻页…',
  endOfResults: '已到当前结果末尾',
  firstSegmentSummary: '当前显示首段结果 · 本页 {count} 条',
  firstSegmentEmpty: '当前为结果首段',
  pageSummary: '本页 {count} 条',
  copy: '复制',
  copied: '已复制',
  manualCopy: '请手动复制',
  toastLabel: '通知',
  toastViewportLabel: '通知（{hotkey}）',
  timeoutTitle: '加载超时',
  timeoutDescription: '请求超过 {seconds} 秒未完成，请重试读取。',
};

export const LABELS_BY_SURFACE: Record<LabelSurface, PrimitiveLabels> = {
  buyer: EN_LABELS,
  supplier: ZH_LABELS,
  admin: ZH_LABELS,
};

function isLabelSurface(value: string | null | undefined): value is LabelSurface {
  return value === 'buyer' || value === 'supplier' || value === 'admin';
}

/** 统一端推导：显式 prop > 根（html/body）data-surface > Host 推导（configuredHosts + supplier/admin 前缀兜底）> buyer。 */
export function resolveLabelSurface(explicitSurface?: LabelSurface): LabelSurface {
  if (isLabelSurface(explicitSurface)) return explicitSurface;
  if (typeof document !== 'undefined') {
    const rootSurface = document.documentElement?.getAttribute('data-surface');
    if (isLabelSurface(rootSurface)) return rootSurface;
    const bodySurface = document.body?.getAttribute('data-surface');
    if (isLabelSurface(bodySurface)) return bodySurface;
  }
  if (typeof window !== 'undefined' && window.location) {
    const hostname = window.location.hostname ?? '';
    const byHost = resolveSurface(hostname, configuredHosts());
    if (byHost) return byHost;
    const normalized = normalizeHost(hostname);
    if (normalized.startsWith('supplier')) return 'supplier';
    if (normalized.startsWith('admin')) return 'admin';
  }
  return 'buyer';
}

export function resolveLabels(
  surface?: LabelSurface,
  overrides?: Partial<PrimitiveLabels>,
): PrimitiveLabels {
  const resolvedSurface = resolveLabelSurface(surface);
  const base: PrimitiveLabels = { ...LABELS_BY_SURFACE[resolvedSurface] };
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      if (value !== undefined) {
        (base as unknown as Record<string, unknown>)[key] = value;
      }
    }
  }
  return base;
}

export function formatLabel(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (raw, key: string) =>
    params[key] !== undefined ? String(params[key]) : raw,
  );
}
