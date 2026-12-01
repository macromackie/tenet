export interface Settings {
  readonly apiUrl: string;
}

export const settings: Settings = { apiUrl: process.env.API_URL ?? 'http://localhost:3000' };
