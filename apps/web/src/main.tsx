import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './styles.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('SmartFarm could not find its application root.');
}

const App = import.meta.env.VITE_PORTFOLIO_DEMO
  ? (await import('./features/portfolio/portfolio-demo')).PortfolioDemo
  : (await import('./app')).App;
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
