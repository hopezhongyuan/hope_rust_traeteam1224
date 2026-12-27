import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  matchPattern,
  resolveRoute,
  resolveSharedPathByHost,
  SHARED_PATHS,
  SURFACE_PATHS,
} from './routes';
import type { Surface } from './hosts';

// 本文件位于 web/src/app/，仓库根需上溯三级
const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

/** Pages.csv 使用端标签 → Surface 集合（列值来自基线，不得改动）。 */
const SURFACE_BY_LABEL: Record<string, Surface[]> = {
  采购商: ['buyer'],
  商家: ['supplier'],
  平台: ['admin'],
  采购商与商家: ['buyer', 'supplier'],
  三端: ['buyer', 'supplier', 'admin'],
  渠道: [], // 渠道行为服务端回调，无 Web 页面（路径列值为"无"）
};

/** 最小 CSV 解析（处理引号包裹字段），从基线 Pages.csv 取 (使用端, 路径)。 */
function parsePagesCsv(raw: string): Array<{ surface: Surface; path: string }> {
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const header = lines[0] ?? '';
  const columns = parseCsvLine(header);
  const surfaceIndex = columns.indexOf('使用端');
  const pathIndex = columns.indexOf('路径');
  if (surfaceIndex < 0 || pathIndex < 0) throw new Error('Pages.csv 缺少 使用端/路径 列');
  const rows: Array<{ surface: Surface; path: string }> = [];
  for (const line of lines.slice(1)) {
    const cells = parseCsvLine(line);
    const label = cells[surfaceIndex]?.trim() ?? '';
    const path = cells[pathIndex]?.trim() ?? '';
    if (!path.startsWith('/')) continue; // "无"等非页面行
    const surfaces = SURFACE_BY_LABEL[label];
    if (!surfaces) throw new Error(`Pages.csv 出现未知使用端标签: ${label}`);
    for (const surface of surfaces) rows.push({ surface, path });
  }
  return rows;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] as string;
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

describe('SURFACE_PATHS 与基线 Pages.csv 自动比对（防人工漏行）', () => {
  const csv = parsePagesCsv(
    readFileSync(join(WEB_ROOT, 'docs/baseline/Plan/Pages.csv'), 'utf8'),
  );

  it('路径行 71 条展开为 74 个 (端,路径) 登记位；唯一路径 54 条', () => {
    // Pages.csv 共 74 行，其中 71 行带真实路径（渠道回调行为"无"），
    // 按端展开后 74 个登记位（buyer 22 + supplier 22 + admin 30）
    expect(csv.length).toBe(74);
    const unique = new Set(csv.map((row) => row.path));
    expect(unique.size).toBe(54);
  });

  it('每端登记路径与 Pages.csv 完全一致（双向 diff 为空）', () => {
    const surfaces: Surface[] = ['buyer', 'supplier', 'admin'];
    for (const surface of surfaces) {
      const expected = new Set(
        csv.filter((row) => row.surface === surface).map((row) => row.path),
      );
      const actual = new Set(SURFACE_PATHS[surface]);
      const missing = [...expected].filter((path) => !actual.has(path));
      const extra = [...actual].filter((path) => !expected.has(path));
      expect(missing, `${surface} 缺少的路径`).toEqual([]);
      expect(extra, `${surface} 多出的路径`).toEqual([]);
      expect(actual.size).toBe(expected.size);
    }
  });

  it('X03 /notifications 三端登记，X04 /account/recovery buyer+supplier 登记', () => {
    expect(SURFACE_PATHS.buyer).toContain('/notifications');
    expect(SURFACE_PATHS.supplier).toContain('/notifications');
    expect(SURFACE_PATHS.admin).toContain('/notifications');
    expect(SURFACE_PATHS.buyer).toContain('/account/recovery');
    expect(SURFACE_PATHS.supplier).toContain('/account/recovery');
    expect(SURFACE_PATHS.admin).not.toContain('/account/recovery');
  });
});

