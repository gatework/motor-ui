import type { TrafficDraftRow, TrafficProtocol } from './traffic-batch-types';

export type TrafficServiceValue = Pick<TrafficDraftRow, 'protocol' | 'ports'>;
export type TrafficServiceGroup = { protocol: TrafficProtocol; ports: string };

const split = (text: string) => text.split(/[\s,，;；]+/u).filter(Boolean);

/** View adapter only: do not write decoded values back on mount or normalize ranges. */
export function decodeServiceGroups(
  value: TrafficServiceValue,
): TrafficServiceGroup[] {
  if (value.protocol === 'ip') return [{ protocol: 'ip', ports: value.ports }];
  const parts = split(value.ports);
  if (!parts.length) return [{ protocol: value.protocol, ports: value.ports }];
  const groups: TrafficServiceGroup[] = [];
  for (const token of parts) {
    const match = /^(TCP|UDP|IP)\/(.*)$/iu.exec(token);
    const protocol =
      token.toUpperCase() === 'IP'
        ? 'ip'
        : ((match?.[1].toLowerCase() as TrafficProtocol | undefined) ??
          value.protocol);
    const ports =
      token.toUpperCase() === 'IP' ? '' : match ? match[2] || token : token;
    const existing = groups.find((group) => group.protocol === protocol);
    if (existing) existing.ports = `${existing.ports}, ${ports}`;
    else groups.push({ protocol, ports });
  }
  return groups;
}

/** Every unqualified token receives its own protocol; unfinished groups stay invalid. */
export function encodeServiceGroups(
  groups: readonly TrafficServiceGroup[],
): TrafficServiceValue {
  if (!groups.length) return { protocol: 'tcp', ports: '' };
  if (groups.length === 1) return { ...groups[0] };
  return {
    protocol:
      groups.find((group) => group.protocol !== 'ip')?.protocol ?? 'tcp',
    ports: groups
      .flatMap((group) => {
        if (group.protocol === 'ip')
          return [group.ports.trim() ? `IP/${group.ports}` : 'IP'];
        const parts = split(group.ports);
        if (!parts.length) return [`${group.protocol.toUpperCase()}/`];
        return parts.map((token) =>
          /^(TCP|UDP|IP)\//iu.test(token) || token.toUpperCase() === 'IP'
            ? token
            : `${group.protocol.toUpperCase()}/${token}`,
        );
      })
      .join('\n'),
  };
}
