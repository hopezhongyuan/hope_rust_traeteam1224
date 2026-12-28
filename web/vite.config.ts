import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const upstream = env.MALL_DEV_UPSTREAM || 'http://127.0.0.1:8080';

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        // 开发态与生产对齐："/" 由 Host 决定入口（三端共用 /，不能靠路径区分）。
        name: 'surface-entry-by-host',
        apply: 'serve',
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            if (req.url === '/') {
              const host = (req.headers.host ?? '').split(':')[0]?.toLowerCase() ?? '';
              const entry =
                host === (env.VITE_SUPPLIER_HOST || 'supplier.localhost').toLowerCase()
                  ? '/supplier.html'
                  : host === (env.VITE_ADMIN_HOST || 'admin.localhost').toLowerCase()
                    ? '/admin.html'
                    : host === (env.VITE_BUYER_HOST || 'buyer.localhost').toLowerCase()
                      ? '/buyer.html'
                      : undefined;
              if (entry) req.url = entry;
            }
            next();
          });
        },
      },
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        input: {
          buyer: fileURLToPath(new URL('./buyer.html', import.meta.url)),
          supplier: fileURLToPath(new URL('./supplier.html', import.meta.url)),
          admin: fileURLToPath(new URL('./admin.html', import.meta.url)),
        },
      },
    },
    server: {
      // 三端 Host 隔离在开发态同样生效：浏览器访问 buyer.localhost:5173 等
      // （*.localhost 在本机解析为 127.0.0.1）；dev server 仅绑定回环地址 127.0.0.1，
      // 不向局域网/外部网卡暴露开发服务。
      host: '127.0.0.1',
      port: 5173,
      // API 请求（带 x-request-id 请求号）代理到本机 mall，保留原始 Host，
      // mall 按Host 分域；其余请求（页面、HMR、静态资源）由 Vite 本地服务。
      proxy: {
        '/': {
          target: upstream,
          changeOrigin: false,
          bypass(request) {
            if (request.headers['x-request-id']) return undefined;
            return request.url;
          },
        },
      },
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx,mjs}'],
      setupFiles: ['tests/setup.ts'],
      coverage: {
        provider: 'v8',
        include: ['src/**', 'scripts/**'],
        exclude: [
          // 纯类型声明（.d.ts），无运行时可执行代码。
          'src/generated/**',
          // 三端 createRoot 引导：装载副作用只能由浏览器预览验证，jsdom 断言无意义。
          'src/entries/**',
          // 样式为生成产物/静态样式，其正确性由 gen:check、tailwind-compile 与对比度测试验证。
          '**/*.css',
        ],
        reporter: ['text', 'json-summary'],
        // M10：行覆盖 >=80% 作硬门禁；分支覆盖不作门槛（仅作观察项在报告记录）。
        // test 与 test:coverage 均带 --coverage，CI / web-check 现有 pnpm test 自动执行此门禁。
        thresholds: {
          lines: 80,
        },
      },
    },
  };
});
