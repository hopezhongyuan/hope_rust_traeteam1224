import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { SurfaceApp } from '@/app/SurfaceApp';
import '@/styles/global.css';

const container = document.getElementById('root');
if (!container) throw new Error('missing #root container');

createRoot(container).render(
  <StrictMode>
    <SurfaceApp surface="supplier" />
  </StrictMode>,
);
