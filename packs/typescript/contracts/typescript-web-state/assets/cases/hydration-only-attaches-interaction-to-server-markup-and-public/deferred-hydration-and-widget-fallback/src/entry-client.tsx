import { startTransition } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { App } from './app';

startTransition(() => {
  hydrateRoot(document.getElementById('root') as HTMLElement, <App />);
});
