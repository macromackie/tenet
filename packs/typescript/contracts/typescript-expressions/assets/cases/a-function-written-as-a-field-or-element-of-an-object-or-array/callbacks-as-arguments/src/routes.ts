declare function register(routes: { name: string; retries: number }, onDone: () => void): void;

const ids = [1, 2, 3].map((id) => id * 2);

register({ name: 'saver', retries: ids.length }, () => {
  console.log('done');
});

setTimeout(() => {
  console.log('late');
}, 10);
