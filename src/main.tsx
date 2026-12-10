import { createRoot } from 'react-dom/client';
import { installLiteRtConsoleFilter } from './services/ai/wasmConsoleFilter.ts';
import App from './App.tsx';
import './index.css';

installLiteRtConsoleFilter();

createRoot(document.getElementById('root')!).render(<App />);
