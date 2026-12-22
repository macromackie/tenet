declare module "*.md" {
  const text: string;
  export default text;
}

declare module "quickjs-wasi/quickjs.wasm" {
  const path: string;
  export default path;
}
