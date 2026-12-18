import { createRoot } from 'react-dom/client';
import '@fontsource/m-plus-rounded-1c/latin-400.css';
import '@fontsource/m-plus-rounded-1c/latin-700.css';
import '@fontsource/m-plus-rounded-1c/latin-800.css';
import './app/styles/base.css';
import './app/styles/hud.css';
import { App } from './app/App';

const root = document.getElementById('root');
if (!root) throw new Error('Root-Element fehlt');
createRoot(root).render(<App />);
