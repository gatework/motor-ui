import { ledgerRules } from './live/catalogue';
import { addressBounds } from './live/operands';
import type { PolicyRule } from './types';

export { addressBounds, ledgerRules };
export type PolicyField = 'source' | 'destination' | 'service';
export type ValueResolution =
  | 'exact'
  | 'fqdn'
  | 'dynamic'
  | 'any'
  | 'unresolved';
export type ValueOrigin = {
  objectId?: number;
  objectName: string;
  path: string[];
  pathIds: number[];
};
export type PolicyValue = {
  key: string;
  value: string;
  kind: 'address' | 'service';
  resolution: ValueResolution;
  protocol?: 'TCP' | 'UDP' | 'ICMP';
  portStart?: number;
  portEnd?: number;
  origins: ValueOrigin[];
};
export type LedgerRule = PolicyRule & {
  evidenceStatus?: 'exact' | 'conditional' | 'unresolved' | 'unavailable';
  evidenceNotes?: string[];
  fields: Record<PolicyField, PolicyValue[]>;
  definitions: Record<PolicyField, string[]>;
  owner: string;
};
export function policyAction(rule: PolicyRule) {
  if (rule.actionKnown === false) return { label: '未确定', color: 'default' };
  return rule.action === 'allow'
    ? { label: '允许', color: 'success' }
    : { label: '拒绝', color: 'error' };
}
export function parseIPv4Range(
  raw: string,
): { start: number; end: number; prefix: number } | undefined {
  const text = raw.trim();
  const pair = /^(\d+\.\d+\.\d+\.\d+)\s*-\s*(\d+\.\d+\.\d+\.\d+)$/u.exec(text);
  if (pair) {
    const left = parseIPv4Range(pair[1]),
      right = parseIPv4Range(pair[2]);
    return left && right && left.start <= right.start
      ? { start: left.start, end: right.start, prefix: -1 }
      : undefined;
  }
  const match =
    /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/u.exec(text);
  if (!match) return undefined;
  const octets = match.slice(1, 5).map(Number);
  if (octets.some((n) => n > 255)) return undefined;
  const prefix = match[5] === undefined ? 32 : Number(match[5]);
  if (prefix > 32) return undefined;
  const numeric = octets.reduce((n, octet) => n * 256 + octet, 0);
  const width = 2 ** (32 - prefix);
  const start = Math.floor(numeric / width) * width;
  return { start, end: start + width - 1, prefix };
}

export function parsePortRange(
  raw: string,
): { start: number; end: number } | undefined {
  const match = /^(\d{1,5})(?:\s*-\s*(\d{1,5}))?$/u.exec(raw.trim());
  if (!match) return undefined;
  const start = Number(match[1]);
  const end = Number(match[2] ?? match[1]);
  return start <= end && end <= 65535 ? { start, end } : undefined;
}

function valueKey(value: PolicyValue) {
  const range =
    value.kind === 'address' && value.resolution === 'exact'
      ? addressBounds(value.value)
      : undefined;
  return range
    ? `address:exact:${range.family}:${range.start}-${range.end}`
    : `${value.kind}:${value.resolution}:${value.value.toLowerCase()}`;
}

/** Deduplicate only equal values, never erase the native object/path provenance. */
export function deduplicateValues(
  values: readonly PolicyValue[],
): PolicyValue[] {
  const byKey = new Map<string, PolicyValue>();
  for (const value of values) {
    const key = valueKey(value);
    const entry = byKey.get(key) ?? { ...value, key, origins: [] };
    for (const origin of value.origins) {
      if (
        !entry.origins.some(
          (existing) =>
            existing.path.join('→') === origin.path.join('→') &&
            existing.objectId === origin.objectId,
        )
      ) {
        entry.origins.push({
          ...origin,
          path: [...origin.path],
          pathIds: [...origin.pathIds],
        });
      }
    }
    byKey.set(key, entry);
  }
  return [...byKey.values()];
}

export function summarizeValues(values: readonly PolicyValue[], limit = 3) {
  const unique = deduplicateValues(values);
  const maximum = Math.max(0, Math.floor(limit));
  return {
    visible: unique.slice(0, maximum),
    hidden: Math.max(0, unique.length - maximum),
    total: unique.length,
  };
}

export function getLedgerField(ruleId: number, field: PolicyField) {
  return ledgerRules.find((rule) => rule.id === ruleId)?.fields[field] ?? [];
}

export const fieldLabels: Record<PolicyField, string> = {
  source: '源地址',
  destination: '目的地址',
  service: '服务端口',
};
export type MatchMode = 'contains' | 'exact' | 'overlaps';
export type LedgerLookupKind = 'address' | 'service';
export type LedgerLookupState = {
  value: string;
  protocol: 'TCP' | 'UDP';
  field: 'both' | 'source' | 'destination';
  mode: MatchMode;
  includeAny: boolean;
  submitted: boolean;
};

