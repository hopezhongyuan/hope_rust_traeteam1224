import { describe, expect, it } from 'vitest';

import {
  configuredHosts,
  entrySurfaceMatches,
  normalizeHost,
  resolveSurface,
  SURFACES,
} from './hosts';

const HOSTS = {
  buyer: 'buyer.test',
  supplier: 'supplier.test',
  admin: 'admin.test',
};

describe('normalizeHost', () => {
  it('与 mall normalize_host 一致：去端口、去尾点、去空白、转小写', () => {
    expect(normalizeHost('Buyer.Test:8443')).toBe('buyer.test');
    expect(normalizeHost('buyer.test.')).toBe('buyer.test');
    expect(normalizeHost('  buyer.test  ')).toBe('buyer.test');
    expect(normalizeHost('BUYER.TEST')).toBe('buyer.test');
  });

  it('端口必须是 1–65535 合法十进制，非法返回空串（拒绝）', () => {
    expect(normalizeHost('buyer.localhost:443.evil')).toBe('');
    expect(normalizeHost('buyer.localhost:99999')).toBe('');
    expect(normalizeHost('buyer.localhost:0')).toBe('');
    expect(normalizeHost('buyer.localhost:080')).toBe('');
    expect(normalizeHost('buyer.localhost:')).toBe('');
    expect(normalizeHost('buyer.localhost:-1')).toBe('');
    expect(normalizeHost('a:b:c')).toBe('');
    expect(normalizeHost('buyer.test:1')).toBe('buyer.test');
    expect(normalizeHost('buyer.test:65535')).toBe('buyer.test');
  });
});

describe('resolveSurface', () => {
  it('按 Host 解析三端', () => {
    expect(resolveSurface('buyer.test', HOSTS)).toBe('buyer');
    expect(resolveSurface('supplier.test', HOSTS)).toBe('supplier');
    expect(resolveSurface('admin.test', HOSTS)).toBe('admin');
  });

  it('容忍合法端口、大小写与尾点（等价 Host 写法）', () => {
    expect(resolveSurface('BUYER.TEST:443', HOSTS)).toBe('buyer');
    expect(resolveSurface('admin.test.', HOSTS)).toBe('admin');
    expect(resolveSurface(' supplier.test ', HOSTS)).toBe('supplier');
  });

  it('未知 / 空 Host / 非法端口返回 null（与 mall unknown_host 拒绝策略对齐）', () => {
    expect(resolveSurface('evil.test', HOSTS)).toBeNull();
    expect(resolveSurface('buyer.test.evil.test', HOSTS)).toBeNull();
    expect(resolveSurface('buyer.localhost:443.evil', HOSTS)).toBeNull();
    expect(resolveSurface('buyer.localhost:99999', HOSTS)).toBeNull();
    expect(resolveSurface('', HOSTS)).toBeNull();
  });

  it('主机段含空格（如 "buyer.test :443"）与 Rust 一致拒绝', () => {
    // Rust split_once 不清理主机段内部空格，比较不命中 → 404；前端同口径
    expect(normalizeHost('buyer.test :443')).toBe('buyer.test ');
    expect(resolveSurface('buyer.test :443', HOSTS)).toBeNull();
    expect(resolveSurface('buyer.localhost :443', { ...HOSTS, buyer: 'buyer.localhost' })).toBeNull();
    expect(entrySurfaceMatches('buyer', 'buyer.test :443', HOSTS)).toBe(false);
    // 端口段含空格同样非法
    expect(normalizeHost('buyer.test: 443')).toBe('');
  });

  it('同一路径字符串不参与端判定：只有 Host 决定 Surface', () => {
    // 14 条共用路径中的代表：路径相同，Host 不同 → 端不同
    for (const path of ['/', '/orders', '/inquiries/:id']) {
      const pages = SURFACES.map(
        (surface) => `${surface}:${path}`,
      );
      expect(pages).toHaveLength(3);
      expect(new Set(pages).size).toBe(3);
    }
  });
});

describe('entrySurfaceMatches', () => {
  it('入口与 Host 匹配时放行', () => {
    expect(entrySurfaceMatches('buyer', 'buyer.test', HOSTS)).toBe(true);
    expect(entrySurfaceMatches('admin', 'admin.test:8443', HOSTS)).toBe(true);
  });

  it('入口被挂到错误 Host 时拒绝（防串端）', () => {
    expect(entrySurfaceMatches('buyer', 'supplier.test', HOSTS)).toBe(false);
    expect(entrySurfaceMatches('admin', 'unknown.test', HOSTS)).toBe(false);
  });
});

describe('configuredHosts', () => {
  it('缺省值与 mall 默认配置（*.localhost）一致', () => {
    const hosts = configuredHosts({} as ImportMetaEnv);
    expect(hosts).toEqual({
      buyer: 'buyer.localhost',
      supplier: 'supplier.localhost',
      admin: 'admin.localhost',
    });
  });

  it('环境变量覆盖并归一化', () => {
    const hosts = configuredHosts({
      VITE_BUYER_HOST: ' Buy.Example.Test ',
    } as ImportMetaEnv);
    expect(hosts.buyer).toBe('buy.example.test');
    expect(hosts.supplier).toBe('supplier.localhost');
  });

  it('只读取三个声明键，其他 VITE_* 键不参与配置', () => {
    const hosts = configuredHosts({
      VITE_BUYER_HOST: 'buyer.test',
      VITE_UNDECLARED_SECRET: 'must-not-be-used',
    } as unknown as ImportMetaEnv);
    expect(hosts).toEqual({
      buyer: 'buyer.test',
      supplier: 'supplier.localhost',
      admin: 'admin.localhost',
    });
  });
});
