export const API_URL = 'https://api.example.test';

export const MAX_LINES = 50;

window.addEventListener('online', () => {
  console.log('back online', API_URL);
});
