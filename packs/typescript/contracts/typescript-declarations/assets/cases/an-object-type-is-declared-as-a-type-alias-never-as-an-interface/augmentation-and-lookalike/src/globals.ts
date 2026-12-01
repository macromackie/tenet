export type Env = { readonly interface: string };

const label = 'interface';

declare global {
  interface Window {
    appVersion: string;
  }
}

declare module 'express-serve-static-core' {
  interface Request {
    userId: string;
  }
}

export function describe(env: Env): string {
  return `${label}:${env.interface}`;
}
