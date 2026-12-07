/** Firewall SDK address and service expressions as returned by Motor. */
export function record(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}
export function strings(v: unknown): string[] {
  if (v === null || v === undefined || v === '') return [];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (typeof v !== 'object') return [String(v)];
  const o = record(v);
  if (o.entry) return strings(o.entry);
  const values =
    o.from && o.to && typeof o.from === 'string'
      ? [`${o.from}-${o.to}`]
      : strings(
          o.name ??
            o.prefix ??
            o.fqdn ??
            o.address ??
            o.pool ??
            o.addresses ??
            o.value,
        );
  return o.exclude ? values.map((x) => `!${x}`) : values;
}
export function addressBounds(input: string) {
  const numberOf = (text: string) => {
    if (text.includes(':')) {
      if (!/^[a-f\d:.]+$/iu.test(text)) return;
      let raw: string;
      try {
        raw = new URL(`http://[${text}]/`).hostname.slice(1, -1);
      } catch {
        return;
      }
      const [a, b] = raw.split('::'),
        left = a ? a.split(':') : [],
        right = b ? b.split(':') : [];
      const hex = [
        ...left,
        ...Array(8 - left.length - right.length).fill('0'),
        ...right,
      ]
        .map((n) => n.padStart(4, '0'))
        .join('');
      return { n: BigInt(`0x${hex}`), bits: 128 };
    }
    const octets = text.split('.');
    if (
      octets.length !== 4 ||
      octets.some((n) => !/^(0|[1-9]\d{0,2})$/u.test(n) || Number(n) > 255)
    )
      return;
    return { n: octets.reduce((v, n) => (v << 8n) + BigInt(n), 0n), bits: 32 };
  };
  const [single, end, ...more] = input.trim().split(/\s*-\s*/u);
  if (more.length) return;
  const [ip, prefix, ...invalid] = single.split('/');
  const first = numberOf(ip);
  if (!first || invalid.length) return;
  if (end !== undefined) {
    const last = numberOf(end);
    if (
      !last ||
      last.bits !== first.bits ||
      prefix !== undefined ||
      first.n > last.n
    )
      return;
    return { family: first.bits, start: first.n, end: last.n };
  }
  if (
    prefix !== undefined &&
    (!/^\d{1,3}$/u.test(prefix) || Number(prefix) > first.bits)
  )
    return;
  const width = 1n << BigInt(first.bits - Number(prefix ?? first.bits));
  const start = (first.n / width) * width;
  return { family: first.bits, start, end: start + width - 1n };
}
function portInterval(v: unknown): string | undefined {
  const value = record(v);
  if (
    typeof value.low !== 'number' ||
    typeof value.high !== 'number' ||
    !Number.isInteger(value.low) ||
    !Number.isInteger(value.high) ||
    value.low < 0 ||
    value.low > value.high ||
    value.high > 65535
  )
    return;
  if (value.low === 0 && value.high === 65535) return 'any';
  return value.low === value.high
    ? String(value.low)
    : `${value.low}-${value.high}`;
}
export function inlineServices(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const entry = record(x);
    if (entry.any_protocol) return ['any'];
    const proto = String(entry.protocol ?? '').toUpperCase(),
      src = portInterval(entry.src),
      dst = portInterval(entry.dst);
    if (!proto || src === undefined || dst === undefined)
      return ['未解析的内联服务'];
    if (src === 'any' && dst === 'any') return [proto];
    if (
      (proto === 'ICMP' || proto === 'ICMPV6') &&
      typeof record(entry.dst).low === 'number' &&
      typeof record(entry.dst).high === 'number'
    ) {
      const low = Number(record(entry.dst).low),
        high = Number(record(entry.dst).high);
      if (low >> 8 === high >> 8) {
        const type = low >> 8,
          from = low & 255,
          to = high & 255;
        return [
          `${proto}/${type}${from === 0 && to === 255 ? '' : `/${from}${from === to ? '' : `-${to}`}`}`,
        ];
      }
    }
    return [`${proto}/${dst}${src === 'any' ? '' : `<-${src}`}`];
  });
}
