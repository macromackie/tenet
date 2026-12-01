export interface AppSettings {
  readonly port: number;
}

const port = Number(process.env.PORT);

if (!Number.isInteger(port)) {
  throw new Error('PORT must be an integer');
}

export const appSettings: AppSettings = { port };
