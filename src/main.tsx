import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PersistedApp } from './persistence';
import { MotionProvider } from './motion';
import './styles/index.css';
import './styles/app-root.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('#root element not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <MotionProvider>
      <PersistedApp />
    </MotionProvider>
  </StrictMode>
);
