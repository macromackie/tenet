import { archiveSelectedThread } from './threads/archive';

document.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement;

  if (target.matches('input, textarea, [contenteditable]')) {
    return;
  }

  if (event.key === 'e') {
    archiveSelectedThread();
  }
});
