import * as fs from "node:fs";
import { isAbsolute, relative } from "node:path";

export type Stamp = Pick<
  fs.BigIntStats,
  "dev" | "ino" | "mode" | "size" | "ctimeNs" | "mtimeNs" | "birthtimeNs"
>;

export function inside(root: string, target: string) {
  const path = relative(root, target);
  return path !== "" && path !== ".." && !path.startsWith("../") && !isAbsolute(path);
}

export function signature(info: Stamp) {
  const { dev, ino, mode, size, ctimeNs, mtimeNs, birthtimeNs } = info;
  return `${dev}/${ino}/${mode}/${size}/${ctimeNs}/${mtimeNs}/${birthtimeNs}`;
}

const caches = new Set([
  ".vite",
  ".vite-temp",
  ".cache",
  ".turbo",
  ".vitest",
  ".parcel-cache",
  ".eslintcache",
]);

export function volatile(name: string) {
  return caches.has(name) || name.endsWith(".tsbuildinfo");
}

export function dependencyNames(source: string) {
  return fs
    .readdirSync(source)
    .filter((name) => !volatile(name))
    .sort();
}

export function destination(path: string) {
  return fs.statSync(path, { throwIfNoEntry: false }) ? fs.realpathSync.native(path) : null;
}
