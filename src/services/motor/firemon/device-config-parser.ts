/** A deliberately bounded PAN-OS set parser. It never executes configuration. */
export const DEVICE_PARSER_VERSION = 'panos-set/1.0';
export const CONFIG_FILE_MAX_BYTES = 2 * 1024 * 1024;
export const CONFIG_FILE_MAX_LINES = 10_000;

export type ConfigEntityKind =
  | 'address'
  | 'address-group'
  | 'service'
  | 'service-group'
  | 'zone'
  | 'rule';
export type ParsedConfigEntity = {
  key: string;
  kind: ConfigEntityKind;
  name: string;
  scope: string;
  fields: Record<string, string[]>;
  lineNumbers: number[];
};
export type ConfigParseLine = {
  number: number;
  text: string;
  status: 'recognized' | 'unsupported' | 'invalid' | 'ignored' | 'redacted';
  reason?: string;
  entityKey?: string;
};
export type ConfigParseReport = {
  parserVersion: string;
  status: 'ready' | 'partial' | 'failed';
  serverObjectCount?: number;
  recognized: number;
  unsupported: number;
  invalid: number;
  redacted: number;
  entities: ParsedConfigEntity[];
  lines: ConfigParseLine[];
  displayText: string;
  errors: string[];
};

/** Whole sensitive lines and PEM blocks are suppressed, including unsupported syntax. */
export function redactDeviceConfig(text: string): string {
  let privateBlock = false;
  return text
    .replace(/^\uFEFF/u, '')
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((line) => {
      const begin = /-----BEGIN .*?(?:PRIVATE KEY|CERTIFICATE)-----/u.test(
        line,
      );
      const sensitive =
        /(?:password|passwd|phash|secret|private[-_ ]key|pre-shared-key|api[-_]key|access[-_]token|auth[-_]token|community|authentication-key|master-key)\b/iu.test(
          line,
        ) ||
        /(?:^|\s)[a-z][a-z0-9+.-]{0,20}:\/\/[^\s/@]+:[^\s/@]+@/iu.test(line);
      const hidden = privateBlock || begin || sensitive;
      if (begin) privateBlock = true;
      if (/-----END .*?(?:PRIVATE KEY|CERTIFICATE)-----/u.test(line))
        privateBlock = false;
      return hidden ? '# [敏感配置已脱敏]' : line;
    })
    .join('\n');
}

function tokenize(line: string): string[] {
  const result: string[] = [];
  let token = '';
  let quote: string | undefined;
  let escaped = false;
  let started = false;
  const flush = () => {
    if (started) result.push(token);
    token = '';
    started = false;
  };
  for (const char of line) {
    if (escaped) {
      token += char;
      escaped = false;
      started = true;
      continue;
    }
    if (quote) {
      if (char === '\\') escaped = true;
      else if (char === quote) quote = undefined;
      else token += char;
      started = true;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/u.test(char)) flush();
    else if (char === '[' || char === ']') {
      flush();
      result.push(char);
    } else {
      token += char;
      started = true;
    }
  }
  if (quote || escaped) throw new Error('引号未闭合或转义不完整');
  flush();
  return result;
}

function values(tokens: string[]) {
  if (tokens[0] === '[') {
    if (
      tokens.at(-1) !== ']' ||
      tokens.slice(1, -1).some((token) => token === '[' || token === ']')
    )
      throw new Error('列表括号不匹配');
    return tokens.slice(1, -1);
  }
  if (tokens.some((token) => token === '[' || token === ']'))
    throw new Error('列表括号不匹配');
  return tokens;
}

function ipv4(value: string): number | undefined {
  const parts = value.split('.');
  if (
    parts.length !== 4 ||
    parts.some((part) => !/^\d{1,3}$/u.test(part) || Number(part) > 255)
  )
    return undefined;
  return parts.reduce((n, part) => n * 256 + Number(part), 0);
}

