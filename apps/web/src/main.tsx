import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/archivo/wght-italic.css';
import '@fontsource-variable/newsreader/standard.css';
import '@fontsource-variable/newsreader/standard-italic.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './ui/style.css';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';

createRoot(document.getElementById('root') as HTMLElement).render(<App />);
