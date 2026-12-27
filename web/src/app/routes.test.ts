import { describe, expect, it } from 'vitest';

import {
  matchPattern,
  resolveRoute,
  resolveSharedPathByHost,
  SHARED_PATHS,
  SURFACE_PATHS,
} from './routes';
import type { Surface } from './hosts';

const HOSTS = {
  buyer: 'buyer.test',
  supplier: 'supplier.test',
  admin: 'admin.test',
};

const SURFACES: Surface[] = ['buyer', 'supplier', 'admin'];

describe('SHARED_PATHS（Pages.csv 实测的 12 条跨端共用路径）', () => {
  it('与冻结包登记的共用路径清单一致', () => {
    expect([...SHARED_PATHS]).toEqual([
      '/',
      '/access',
      '/applications',
      '/cases',
      '/categories',
      '/finance/collection',
      '/finance/payouts',
      '/inquiries',
      '/inquiries/:id',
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
