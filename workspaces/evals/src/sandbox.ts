// Candidate code has no host APIs. Resolve imports only from the supplied files.
import { getQuickJS } from "quickjs-emscripten";

export async function evaluate(body: string, load: (path: string) => string): Promise<unknown> {
  const quick = await getQuickJS();
  using vm = quick.newContext();
  const deadline = Date.now() + 500;
  vm.runtime.setMemoryLimit(16 * 1024 * 1024);
  vm.runtime.setInterruptHandler(() => Date.now() > deadline);
  vm.runtime.setModuleLoader(load);
  const code = `(async () => { ${body} })()`;
  using run = vm.unwrapResult(vm.evalCode(code, "probe.js", { type: "global" }));
  vm.unwrapResult(vm.runtime.executePendingJobs());
  const state = vm.getPromiseState(run);
  if (state.type === "pending") throw new Error("The check did not finish.");
  using answer = vm.unwrapResult(state);
  return vm.dump(answer);
}
