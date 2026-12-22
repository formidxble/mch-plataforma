import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { fetchTransport } from './lib/api';
import { browserStore } from './lib/store';
import { App } from './ui/App';
import './styles.css';

const transport = fetchTransport({
  API_CORE: import.meta.env.VITE_API_CORE_URL,
  API_LIBRO: import.meta.env.VITE_API_LIBRO_URL,
  API_MATERIAL: import.meta.env.VITE_API_MATERIAL_URL,
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App transport={transport} store={browserStore()} />
  </StrictMode>,
);
