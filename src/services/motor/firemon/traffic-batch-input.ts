import {
  TRAFFIC_LIMITS,
  type TrafficAddressRange,
  type TrafficDraftRow,
  type TrafficIssue,
  type TrafficProtocol,
  type TrafficServiceRange,
  type TrafficValidation,
} from './traffic-batch-types';

export class TrafficBatchError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'TrafficBatchError';
  }
}

export function ipv4Text(value: number): string {
  return [24, 16, 8, 0]
    .map((shift) => Math.floor(value / 2 ** shift) % 256)
    .join('.');
}

export function parseTrafficAddress(
  text: string,
): TrafficAddressRange | undefined {
  const match =
    /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})(?:\/(0|[1-9]\d?))?$/u.exec(
      text,
    );
  if (!match) return undefined;
  const parts = match.slice(1, 5).map(Number);
  const prefix = match[5] === undefined ? 32 : Number(match[5]);
  if (parts.some((part) => part > 255) || prefix > 32) return undefined;
  const ip = parts.reduce((value, part) => value * 256 + part, 0);
  const size = 2 ** (32 - prefix);
  const start = Math.floor(ip / size) * size;
  if (ip !== start) return undefined;
  return {
    text: prefix === 32 ? ipv4Text(start) : `${ipv4Text(start)}/${prefix}`,
    start,
    end: start + size - 1,
    prefix,
  };
}

/** Exact union; adjacent ranges merge without adding any address. */
export function rangesToAddresses(
  ranges: readonly { start: number; end: number }[],
): TrafficAddressRange[] {
  const sorted = ranges
    .map((range) => ({ ...range }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const range of sorted) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end + 1)
      previous.end = Math.max(previous.end, range.end);
    else merged.push(range);
  }
  return merged.flatMap((range) => {
    const result: TrafficAddressRange[] = [];
    let start = range.start;
    while (start <= range.end) {
      let size = 1;
      while (
        size < 2 ** 32 &&
        start % (size * 2) === 0 &&
        size * 2 <= range.end - start + 1
      )
        size *= 2;
      const prefix = 32 - Math.log2(size);
      result.push({
        text: prefix === 32 ? ipv4Text(start) : `${ipv4Text(start)}/${prefix}`,
        start,
        end: start + size - 1,
        prefix,
      });
      start += size;
    }
    return result;
  });
}

function tokens(text: string): string[] {
  return text
    .trim()
    .split(/[\s,，;；]+/u)
    .filter(Boolean);
}

export function parseTrafficAddressSet(
  text: string,
  field: 'source' | 'destination',
) {
  const errors: TrafficIssue[] = [];
  const values = tokens(text);
  const label = field === 'source' ? '源 IP' : '目的 IP';
  if (!values.length)
    errors.push({
      field,
      code: 'required',
      message: `请输入${label}，空白不代表 ANY。`,
    });
  if (
    text.length > TRAFFIC_LIMITS.fieldCharacters ||
    values.length > TRAFFIC_LIMITS.fieldItems
  ) {
    errors.push({
      field,
      code: 'item_limit',
      message: `${label}最多 ${TRAFFIC_LIMITS.fieldItems} 项。`,
    });
    return { values: [] as TrafficAddressRange[], errors };
  }
  const ranges: TrafficAddressRange[] = [];
  for (const token of values) {
    const range = parseTrafficAddress(token);
    if (range) {
      ranges.push(range);
      continue;
    }
    let message =
      '请输入合法 IPv4 或网络地址 CIDR，不支持地址范围、域名或对象名称。';
    let code = 'invalid_ipv4';
    if (/^(any|all|\*)$/iu.test(token)) {
      code = 'implicit_any';
      message = '不接受 ANY、ALL 或 *，请明确输入地址范围。';
    } else if (token.includes(':')) {
      code = 'ipv6_unsupported';
      message = '当前批量模型不支持 IPv6，请使用 IPv4。';
    } else {
      const [ip, prefixText] = token.split('/');
      const host = parseTrafficAddress(ip);
      const prefix = Number(prefixText);
      if (
        host &&
        /^(0|[1-9]\d?)$/u.test(prefixText ?? '') &&
        prefix >= 0 &&
        prefix <= 32
      ) {
        const canonical = ipv4Text(
          Math.floor(host.start / 2 ** (32 - prefix)) * 2 ** (32 - prefix),
        );
        code = 'cidr_host_bits';
        message = `CIDR 含主机位，请明确改为 ${canonical}/${prefix}，或仅输入该主机 IP。`;
      }
    }
    errors.push({ field, code, message, token });
  }
  return { values: rangesToAddresses(ranges), errors };
}

