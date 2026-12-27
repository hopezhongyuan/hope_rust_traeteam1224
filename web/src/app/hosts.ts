/**
 * 三端 Surface 与 Host 解析。
 *
 * 路由隔离的唯一依据是 Host（冻结包 D 前端：路由按 Host 隔离，不是按路径）。
 * 14 条跨端共用路径（见 routes.ts SHARED_PATHS）无法靠路径前缀区分端，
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

/** 只声明三端 Host 三个键：默认参数不得把整个 `import.meta.env` 对象带进产物。 */
export interface SurfaceHostEnv {
  readonly VITE_BUYER_HOST?: string | undefined;
  readonly VITE_SUPPLIER_HOST?: string | undefined;
  readonly VITE_ADMIN_HOST?: string | undefined;
}

function defaultHostEnv(): SurfaceHostEnv {
  // 逐个显式读取三个声明键：Vite 只内联这三处属性访问，
  // 其他未声明的 VITE_* 变量不会随 `import.meta.env` 整对象进入构建产物。
  return {
    VITE_BUYER_HOST: import.meta.env.VITE_BUYER_HOST,
    VITE_SUPPLIER_HOST: import.meta.env.VITE_SUPPLIER_HOST,
    VITE_ADMIN_HOST: import.meta.env.VITE_ADMIN_HOST,
  };
}

/** 各端配置的 Host，取值来自 Vite 环境变量，缺省与 .env.example / mall 默认值一致。 */
export function configuredHosts(env: SurfaceHostEnv = defaultHostEnv()): SurfaceHosts {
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

/**
 * Host 归一化：去空白、拆端口、去尾点、转小写。
 * 与 Rust `split_once(':')` 口径完全一致：冒号多于一个（拆出后仍含 `:`）
 * 直接返回空串；端口必须为 1–65535 的合法十进制（无前导零），
 * 端口非法时同样返回空串，调用方（resolveSurface）必然解析失败 → 拒绝。
 */
export function normalizeHost(raw: string): string {
  const trimmed = raw.trim();
  const colon = trimmed.indexOf(':');
  if (colon === -1) {
    // 不做 trimEnd：与 Rust split_once 口径一致，主机段内含空格（如
    // "buyer.localhost "）原样保留，比较时不命中 → 拒绝。
    return trimmed.replace(/\.+$/, '').toLowerCase();
  }
  const host = trimmed.slice(0, colon);
  const port = trimmed.slice(colon + 1);
  if (port.includes(':') || !isValidPort(port)) return '';
  return host.replace(/\.+$/, '').toLowerCase();
}

function isValidPort(port: string): boolean {
  return (
    port.length > 0 &&
    port.length <= 5 &&
    !port.startsWith('0') &&
    /^\d+$/.test(port) &&
    Number(port) > 0 &&
    Number(port) <= 65535
  );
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