function validateAddress(field: string, value: string) {
  if (field === 'ip-netmask') {
    const [address, prefix, extra] = value.split('/');
    if (
      ipv4(address) === undefined ||
      extra !== undefined ||
      (prefix !== undefined &&
        (!/^\d{1,2}$/u.test(prefix) || Number(prefix) > 32))
    )
      throw new Error('IPv4 地址或前缀无效；本解析器不展开 IPv6');
  } else if (field === 'ip-range') {
    const parts = value.split('-');
    const left = ipv4(parts[0]);
    const right = ipv4(parts[1] ?? '');
    if (
      parts.length !== 2 ||
      left === undefined ||
      right === undefined ||
      left > right
    )
      throw new Error('IPv4 地址范围无效或起止颠倒');
  } else if (
    field === 'fqdn' &&
    !/^(?=.{1,253}$)[a-z0-9*][a-z0-9.*_-]*$/iu.test(value)
  )
    throw new Error('FQDN 定义无效');
}

function validatePorts(value: string) {
  if (
    !value.split(',').every((range) => {
      const ports = range.split('-');
      return (
        ports.length <= 2 &&
        ports.every(
          (port) => /^\d{1,5}$/u.test(port) && Number(port) <= 65535,
        ) &&
        (ports.length === 1 || Number(ports[0]) <= Number(ports[1]))
      );
    })
  )
    throw new Error('端口或端口范围无效');
}

type ParsedCommand = {
  kind: ConfigEntityKind;
  name: string;
  scope: string;
  field: string;
  values: string[];
  multiple: boolean;
};
function command(tokens: string[], context: string): ParsedCommand | undefined {
  if (tokens[0] !== 'set') return undefined;
  let scope: string;
  let path: string[];
  if (tokens[1] === 'vsys') {
    if (!tokens[2] || tokens[2] !== context)
      throw new Error(`配置上下文与当前 ${context} 不一致`);
    scope = tokens[2];
    path = tokens.slice(3);
  } else if (tokens[1] === 'shared') {
    scope = 'shared';
    path = tokens.slice(2);
  } else if (
    [
      'address',
      'address-group',
      'service',
      'service-group',
      'zone',
      'rulebase',
    ].includes(tokens[1])
  ) {
    // PAN-OS exports from within a vsys also use context-relative set commands.
    scope = context;
    path = tokens.slice(1);
  } else return undefined;
  let kind = path[0] as ConfigEntityKind;
  if (path[0] === 'rulebase' && path[1] === 'security' && path[2] === 'rules') {
    kind = 'rule';
    path = path.slice(2);
  }
  if (
    ![
      'address',
      'address-group',
      'service',
      'service-group',
      'zone',
      'rule',
    ].includes(kind)
  )
    return undefined;
  const name = path[1];
  if (!name) throw new Error('缺少对象名称');
  let field = path[2];
  let data = values(path.slice(3));
  let multiple = false;
  if (kind === 'address') {
    if (!['ip-netmask', 'ip-range', 'fqdn', 'description'].includes(field))
      return undefined;
    if (data.length !== 1)
      throw new Error('地址字段必须是一个值；说明文字请使用引号');
    validateAddress(field, data[0]);
  } else if (kind === 'address-group') {
    if (field === 'dynamic' && data[0] === 'filter') {
      field = 'dynamic filter';
      data = data.slice(1);
    }
    if (!['static', 'dynamic filter', 'description'].includes(field))
      return undefined;
    multiple = field === 'static';
  } else if (kind === 'service') {
    if (
      field === 'protocol' &&
      ['tcp', 'udp'].includes(path[3]) &&
      ['port', 'source-port'].includes(path[4])
    ) {
      field = `protocol ${path[3]} ${path[4]}`;
      data = values(path.slice(5));
      if (data.length !== 1) throw new Error('端口字段必须是一个值');
      validatePorts(data[0]);
    } else if (field !== 'description') return undefined;
  } else if (kind === 'service-group') {
    if (!['members', 'description'].includes(field)) return undefined;
    multiple = field === 'members';
  } else if (kind === 'zone') {
    if (
      field !== 'network' ||
      !['layer3', 'zone-protection-profile'].includes(path[3])
    )
      return undefined;
    field = `network ${path[3]}`;
    data = values(path.slice(4));
    multiple = path[3] === 'layer3';
  } else {
    if (
      ![
        'from',
        'to',
        'source',
        'destination',
        'service',
        'application',
        'action',
        'disabled',
        'log-start',
        'log-end',
        'description',
        'tag',
      ].includes(field)
    )
      return undefined;
    multiple = [
      'from',
      'to',
      'source',
      'destination',
      'service',
      'application',
      'tag',
    ].includes(field);
    if (
      ['disabled', 'log-start', 'log-end'].includes(field) &&
      !['yes', 'no'].includes(data[0])
    )
      throw new Error('开关值必须为 yes 或 no');
    if (
      field === 'action' &&
      ![
        'allow',
        'deny',
        'drop',
        'reset-client',
        'reset-server',
        'reset-both',
      ].includes(data[0])
    )
      throw new Error('未知策略动作');
  }
  if (!data.length || (!multiple && data.length !== 1))
    throw new Error('字段值缺失或数量不符合当前语法');
  return { kind, name, scope, field, values: data, multiple };
}

