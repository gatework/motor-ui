/** Display types and range helpers shared by the governance workspace. */
import { parseIPv4Range, parsePortRange } from './policy-ledger';

export type Interval = { start: number; end: number };
export type Protocol = 'TCP' | 'UDP';
export type Severity = 'critical' | 'high' | 'medium';
export type PortDefinition = {
  id: string;
  name: string;
  protocol: Protocol;
  ports: string;
  purpose: string;
};
export type RiskPolicy = {
  id: number;
  name: string;
  position: number;
  from: string;
  to: string;
  action: 'allow' | 'deny';
  enabled: boolean;
  source: string[];
  destination: string[];
  services: string[];
  owner: string;
  fingerprint: string;
  unresolved: string[];
};
export type RiskControl = {
  id: string;
  name: string;
  version: number;
  enabled: boolean;
  kind: 'ports' | 'unresolved';
  severity: Severity;
  fromZones: string[];
  toZones: string[];
  sourceNetworks: string[];
  destinationNetworks: string[];
  action: 'allow' | 'deny' | 'any';
  portIds: string[];
  includeAnyService: boolean;
  rationale: string;
};
export type FlowSlice = {
  source: Interval;
  destination: Interval;
  protocol: Protocol;
  ports: Interval;
};
export type RiskSpace = { src: string; dst: string; service: string };
export type RiskException = {
  nativeRuleId?: string;
  currentState?: ExceptionState;
  id: string;
  title: string;
  controlId: string;
  controlVersion: number;
  policyId: number;
  policyFingerprint: string;
  sourceNetworks: string[];
  destinationNetworks: string[];
  services: string[];
  owner: string;
  reason: string;
  startsAt: string;
  endsAt: string;
  state: 'approved' | 'revoked';
  scopeMode: 'frozen';
  createdAt: string;
};
export type ExceptionState =
  | 'active'
  | 'scheduled'
  | 'expired'
  | 'revoked'
  | 'review';
export type RiskFinding = {
  evidence?: { nativeRuleId: string; raw: RiskSpace[]; remaining: RiskSpace[] };
  id: string;
  policy: RiskPolicy;
  control: RiskControl;
  rawSlices: FlowSlice[];
  effectiveSlices: FlowSlice[];
  exceptionIds: string[];
  status: 'open' | 'partial' | 'excepted' | 'unknown';
  coverage: 'complete' | 'partial';
  reasons: string[];
  matchedPorts: string[];
};

export const severityLabels: Record<Severity, string> = {
  critical: '严重',
  high: '高',
  medium: '中',
};
export const exceptionLabels: Record<ExceptionState, string> = {
  active: '生效中',
  scheduled: '未开始',
  expired: '已到期',
  revoked: '已撤销',
  review: '需复核',
};
export const findingLabels: Record<RiskFinding['status'], string> = {
  open: '待处理',
  partial: '部分例外',
  excepted: '已例外',
  unknown: '待核实',
};