export function serviceText(protocol: TrafficProtocol, start = 0, end = start) {
  return protocol === 'ip'
    ? 'IP'
    : `${protocol.toUpperCase()}/${start}${start === end ? '' : `-${end}`}`;
}

export function normalizeTrafficServices(
  values: readonly TrafficServiceRange[],
): TrafficServiceRange[] {
  if (values.some((value) => value.protocol === 'ip'))
    return [{ text: 'IP', protocol: 'ip', portStart: 0, portEnd: 0 }];
  return (['tcp', 'udp'] as const).flatMap((protocol) => {
    const sorted = values
      .filter((value) => value.protocol === protocol)
      .map((value) => ({ ...value }))
      .sort((a, b) => a.portStart - b.portStart);
    const merged: TrafficServiceRange[] = [];
    for (const value of sorted) {
      const previous = merged.at(-1);
      if (previous && value.portStart <= previous.portEnd + 1) {
        previous.portEnd = Math.max(previous.portEnd, value.portEnd);
        previous.text = serviceText(
          protocol,
          previous.portStart,
          previous.portEnd,
        );
      } else merged.push(value);
    }
    return merged;
  });
}

export function parseTrafficServices(
  text: string,
  protocol: TrafficProtocol = 'tcp',
) {
  const errors: TrafficIssue[] = [];
  if (!['tcp', 'udp', 'ip'].includes(protocol))
    return {
      values: [] as TrafficServiceRange[],
      errors: [
        {
          field: 'protocol' as const,
          code: 'unsupported_protocol',
          message: '请选择 TCP、UDP 或 IP。',
        },
      ],
    };
  if (protocol === 'ip') {
    if (text.trim())
      errors.push({
        field: 'ports',
        code: 'ip_with_ports',
        message: 'IP 表示全部 IP 协议，不能同时填写端口。',
      });
    return {
      values: [{ text: 'IP', protocol, portStart: 0, portEnd: 0 }],
      errors,
    };
  }
  const parts = tokens(text);
  if (!parts.length)
    errors.push({
      field: 'ports',
      code: 'required',
      message: '请输入服务端口，空白不代表全部端口。',
    });
  if (
    text.length > TRAFFIC_LIMITS.fieldCharacters ||
    parts.length > TRAFFIC_LIMITS.fieldItems
  )
    return {
      values: [] as TrafficServiceRange[],
      errors: [
        {
          field: 'ports' as const,
          code: 'item_limit',
          message: `服务最多 ${TRAFFIC_LIMITS.fieldItems} 项。`,
        },
      ],
    };
  if (parts.some((part) => part.toUpperCase() === 'IP')) {
    if (parts.length !== 1)
      errors.push({
        field: 'ports',
        code: 'ip_with_ports',
        message: 'IP 已包含全部 IP 协议，不能与 TCP/UDP 端口同时输入。',
      });
    return {
      values: [
        { text: 'IP', protocol: 'ip' as const, portStart: 0, portEnd: 0 },
      ],
      errors,
    };
  }
  const values: TrafficServiceRange[] = [];
  for (const token of parts) {
    const match = /^(?:(TCP|UDP)\/)?(\d{1,5})(?:-(\d{1,5}))?$/iu.exec(token);
    const start = Number(match?.[2]);
    const end = Number(match?.[3] ?? match?.[2]);
    if (!match || start < 1 || end > 65535 || start > end) {
      errors.push({
        field: 'ports',
        code: /^IP\//iu.test(token) ? 'ip_with_ports' : 'invalid_service',
        message:
          '使用 1–65535 端口或范围，如 TCP/443、UDP/53、TCP/8000-8010；不接受 ANY 或 IP/端口。',
        token,
      });
      continue;
    }
    const selected = (match[1]?.toLowerCase() ?? protocol) as 'tcp' | 'udp';
    values.push({
      text: serviceText(selected, start, end),
      protocol: selected,
      portStart: start,
      portEnd: end,
    });
  }
  return { values: normalizeTrafficServices(values), errors };
}

