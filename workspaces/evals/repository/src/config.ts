const { env } = Bun;

/** What differs between deployments. The defaults suit a developer's machine and the stand-in services on it. */
export const config = {
  port: Number(env.PORT ?? 8080),
  databaseUrl: env.DATABASE_URL ?? "postgres://localhost/toolshed",
  siteUrl: env.SITE_URL ?? "http://localhost:8080",
  services: {
    mail: { url: env.MAIL_URL ?? "http://localhost:9001", token: env.MAIL_TOKEN ?? "local" },
    cards: { url: env.CARDS_URL ?? "http://localhost:9002", token: env.CARDS_TOKEN ?? "local" },
    bucket: { url: env.BUCKET_URL ?? "http://localhost:9003", token: env.BUCKET_TOKEN ?? "local" },
  },
};
