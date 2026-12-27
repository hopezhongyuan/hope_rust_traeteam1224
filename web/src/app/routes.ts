/**
 * 三端路由表（I0-03 打底：只登记路径，不包含业务页面）。
 *
 * 路径清单来自 docs/baseline/Plan/Pages.csv（71 条路径行、54 条唯一路径）的实测口径。
 * 其中 14 条路径被多个端共用（SHARED_PATHS），同一 URL 路径必须由 Host 决定
 * 归属哪个端，禁止引入路径前缀区分（例如 /buyer/orders）。
 */

import { resolveSurface, type Surface, type SurfaceHosts } from './hosts';

/** 跨端共用路径（Pages.csv 实测：被 ≥2 端使用的全部路径，含 X03/X04 补行）。 */
export const SHARED_PATHS = [
  '/',
  '/access',
  '/account/recovery',
  '/applications',
  '/cases',
  '/categories',
  '/finance/collection',
  '/finance/payouts',
  '/inquiries',
  '/inquiries/:id',
  '/notifications',
  '/orders',
  '/orders/:id',
  '/products',
] as const;

export type SharedPath = (typeof SHARED_PATHS)[number];

/** 每端登记的路径集合（含共用路径；占位页 I0-03 不实现业务）。 */
export const SURFACE_PATHS: Record<Surface, readonly string[]> = {
  buyer: [
    '/',
    '/account/access',
    '/account/addresses',
    '/account/company',
    '/account/recovery',
    '/cart',
    '/cases',
    '/categories',
    '/checkout',
    '/help/:slug',
    '/inquiries',
    '/inquiries/:id',
    '/inquiries/new',
    '/notifications',
    '/orders',
    '/orders/:id',
    '/orders/:id/payment',
    '/orders/:id/refund',
    '/products/:id',
    '/quotes/:id',
    '/search',
    '/stores/:id',
  ],
  supplier: [
    '/',
    '/access',
    '/account/recovery',
    '/applications',
    '/applications/edit',
    '/cases',
    '/cases/:id/inspection',
    '/finance/collection',
    '/finance/payouts',
    '/finance/transactions',
    '/freight',
    '/inquiries',
    '/inquiries/:id',
    '/inquiries/:id/quote',
    '/inventory',
    '/notifications',
    '/onboarding',
    '/orders',
    '/orders/:id',
    '/products',
    '/products/edit',
    '/store',
  ],
  admin: [
    '/',
    '/access',
    '/applications',
    '/audit',
    '/cases',
    '/categories',
    '/content',
    '/deliveries',
    '/finance/approvals',
    '/finance/collection',
    '/finance/commissions',
    '/finance/disputes',
    '/finance/exports',
    '/finance/journals',
    '/finance/payouts',
    '/finance/receipts',
    '/finance/refunds',
    '/finance/returns',
    '/finance/statements',
    '/holds',
    '/inquiries',
    '/markets',
    '/merchants',
    '/notifications',
    '/orders',
    '/orders/:id',
    '/products',
    '/roles',
    '/settings',
    '/users',
  ],
};

export interface RouteMatch {
  surface: Surface;
  /** 命中的路径模式，如 /orders/:id */
  pattern: string;
  /** 页面标识 = `${surface}:${pattern}`，共用路径在三端得到三个不同标识。 */
  page: string;
  /** 路径参数，如 { id: '42' }；无参数时为空对象。 */
  params: Record<string, string>;
}

function normalizePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed.startsWith('/')) return `/${trimmed}`;
  return trimmed !== '/' ? trimmed.replace(/\/+$/, '') : '/';
}

/** 把实际路径匹配到路径模式（支持 :name 段）。 */
export function matchPattern(pattern: string, path: string): Record<string, string> | null {
  const patternParts = normalizePath(pattern).split('/').filter(Boolean);
  const pathParts = normalizePath(path).split('/').filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;
  const params: Record<string, string> = {};
  for (let index = 0; index < patternParts.length; index += 1) {
    const patternPart = patternParts[index] as string;
    let pathPart: string;
    try {
      pathPart = decodeURIComponent(pathParts[index] as string);
    } catch {
      // 用户可控的畸形百分号编码（如 /orders/%）直接判不匹配。
      return null;
    }
    if (patternPart.startsWith(':')) {
      if (pathPart.length === 0) return null;
      params[patternPart.slice(1)] = pathPart;
    } else if (patternPart !== pathPart) {
      return null;
    }
  }
  return params;
}

/** 在指定端的路由表内解析路径；端未登记该路径时返回 null。 */
export function resolveRoute(surface: Surface, path: string): RouteMatch | null {
  const normalized = normalizePath(path);
  for (const pattern of SURFACE_PATHS[surface]) {
    const params = matchPattern(pattern, normalized);
    if (params) {
      return { surface, pattern, page: `${surface}:${pattern}`, params };
    }
  }
  return null;
}

/**
 * 共用路径的宿主裁决：同一共用路径在不同 Host 下必须落到不同端。
 * 返回 page 标识；host 解析失败返回 null。
 */
export function resolveSharedPathByHost(
  path: SharedPath,
  hostname: string,
  hosts: SurfaceHosts,
): RouteMatch | null {
  const surface = resolveSurface(hostname, hosts);
  if (!surface) return null;
  if (!SURFACE_PATHS[surface].includes(path)) return null;
  const params = matchPattern(path, path);
  return { surface, pattern: path, page: `${surface}:${path}`, params: params ?? {} };
}
