function save(): void {
  console.log('saved');
}

function load(): number {
  return 1;
}

export const api = { load, save };