export function defaultLedgerLookupState(
  _kind: LedgerLookupKind,
): LedgerLookupState {
  return {
    value: '',
    protocol: 'TCP',
    field: 'both',
    mode: 'contains',
    includeAny: false,
    submitted: false,
  };
}

/** Each ledger owns its query keys; drawer navigation keeps the full URL. */
export function readLedgerLookupState(
  params: URLSearchParams,
  kind: LedgerLookupKind,
): LedgerLookupState {
  const fallback = defaultLedgerLookupState(kind);
  const value = params.get(`${kind}Query`) ?? fallback.value;
  const mode = params.get(`${kind}Match`);
  const field = params.get(`${kind}Field`);
  return {
    value,
    protocol: params.get(`${kind}Protocol`) === 'UDP' ? 'UDP' : 'TCP',
    field: field === 'source' || field === 'destination' ? field : 'both',
    mode: mode === 'exact' || mode === 'overlaps' ? mode : 'contains',
    includeAny: params.get(`${kind}Any`) === '1',
    submitted:
      params.get(`${kind}Searched`) === '1' &&
      Boolean(
        kind === 'address' ? addressBounds(value) : parsePortRange(value),
      ),
  };
}

export function ledgerLookupParams(
  kind: LedgerLookupKind,
  state: LedgerLookupState,
): Record<string, string | undefined> {
  return {
    [`${kind}Query`]: state.value,
    [`${kind}Protocol`]: kind === 'service' ? state.protocol : undefined,
    [`${kind}Field`]: kind === 'address' ? state.field : undefined,
    [`${kind}Match`]: state.mode,
    [`${kind}Any`]: state.includeAny ? '1' : undefined,
    [`${kind}Searched`]: state.submitted ? '1' : undefined,
  };
}

export type LedgerMatch = {
  rule: LedgerRule;
  field: PolicyField;
  value: PolicyValue;
  reason: string;
};
function rangesMatch<T extends bigint | number>(
  value: { start: T; end: T },
  query: { start: T; end: T },
  mode: MatchMode,
) {
  if (mode === 'exact')
    return value.start === query.start && value.end === query.end;
  if (mode === 'overlaps')
    return value.start <= query.end && query.start <= value.end;
  return value.start <= query.start && value.end >= query.end;
}
export function findAddressPolicies(
  query: string,
  options: {
    field: 'both' | 'source' | 'destination';
    mode: MatchMode;
    includeAny: boolean;
  },
): LedgerMatch[] {
  const range = addressBounds(query);
  if (!range) return [];
  return ledgerRules.flatMap((rule) =>
    (['source', 'destination'] as const)
      .filter((field) => options.field === 'both' || options.field === field)
      .flatMap((field) =>
        rule.fields[field].flatMap((value) => {
          if (value.resolution === 'any')
            return options.includeAny
              ? [{ rule, field, value, reason: 'ANY 覆盖查询范围' }]
              : [];
          if (value.resolution !== 'exact') return [];
          const candidate = addressBounds(value.value);
          if (
            !candidate ||
            candidate.family !== range.family ||
            !rangesMatch(candidate, range, options.mode)
          )
            return [];
          return [
            {
              rule,
              field,
              value,
              reason:
                candidate.start === range.start && candidate.end === range.end
                  ? '精确匹配'
                  : options.mode === 'overlaps'
                    ? '地址范围相交'
                    : '对象范围包含查询地址',
            },
          ];
        }),
      ),
  );
}
export function findServicePolicies(
  protocol: 'TCP' | 'UDP',
  query: string,
  options: { mode: MatchMode; includeAny: boolean },
): LedgerMatch[] {
  const range = parsePortRange(query);
  if (!range) return [];
  return ledgerRules.flatMap((rule) =>
    rule.fields.service.flatMap((value) => {
      if (value.resolution === 'any')
        return options.includeAny
          ? [
              {
                rule,
                field: 'service' as const,
                value,
                reason: 'ANY 覆盖查询服务',
              },
            ]
          : [];
      if (
        value.resolution !== 'exact' ||
        value.protocol !== protocol ||
        value.portStart === undefined ||
        value.portEnd === undefined
      )
        return [];
      if (
        !rangesMatch(
          { start: value.portStart, end: value.portEnd },
          range,
          options.mode,
        )
      )
        return [];
      return [
        {
          rule,
          field: 'service' as const,
          value,
          reason:
            value.portStart === range.start && value.portEnd === range.end
              ? '协议与端口精确匹配'
              : options.mode === 'overlaps'
                ? '协议相同、端口范围相交'
                : '协议相同、服务范围包含查询端口',
        },
      ];
    }),
  );
}