export function validateTrafficRow(row: TrafficDraftRow): TrafficValidation {
  const source = parseTrafficAddressSet(row.source, 'source');
  const destination = parseTrafficAddressSet(row.destination, 'destination');
  const service = parseTrafficServices(row.ports, row.protocol);
  const errors = [...source.errors, ...destination.errors, ...service.errors];
  if (!row.id || row.id.length > 128)
    errors.push({
      field: 'row',
      code: 'invalid_row_id',
      message: '需求行标识缺失或过长。',
    });
  if ((row.remark?.length ?? 0) > TRAFFIC_LIMITS.remarkCharacters)
    errors.push({
      field: 'remark',
      code: 'remark_limit',
      message: `备注最多 ${TRAFFIC_LIMITS.remarkCharacters} 个字符。`,
    });
  const combinationCount =
    source.values.length * destination.values.length * service.values.length;
  if (combinationCount > TRAFFIC_LIMITS.combinationsPerRow)
    errors.push({
      field: 'row',
      code: 'combination_limit',
      message: `本行有 ${combinationCount} 个组合，超过 ${TRAFFIC_LIMITS.combinationsPerRow} 个上限，请拆分需求。`,
    });
  const warnings: string[] = [];
  if (
    source.values.some((value) => value.prefix === 0) ||
    destination.values.some((value) => value.prefix === 0)
  )
    warnings.push(
      '显式 /0 涵盖全部 IPv4 地址，需要单独核实，不能自动设计放行。',
    );
  if (service.values.some((value) => value.protocol === 'ip'))
    warnings.push('IP 表示全部 IP 协议，并非 TCP 的全部端口；必须人工核实。');
  if (errors.length) return { valid: false, errors, warnings };
  return {
    valid: true,
    errors,
    warnings,
    normalized: {
      sources: source.values.map((value) => value.text),
      destinations: destination.values.map((value) => value.text),
      services: service.values.map((value) => value.text),
      sourceRanges: source.values,
      destinationRanges: destination.values,
      serviceRanges: service.values,
      combinationCount,
    },
  };
}

let rowSequence = 0;
export function createTrafficDraftRow(
  input: Partial<TrafficDraftRow> = {},
): TrafficDraftRow {
  rowSequence += 1;
  return {
    id:
      globalThis.crypto?.randomUUID?.() ??
      `traffic-${Date.now()}-${rowSequence}`,
    source: '',
    destination: '',
    protocol: 'tcp',
    ports: '',
    ...input,
  };
}

export function trafficServiceInput(
  row: Pick<TrafficDraftRow, 'protocol' | 'ports'>,
): string {
  if (row.protocol === 'ip') return row.ports.trim() ? `IP/${row.ports}` : 'IP';
  return tokens(row.ports)
    .map((token) =>
      /^(TCP|UDP)\//iu.test(token) || token.toUpperCase() === 'IP'
        ? token
        : `${row.protocol.toUpperCase()}/${token}`,
    )
    .join('\n');
}

export function trafficRowToTsv(row: TrafficDraftRow): string {
  return [
    row.source,
    row.destination,
    trafficServiceInput(row),
    row.remark ?? '',
  ]
    .map((value) => {
      let start = 0;
      while (
        start < value.length &&
        (value.charCodeAt(start) <= 32 || /\s/u.test(value[start]))
      )
        start += 1;
      const safe = ['=', '+', '-', '@'].includes(value[start] ?? '')
        ? `'${value}`
        : value;
      return /[\t\r\n"]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
    })
    .join('\t');
}

/** Stable, non-cryptographic digest; validation still compares the complete candidate data. */
export function trafficDigest(value: unknown): string {
  const text = JSON.stringify(value);
  let a = 2166136261;
  let b = 2246822519;
  for (const character of text) {
    a = Math.imul(a ^ character.charCodeAt(0), 16777619);
    b = Math.imul(b ^ character.charCodeAt(0), 3266489917);
  }
  return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}

export function mergeTrafficDraftRows(
  current: readonly TrafficDraftRow[],
  imported: readonly TrafficDraftRow[],
  mode: 'append' | 'replace',
): TrafficDraftRow[] {
  const rows = (
    mode === 'append' ? [...current, ...imported] : [...imported]
  ).map((row) => ({ ...row }));
  if (rows.length > TRAFFIC_LIMITS.rows)
    throw new TrafficBatchError(
      'row_limit',
      `最多保留 ${TRAFFIC_LIMITS.rows} 条需求，请拆分工作簿。`,
    );
  if (new Set(rows.map((row) => row.id)).size !== rows.length)
    throw new TrafficBatchError(
      'duplicate_row_id',
      '需求行标识重复，未变更当前草稿。',
    );
  return rows;
}