export function mergeIntervals(values: readonly Interval[]): Interval[] {
  const result: Interval[] = [];
  for (const value of [...values].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  )) {
    const previous = result.at(-1);
    if (previous && value.start <= previous.end + 1)
      previous.end = Math.max(previous.end, value.end);
    else result.push({ ...value });
  }
  return result;
}
export function intersectInterval(
  a: Interval,
  b: Interval,
): Interval | undefined {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  return start <= end ? { start, end } : undefined;
}
export function addressInterval(value: string): Interval | undefined {
  if (value.trim().toLowerCase() === 'any')
    return { start: 0, end: 2 ** 32 - 1 };
  const parsed = parseIPv4Range(value);
  return parsed ? { start: parsed.start, end: parsed.end } : undefined;
}
export function parseServices(
  values: readonly string[],
  allowAny = true,
): Array<{ protocol: Protocol; ports: Interval }> {
  const result: Array<{ protocol: Protocol; ports: Interval }> = [];
  for (const value of values) {
    if (/^any$/iu.test(value.trim())) {
      if (allowAny)
        for (const protocol of ['TCP', 'UDP'] as const)
          result.push({ protocol, ports: { start: 0, end: 65535 } });
      continue;
    }
    const match = /^(TCP|UDP)\s*[/ :]\s*(\d{1,5}(?:\s*-\s*\d{1,5})?)$/iu.exec(
      value.trim(),
    );
    const ports = match ? parsePortRange(match[2]) : undefined;
    if (match && ports)
      result.push({ protocol: match[1].toUpperCase() as Protocol, ports });
  }
  return (['TCP', 'UDP'] as const).flatMap((protocol) =>
    mergeIntervals(
      result
        .filter((item) => item.protocol === protocol)
        .map((item) => item.ports),
    ).map((ports) => ({ protocol, ports })),
  );
}
function addressSet(values: readonly string[]): Interval[] {
  return mergeIntervals(
    values
      .map(addressInterval)
      .filter((value): value is Interval => Boolean(value)),
  );
}
function intersectionSet(
  a: readonly Interval[],
  b: readonly Interval[],
): Interval[] {
  return mergeIntervals(
    a.flatMap((x) =>
      b
        .map((y) => intersectInterval(x, y))
        .filter((value): value is Interval => Boolean(value)),
    ),
  );
}
export function intersectFlow(
  a: FlowSlice,
  b: FlowSlice,
): FlowSlice | undefined {
  if (a.protocol !== b.protocol) return undefined;
  const source = intersectInterval(a.source, b.source);
  const destination = intersectInterval(a.destination, b.destination);
  const ports = intersectInterval(a.ports, b.ports);
  return source && destination && ports
    ? { source, destination, ports, protocol: a.protocol }
    : undefined;
}
/** Exact rectangular subtraction preserves residual source, destination and port ranges. */
export function subtractFlow(
  flow: FlowSlice,
  excluded: FlowSlice,
): FlowSlice[] {
  const overlap = intersectFlow(flow, excluded);
  if (!overlap) return [flow];
  const residual: FlowSlice[] = [];
  let core = { ...flow };
  for (const dimension of ['source', 'destination', 'ports'] as const) {
    const whole = core[dimension];
    const cut = overlap[dimension];
    if (whole.start < cut.start)
      residual.push({
        ...core,
        [dimension]: { start: whole.start, end: cut.start - 1 },
      });
    if (cut.end < whole.end)
      residual.push({
        ...core,
        [dimension]: { start: cut.end + 1, end: whole.end },
      });
    core = { ...core, [dimension]: { ...cut } };
  }
  return residual;
}
export function flowVolume(flow: FlowSlice): number {
  return (
    (flow.source.end - flow.source.start + 1) *
    (flow.destination.end - flow.destination.start + 1) *
    (flow.ports.end - flow.ports.start + 1)
  );
}
export function exceptionState(
  exception: RiskException,
  now: string,
  control?: RiskControl,
  policy?: RiskPolicy,
): ExceptionState {
  if (exception.state === 'revoked') return 'revoked';
  const start = Date.parse(exception.startsAt);
  const end = Date.parse(exception.endsAt);
  const time = Date.parse(now);
  if (![start, end, time].every(Number.isFinite) || start >= end)
    return 'review';
  if (time < start) return 'scheduled';
  if (time >= end) return 'expired';
  if (
    !control ||
    !policy ||
    exception.controlVersion !== control.version ||
    exception.policyFingerprint !== policy.fingerprint
  )
    return 'review';
  return 'active';
}
export function exceptionFlows(exception: RiskException): FlowSlice[] {
  const services = parseServices(exception.services);
  return addressSet(exception.sourceNetworks).flatMap((source) =>
    addressSet(exception.destinationNetworks).flatMap((destination) =>
      services.map(({ protocol, ports }) => ({
        source,
        destination,
        protocol,
        ports,
      })),
    ),
  );
}
export function evaluateRisks(
  policies: readonly RiskPolicy[],
  controls: readonly RiskControl[],
  ports: readonly PortDefinition[],
  exceptions: readonly RiskException[],
  now: string,
): RiskFinding[] {
  const findings: RiskFinding[] = [];
  for (const control of controls.filter((item) => item.enabled)) {
    for (const policy of policies.filter((item) => item.enabled)) {
      if (
        !(
          control.fromZones.includes('*') ||
          control.fromZones.includes(policy.from)
        ) ||
        !(
          control.toZones.includes('*') || control.toZones.includes(policy.to)
        ) ||
        !(control.action === 'any' || control.action === policy.action)
      )
        continue;
      if (!control.sourceNetworks.length || !control.destinationNetworks.length)
        continue;
      if (control.kind === 'unresolved') {
        if (policy.unresolved.length)
          findings.push({
            id: `${control.id}:${policy.id}`,
            policy,
            control,
            rawSlices: [],
            effectiveSlices: [],
            exceptionIds: [],
            status: 'unknown',
            coverage: 'partial',
            reasons: [...policy.unresolved],
            matchedPorts: [],
          });
        continue;
      }
      const catalog = ports.filter((port) => control.portIds.includes(port.id));
      const unresolvedField = (field: 'source' | 'destination' | 'service') =>
        policy.unresolved.some((reason) =>
          /^(source|destination|service):/u.test(reason)
            ? reason.startsWith(`${field}:`)
            : true,
        );
      const selected = parseServices(
        catalog.map((port) => `${port.protocol}/${port.ports}`),
      );
      if (!selected.length) continue;
      const services = parseServices(
        policy.services,
        control.includeAnyService,
      ).flatMap((service) =>
        selected
          .filter((candidate) => candidate.protocol === service.protocol)
          .map((candidate) => ({
            protocol: service.protocol,
            ports: intersectInterval(service.ports, candidate.ports),
          }))
          .filter((item): item is { protocol: Protocol; ports: Interval } =>
            Boolean(item.ports),
          ),
      );
      // An unresolved application service or dynamic object is not proof of no match.
      if (!services.length && !unresolvedField('service')) continue;
      const sources = intersectionSet(
        addressSet(policy.source),
        addressSet(control.sourceNetworks),
      );
      const destinations = intersectionSet(
        addressSet(policy.destination),
        addressSet(control.destinationNetworks),
      );
      if (!sources.length && !unresolvedField('source')) continue;
      if (!destinations.length && !unresolvedField('destination')) continue;
      const rawSlices = sources.flatMap((source) =>
        destinations.flatMap((destination) =>
          services.map((service) => ({ source, destination, ...service })),
        ),
      );
      const coverage = policy.unresolved.length ? 'partial' : 'complete';
      if (!rawSlices.length && coverage === 'complete') continue;
      let effectiveSlices = rawSlices;
      const exceptionIds: string[] = [];
      for (const exception of exceptions) {
        if (
          exception.controlId !== control.id ||
          exception.policyId !== policy.id ||
          exceptionState(exception, now, control, policy) !== 'active'
        )
          continue;
        const cuts = exceptionFlows(exception);
        if (
          !effectiveSlices.some((flow) =>
            cuts.some((cut) => intersectFlow(flow, cut)),
          )
        )
          continue;
        exceptionIds.push(exception.id);
        for (const cut of cuts)
          effectiveSlices = effectiveSlices.flatMap((flow) =>
            subtractFlow(flow, cut),
          );
      }
      findings.push({
        id: `${control.id}:${policy.id}`,
        policy,
        control,
        rawSlices,
        effectiveSlices,
        exceptionIds,
        status: effectiveSlices.length
          ? exceptionIds.length
            ? 'partial'
            : 'open'
          : coverage === 'partial'
            ? 'unknown'
            : 'excepted',
        coverage,
        reasons: policy.unresolved.length ? [...policy.unresolved] : [],
        matchedPorts: catalog
          .filter((port) =>
            services.some(
              (service) =>
                service.protocol === port.protocol &&
                intersectInterval(
                  service.ports,
                  parsePortRange(port.ports) ?? { start: -1, end: -1 },
                ),
            ),
          )
          .map((port) => port.name),
      });
    }
  }
  return findings;
}
export function ipText(value: number): string {
  return [24, 16, 8, 0]
    .map((shift) => Math.floor(value / 2 ** shift) % 256)
    .join('.');
}
/** Lossless IPv4 CIDRs for form inputs; never enumerate every address. */
export function intervalCIDRs(interval: Interval): string[] {
  const result: string[] = [];
  let start = interval.start;
  while (start <= interval.end) {
    let size = 1;
    while (
      size < 2 ** 32 &&
      start % (size * 2) === 0 &&
      start + size * 2 - 1 <= interval.end
    )
      size *= 2;
    result.push(`${ipText(start)}/${32 - Math.log2(size)}`);
    start += size;
  }
  return result;
}
export function findingNetworks(
  flows: readonly FlowSlice[],
  field: 'source' | 'destination',
): string[] {
  return mergeIntervals(flows.map((flow) => flow[field])).flatMap(
    intervalCIDRs,
  );
}
export function addressLabel(interval: Interval): string {
  if (interval.start === 0 && interval.end === 2 ** 32 - 1) return 'ANY';
  if (interval.start === interval.end) return `${ipText(interval.start)}/32`;
  const length = interval.end - interval.start + 1;
  const prefix = 32 - Math.log2(length);
  return Number.isInteger(prefix) && interval.start % length === 0
    ? `${ipText(interval.start)}/${prefix}`
    : `${ipText(interval.start)} – ${ipText(interval.end)}`;
}
export function serviceLabel(
  flow: Pick<FlowSlice, 'protocol' | 'ports'>,
): string {
  return `${flow.protocol}/${flow.ports.start}${flow.ports.end === flow.ports.start ? '' : `-${flow.ports.end}`}`;
}
export function flowSummary(flows: readonly FlowSlice[]) {
  return {
    source: [...new Set(flows.map((flow) => addressLabel(flow.source)))],
    destination: [
      ...new Set(flows.map((flow) => addressLabel(flow.destination))),
    ],
    services: [...new Set(flows.map(serviceLabel))],
  };
}