const HOSTS = {
  buyer: 'buyer.test',
  supplier: 'supplier.test',
  admin: 'admin.test',
};

const SURFACES: Surface[] = ['buyer', 'supplier', 'admin'];

describe('SHARED_PATHS（Pages.csv 实测的跨端共用路径，共 14 条）', () => {
  it('与基线登记的共用路径清单一致', () => {
    expect([...SHARED_PATHS]).toEqual([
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
    ]);
  });

  it('每条共用路径至少被两个端登记', () => {
    for (const path of SHARED_PATHS) {
      const registered = SURFACES.filter((surface) => SURFACE_PATHS[surface].includes(path));
      expect(registered.length, `${path} 应至少被两端共用`).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('三端路由隔离：同一共用路径由 Host 决定归属', () => {
  for (const path of SHARED_PATHS) {
    it(`路径 ${path} 在三个 Host 下得到互相区分的端归属`, () => {
      const pages: string[] = [];
      for (const surface of SURFACES) {
        if (!SURFACE_PATHS[surface].includes(path)) continue;
        const match = resolveSharedPathByHost(path, HOSTS[surface], HOSTS);
        expect(match).not.toBeNull();
        expect(match?.surface).toBe(surface);
        expect(match?.page).toBe(`${surface}:${path}`);
        pages.push(match?.page ?? '');
      }
      // 同一路径，Host 不同 → page 互不相同（这就是“不能靠路径前缀”的验收点）
      expect(new Set(pages).size).toBe(pages.length);
      expect(pages.length).toBeGreaterThanOrEqual(2);
    });

    it(`路径 ${path} 在未知 Host 下被拒绝`, () => {
      expect(resolveSharedPathByHost(path, 'evil.test', HOSTS)).toBeNull();
    });
  }

  it('共用路径不能靠路径前缀区分端：不存在 /buyer/orders 这类登记', () => {
    for (const surface of SURFACES) {
      for (const pattern of SURFACE_PATHS[surface]) {
        const segments = pattern.split('/').filter(Boolean);
        expect(
          segments[0],
          `${surface} 路由 ${pattern} 不得用端名作路径前缀`,
        ).not.toBe(surface);
      }
    }
  });
});

describe('resolveRoute / matchPattern', () => {
  it('静态路径与参数路径命中', () => {
    expect(resolveRoute('buyer', '/orders')?.pattern).toBe('/orders');
    expect(resolveRoute('buyer', '/orders/42')).toEqual({
      surface: 'buyer',
      pattern: '/orders/:id',
      page: 'buyer:/orders/:id',
      params: { id: '42' },
    });
  });

  it('端未登记的路径返回 null（例如买家端无 /access，商家端有）', () => {
    expect(resolveRoute('buyer', '/access')).toBeNull();
    expect(resolveRoute('supplier', '/access')?.page).toBe('supplier:/access');
    expect(resolveRoute('admin', '/access')?.page).toBe('admin:/access');
  });

  it('末尾斜杠与编码参数归一化', () => {
    expect(resolveRoute('buyer', '/orders/42/')?.params).toEqual({ id: '42' });
    expect(resolveRoute('buyer', '/help/a%2Fb')?.params).toEqual({ slug: 'a/b' });
  });

  it('深层路径（付款、退款）各自命中专属模式', () => {
    expect(resolveRoute('buyer', '/orders/42/payment')?.pattern).toBe('/orders/:id/payment');
    expect(resolveRoute('buyer', '/orders/42/refund')?.pattern).toBe('/orders/:id/refund');
  });

  it('matchPattern 拒绝段数不符、空参数与畸形编码', () => {
    expect(matchPattern('/orders/:id', '/orders')).toBeNull();
    expect(matchPattern('/orders/:id', '/orders/1/extra')).toBeNull();
    expect(matchPattern('/orders/:id', '/orders/')).toBeNull();
    expect(matchPattern('/orders/:id', '/orders/%')).toBeNull();
    expect(matchPattern('/orders/:id', '/orders/%20')).toEqual({ id: ' ' });
  });
});
