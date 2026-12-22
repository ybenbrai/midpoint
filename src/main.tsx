import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Crash } from './ui/Crash';
import './index.css';
import { loadUnfinished } from './store/game';
import { loadProfile } from './store/profile';

// In this order, so the menu already knows about coins riding on an unfinished match.
void loadUnfinished().then(loadProfile);
// "Dark" means light icons, for a dark app.
if (Capacitor.isNativePlatform()) void SystemBars.setStyle({ style: SystemBarsStyle.Dark });
createRoot(document.getElementById('root')!).render(<StrictMode><Crash><App /></Crash></StrictMode>);
