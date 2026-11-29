import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

import { installMobileHostAppBinding } from './game/input/mobile/mobileHostAppBinding';

installMobileHostAppBinding();

if (import.meta.env.DEV) {
  void import('./game/input/mobile/mobileHostInspect');
}

createRoot(document.getElementById('root')!).render(<App />);