export function parseDeviceConfig(
  raw: string,
  context: string,
): ConfigParseReport {
  const displayText = redactDeviceConfig(raw);
  const source = raw
    .replace(/^\uFEFF/u, '')
    .replace(/\r\n?/gu, '\n')
    .split('\n');
  const display = displayText.split('\n');
  const entities = new Map<string, ParsedConfigEntity>();
  const errors: string[] = [];
  if (new TextEncoder().encode(raw).byteLength > CONFIG_FILE_MAX_BYTES)
    errors.push('文件超过 2 MiB 限制');
  if (source.length > CONFIG_FILE_MAX_LINES)
    errors.push('配置超过 10,000 行限制');
  if (raw.includes('\u0000'))
    errors.push('检测到二进制内容或 NUL 字符，请提供 UTF-8 文本');
  const lines: ConfigParseLine[] = [];
  if (!errors.length)
    source.forEach((text, index) => {
      const row: ConfigParseLine = {
        number: index + 1,
        text: display[index],
        status: 'ignored',
      };
      if (display[index] !== text) {
        row.status = 'redacted';
        row.reason = '敏感配置保留于原始文件，展示与解析已排除';
      } else if (text.trim() && !text.trimStart().startsWith('#')) {
        try {
          const parsed = command(tokenize(text), context);
          if (!parsed) {
            row.status = 'unsupported';
            row.reason = '此行保留在原文，未参与对象级差异';
          } else {
            row.status = 'recognized';
            row.entityKey = `${parsed.scope}/${parsed.kind}/${parsed.name}`;
            const entity = entities.get(row.entityKey) ?? {
              key: row.entityKey,
              kind: parsed.kind,
              name: parsed.name,
              scope: parsed.scope,
              fields: {},
              lineNumbers: [],
            };
            entity.fields[parsed.field] = parsed.multiple
              ? [
                  ...new Set([
                    ...(entity.fields[parsed.field] ?? []),
                    ...parsed.values,
                  ]),
                ]
              : parsed.values;
            entity.lineNumbers.push(row.number);
            entities.set(row.entityKey, entity);
          }
        } catch (error) {
          row.status = 'invalid';
          row.reason =
            error instanceof Error ? error.message : '无法识别当前行';
        }
      }
      lines.push(row);
    });
  const recognized = lines.filter(
    (line) => line.status === 'recognized',
  ).length;
  const unsupported = lines.filter(
    (line) => line.status === 'unsupported',
  ).length;
  const invalid = lines.filter((line) => line.status === 'invalid').length;
  const redacted = lines.filter((line) => line.status === 'redacted').length;
  if (!recognized && !errors.length)
    errors.push('没有可识别的配置定义，不能替换当前基线');
  if (invalid)
    errors.push(`${invalid} 行存在语法或上下文错误，请修正后重新预览`);
  return {
    parserVersion: DEVICE_PARSER_VERSION,
    status: errors.length
      ? 'failed'
      : unsupported || redacted
        ? 'partial'
        : 'ready',
    recognized,
    unsupported,
    invalid,
    redacted,
    entities: [...entities.values()],
    lines,
    displayText,
    errors,
  };
}

