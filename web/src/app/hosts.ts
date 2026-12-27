/**
 * 三端 Surface 与 Host 解析。
 *
 * 路由隔离的唯一依据是 Host（冻结包 D 前端：路由按 Host 隔离，不是按路径）。
 * 12 条跨端共用路径（见 routes.ts SHARED_PATHS）无法靠路径前缀区分端，
 * 必须由当前访问主机名解析出 Surface。
 *
 * Host 归一化规则与 mall 的 normalize_host 保持一致：
 * 去首尾空白、去端口、去末尾点、转小写。
 */

export const SURFACES = ['buyer', 'supplier', 'admin'] as const;
export type Surface = (typeof SURFACES)[number];

export type SurfaceHosts = Record<Surface, string>;

const DEFAULT_HOSTS: SurfaceHosts = {
  buyer: 'buyer.localhost',
  supplier: 'supplier.localhost',
  admin: 'admin.localhost',
};

/** 各端配置的 Host，取值来自 Vite 环境变量，缺省与 .env.example / mall 默认值一致。 */
export function configuredHosts(env: ImportMetaEnv = import.meta.env): SurfaceHosts {
  const read = (value: string | undefined, fallback: string): string => {
    const trimmed = value?.trim();
    return trimmed ? trimmed.toLowerCase() : fallback;
  };
  return {
    buyer: read(env.VITE_BUYER_HOST, DEFAULT_HOSTS.buyer),
    supplier: read(env.VITE_SUPPLIER_HOST, DEFAULT_HOSTS.supplier),
    admin: read(env.VITE_ADMIN_HOST, DEFAULT_HOSTS.admin),
  };
}

export function normalizeHost(raw: string): string {
  const trimmed = raw.trim();
  const withoutPort = trimmed.split(':')[0] ?? '';
  return withoutPort.trimEnd().replace(/\.+$/, '').toLowerCase();
}

/** 由主机名解析 Surface；未配置的 Host 一律返回 null（拒绝服务，与 mall unknown_host 对齐）。 */
export function resolveSurface(hostname: string, hosts: SurfaceHosts): Surface | null {
  const normalized = normalizeHost(hostname);
  if (normalized.length === 0) return null;
  for (const surface of SURFACES) {
    if (normalizeHost(hosts[surface]) === normalized) return surface;
  }
  return null;
}

/** 入口运行时守卫：当前 Host 解析结果必须与入口自身的 Surface 一致。 */
export function entrySurfaceMatches(
  entry: Surface,
  hostname: string,
  hosts: SurfaceHosts,
): boolean {
  return resolveSurface(hostname, hosts) === entry;
}

export const SURFACE_TITLES: Record<Surface, string> = {
  buyer: '买家端',
  supplier: '商家后台',
  admin: '平台后台',
};
