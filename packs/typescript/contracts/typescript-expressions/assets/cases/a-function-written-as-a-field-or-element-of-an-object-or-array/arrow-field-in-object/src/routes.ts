declare function register(routes: { onSave: () => void }): void;

register({
  onSave: () => {
    console.log('saved');
  },
});
