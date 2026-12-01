export const registry = new Registry();

export const labels = ['a', 'b'].map((id) => toLabel(id));

class Registry {
  readonly entries = new Map<string, number>();
}

function toLabel(id: string): string {
  return 'label-' + id;
}
