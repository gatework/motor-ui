/** Address-set arithmetic for explicit IPv4 bindings; never enumerates hosts. */
export type Ipv4Range = { start: number; end: number };
export type CidrEntry = Ipv4Range & { cidr: string };
export type ZoneRangePreview = {
  includedCidrs: string[];
  excludedCidrs: string[];
  routeExclusionCidrs: string[];
  ranges: Ipv4Range[];
  effectiveCidrs: string[];
  includedAddressCount: number;
  excludedAddressCount: number;
  removedAddressCount: number;
  effectiveAddressCount: number;
  outsideExclusionAddressCount: number;
};

export function formatIpv4(value: number): string {
  return [24, 16, 8, 0]
    .map((bits) => Math.floor(value / 2 ** bits) % 256)
    .join('.');
}

export function formatIpv4Range(range: Ipv4Range): string {
  return range.start === range.end
    ? formatIpv4(range.start)
    : `${formatIpv4(range.start)} — ${formatIpv4(range.end)}`;
}

export function parseIpv4Cidrs(text: string, required = false): CidrEntry[] {
  const entries: CidrEntry[] = [];
  for (const [index, raw] of text.split(/\r?\n/u).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const context = `第 ${index + 1} 行`;
    if (line.includes(':')) {
      throw new Error(
        `${context}为 IPv6；当前本地预览仅支持 IPv4，请勿混合计算。`,
      );
    }
    const parts = line.split('/');
    const octets = parts[0].split('.');
    if (
      parts.length !== 2 ||
      octets.length !== 4 ||
      octets.some(
        (part) => !/^(?:0|[1-9][0-9]{0,2})$/u.test(part) || Number(part) > 255,
      ) ||
      !/^(?:0|[1-9][0-9]?)$/u.test(parts[1]) ||
      Number(parts[1]) > 32
    ) {
      throw new Error(
        `${context}不是有效的 IPv4 CIDR，请使用四段十进制地址与 0–32 的前缀长度。`,
      );
    }
    const address = octets.reduce(
      (value, octet) => value * 256 + Number(octet),
      0,
    );
    const prefix = Number(parts[1]);
    const size = 2 ** (32 - prefix);
    const start = Math.floor(address / size) * size;
    if (address !== start) {
      throw new Error(
        `${context}包含主机位；请明确使用网络地址 ${formatIpv4(start)}/${prefix}。`,
      );
    }
    entries.push({
      start,
      end: start + size - 1,
      cidr: `${formatIpv4(start)}/${prefix}`,
    });
  }
  if (required && entries.length === 0) {
    throw new Error('至少填写一个包含网段，每行一个 IPv4 CIDR。');
  }
  return entries;
}

function mergeRanges(entries: Ipv4Range[]): Ipv4Range[] {
  const merged: Ipv4Range[] = [];
  const sorted = entries
    .map(({ start, end }) => ({ start, end }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  for (const entry of sorted) {
    const last = merged.at(-1);
    if (last && entry.start <= last.end + 1)
      last.end = Math.max(last.end, entry.end);
    else merged.push(entry);
  }
  return merged;
}

function subtractRanges(
  included: Ipv4Range[],
  excluded: Ipv4Range[],
): Ipv4Range[] {
  const result: Ipv4Range[] = [];
  let excludedIndex = 0;
  for (const range of included) {
    while (
      excludedIndex < excluded.length &&
      excluded[excludedIndex].end < range.start
    )
      excludedIndex++;
    let cursor = range.start;
    for (
      let index = excludedIndex;
      index < excluded.length && excluded[index].start <= range.end;
      index++
    ) {
      const exclusion = excluded[index];
      if (exclusion.start > cursor)
        result.push({
          start: cursor,
          end: Math.min(range.end, exclusion.start - 1),
        });
      cursor = Math.max(cursor, exclusion.end + 1);
      if (cursor > range.end) break;
    }
    if (cursor <= range.end) result.push({ start: cursor, end: range.end });
  }
  return result;
}

function countAddresses(ranges: Ipv4Range[]): number {
  return ranges.reduce(
    (count, range) => count + range.end - range.start + 1,
    0,
  );
}

export function rangesToCidrs(ranges: Ipv4Range[]): string[] {
  const result: string[] = [];
  for (const range of ranges) {
    let cursor = range.start;
    while (cursor <= range.end) {
      let alignedPower = 0;
      while (alignedPower < 32 && cursor % 2 ** (alignedPower + 1) === 0)
        alignedPower++;
      const power = Math.min(
        alignedPower,
        Math.floor(Math.log2(range.end - cursor + 1)),
      );
      result.push(`${formatIpv4(cursor)}/${32 - power}`);
      cursor += 2 ** power;
    }
  }
  return result;
}

export function previewZoneRanges(
  includedText: string,
  excludedText: string,
  routeExclusionsText = '',
): ZoneRangePreview {
  const includedEntries = parseIpv4Cidrs(includedText, true);
  const excludedEntries = parseIpv4Cidrs(excludedText);
  // Exact route prefixes are an independent inference setting. They are not
  // subtracted from the explicit binding's address set.
  const routeEntries = parseIpv4Cidrs(routeExclusionsText);
  const included = mergeRanges(includedEntries);
  const excluded = mergeRanges(excludedEntries);
  const ranges = subtractRanges(included, excluded);
  const includedAddressCount = countAddresses(included);
  const excludedAddressCount = countAddresses(excluded);
  const effectiveAddressCount = countAddresses(ranges);
  const removedAddressCount = includedAddressCount - effectiveAddressCount;
  return {
    includedCidrs: [...new Set(includedEntries.map((entry) => entry.cidr))],
    excludedCidrs: [...new Set(excludedEntries.map((entry) => entry.cidr))],
    routeExclusionCidrs: [...new Set(routeEntries.map((entry) => entry.cidr))],
    ranges,
    effectiveCidrs: rangesToCidrs(ranges),
    includedAddressCount,
    excludedAddressCount,
    removedAddressCount,
    effectiveAddressCount,
    outsideExclusionAddressCount: excludedAddressCount - removedAddressCount,
  };
}
