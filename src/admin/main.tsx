import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Crash } from '@/ui/Crash';
import { Admin } from './Admin';
import '../index.css';
import './admin.css';

createRoot(document.getElementById('root')!).render(<StrictMode><Crash><Admin /></Crash></StrictMode>);
