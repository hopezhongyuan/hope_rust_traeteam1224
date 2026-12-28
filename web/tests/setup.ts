import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// jsdom 缺少 Radix Popper/DismissableLayer 依赖的浏览器 API，测试环境补齐最小实现。
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const globalScope = globalThis as typeof globalThis & {
  ResizeObserver?: typeof ResizeObserver;
};

globalScope.ResizeObserver ??= ResizeObserverStub as typeof ResizeObserver;

// RTL 未注册全局 afterEach（vitest 未开 globals），这里统一清理挂载树。
afterEach(() => {
  cleanup();
});
