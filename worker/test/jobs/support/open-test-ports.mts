/** The real ports of a job, with fake models or none, collecting every event. */
import { Option } from 'effect';
import { type Capture, composePorts, type Models, type OpenedMeter, openEventRoute, openMeter, type Ports } from '../../../jobs/index.mts';
import type { Contract, Emit, Event, Request } from '../../../protocol/index.mts';
import { createRunIsolated } from '../../../sandbox/index.mts';
import { buildFakeModels, type FakeCalls, type FakeScript } from './build-fake-models.mts';

/** Input of `openTestPorts`. Without `script` the job has no models. `base` is the commit diffs start from. */
export type OpenTestPortsInput = {
  readonly base?: string;
  readonly request: Request;
  readonly script?: FakeScript;
};

/** The ports, the events they emitted, and the calls the fakes received. */
export type TestPorts = { readonly calls: FakeCalls; readonly events: readonly Event[]; readonly ports: Ports };

/** Input of `openFakes`. */
type OpenFakesInput = {
  readonly contracts: readonly Contract[];
  readonly emit: Emit;
  readonly script: Option.Option<FakeScript>;
  readonly wrapAgent: OpenedMeter['wrapAgent'];
};

/** The fake models of a scripted test, none otherwise, and the calls they received. */
function openFakes({ contracts, emit, script, wrapAgent }: OpenFakesInput): { readonly calls: FakeCalls; readonly models: Option.Option<Models> } {
  const scripted = Option.getOrElse(script, (): FakeScript => ({}));
  const fakes = buildFakeModels({ contracts, emit, script: scripted, wrapAgent });
  const models = Option.map(script, () => fakes.models);

  return { calls: fakes.calls, models };
}

/** Input of `openRoutedFakes`. */
type OpenRoutedFakesInput = Omit<OpenFakesInput, 'contracts' | 'emit'> & { readonly emit: Emit; readonly request: Request };

/** The event route, and the fakes on its routed emit, serving the first contract of the request. */
function openRoutedFakes({ emit, request, script, wrapAgent }: OpenRoutedFakesInput): ReturnType<typeof openFakes> & { readonly capture: Capture } {
  const route = openEventRoute({ emit });
  const contracts = request.contracts.slice(0, 1);
  const fakes = openFakes({ contracts, emit: route.emit, script, wrapAgent });

  return { ...fakes, capture: route.capture };
}

/** Opens the ports. The fakes serve the first contract of the request. */
export function openTestPorts({ base, request, script }: OpenTestPortsInput): TestPorts {
  const events: Event[] = [];
  const { meter, wrapAgent } = openMeter();
  const given = Option.fromUndefinedOr(script);
  const { signal } = new AbortController();

  function emit(event: Event): void {
    events.push(event);
  }

  const { calls, capture, models } = openRoutedFakes({ emit, request, script: given, wrapAgent });
  const from = Option.fromUndefinedOr(base);
  const runIsolated = createRunIsolated({ signal, stateDirectory: request.state_dir });
  const ports = composePorts({ base: from, capture, emit, meter, models, request, runIsolated, signal });

  return { calls, events, ports };

}
