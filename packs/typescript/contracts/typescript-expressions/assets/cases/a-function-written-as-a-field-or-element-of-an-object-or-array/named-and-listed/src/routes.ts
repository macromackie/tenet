declare function register(routes: { onSave: () => void }): void;
declare function schedule(jobs: Array<() => void>): void;

function save(): void {
  console.log('saved');
}

function refresh(): void {
  console.log('refreshed');
}

register({ onSave: save });
schedule([save, refresh]);
