export interface Settings {
  readonly port: number;
  readonly dbUrl: string;
}

export function readSettings(env: Record<string, string | undefined>): Settings {
  const port = Number(env.PORT);

  if (!Number.isInteger(port) || env.DB_URL === undefined) {
    throw new Error('PORT must be an integer and DB_URL must be set');
  }

  return { dbUrl: env.DB_URL, port };
}