export type ConfigDiffRow = {
  id: number;
  kind: 'equal' | 'added' | 'removed' | 'changed';
  leftLine?: number;
  rightLine?: number;
  left: string;
  right: string;
};
export type ConfigEntityChange = {
  key: string;
  name: string;
  kind: ConfigEntityKind;
  change: 'added' | 'removed' | 'changed';
  fields: string[];
};

/** Greedy unique-line anchors bound memory for large configuration files. */
export function compareDeviceConfigs(
  left: ConfigParseReport,
  right: ConfigParseReport,
) {
  const a = left.displayText.split('\n');
  const b = right.displayText.split('\n');
  const positions = new Map<string, number[]>();
  b.forEach((line, index) => {
    const existing = positions.get(line);
    if (existing) existing.push(index);
    else positions.set(line, [index]);
  });
  const rows: ConfigDiffRow[] = [];
  let ai = 0;
  let bi = 0;
  const emit = (endA: number, endB: number) => {
    while (ai < endA || bi < endB) {
      const hasA = ai < endA;
      const hasB = bi < endB;
      rows.push({
        id: rows.length,
        kind: hasA && hasB ? 'changed' : hasA ? 'removed' : 'added',
        leftLine: hasA ? ai + 1 : undefined,
        rightLine: hasB ? bi + 1 : undefined,
        left: hasA ? a[ai++] : '',
        right: hasB ? b[bi++] : '',
      });
    }
  };
  while (ai < a.length && bi < b.length) {
    if (a[ai] === b[bi]) {
      rows.push({
        id: rows.length,
        kind: 'equal',
        leftLine: ai + 1,
        rightLine: bi + 1,
        left: a[ai++],
        right: b[bi++],
      });
      continue;
    }
    let anchorA = -1;
    let anchorB = -1;
    for (let scan = ai; scan < Math.min(a.length, ai + 400); scan += 1) {
      const matches = positions.get(a[scan]);
      const found = matches?.find(
        (position) => position >= bi && position < bi + 400,
      );
      if (found !== undefined) {
        anchorA = scan;
        anchorB = found;
        break;
      }
    }
    if (anchorA < 0) {
      emit(Math.min(a.length, ai + 400), Math.min(b.length, bi + 400));
    } else emit(anchorA, anchorB);
  }
  emit(a.length, b.length);
  const oldEntities = new Map(
    left.entities.map((entity) => [entity.key, entity]),
  );
  const newEntities = new Map(
    right.entities.map((entity) => [entity.key, entity]),
  );
  const entities: ConfigEntityChange[] = [];
  for (const key of new Set([...oldEntities.keys(), ...newEntities.keys()])) {
    const before = oldEntities.get(key);
    const after = newEntities.get(key);
    const entity = after ?? before;
    if (!entity) continue;
    const fields = [
      ...new Set([
        ...Object.keys(before?.fields ?? {}),
        ...Object.keys(after?.fields ?? {}),
      ]),
    ].filter(
      (field) =>
        JSON.stringify(before?.fields[field]) !==
        JSON.stringify(after?.fields[field]),
    );
    if (fields.length)
      entities.push({
        key,
        name: entity.name,
        kind: entity.kind,
        change: !before ? 'added' : !after ? 'removed' : 'changed',
        fields,
      });
  }
  return {
    rows,
    entities,
    added: entities.filter((entity) => entity.change === 'added').length,
    changed: entities.filter((entity) => entity.change === 'changed').length,
    removed: entities.filter((entity) => entity.change === 'removed').length,
    lineChanges: rows.filter((row) => row.kind !== 'equal').length,
  };
}
