import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { SurfaceApp } from '@/app/SurfaceApp';
import '@/styles/global.css';

const container = document.getElementById('root');
if (!container) throw new Error('missing #root container');

// onCaughtError 显式置空：生产环境不把边界捕获的错误输出到控制台（脱敏要求）。
createRoot(container, { onCaughtError: () => {} }).render(
  <StrictMode>
    <SurfaceApp surface="supplier" />
  </StrictMode>,
);
