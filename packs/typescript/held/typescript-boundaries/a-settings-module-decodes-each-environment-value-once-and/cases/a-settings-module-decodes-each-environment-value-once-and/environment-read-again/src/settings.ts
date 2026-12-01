export interface Settings {
  readonly port: number;
}

export const settings: Settings = { port: Number(process.env.PORT) };
