import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThingsProvider } from './state';
import { ThingsApp } from './components/ThingsApp';
// TODO(P0.1): sampleData is a stand-in for real persistence until the PocketBase backend (Track B) and
// sync adapter (`src/sync/`) exist — see ROADMAP.md.
import { sampleData } from './fixtures/sampleData';
import './styles/index.css';
import './styles/app-root.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('#root element not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <ThingsProvider initialData={sampleData} initialView="today">
      <ThingsApp />
    </ThingsProvider>
  </StrictMode>
);
