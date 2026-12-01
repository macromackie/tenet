export const apiClient = {
  get: async <Value,>(path: string): Promise<Value> => (await fetch(path)).json(),
};
