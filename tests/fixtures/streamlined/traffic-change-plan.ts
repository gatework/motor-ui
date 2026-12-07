/** Exact, deterministic command preview for the explicitly declared review fixture. */
import type { ChangePlan, ChangeSubmitInput } from './change-workflow';
import { validateTrafficDesignSelection } from './traffic-batch';
import { trafficServiceInput } from '../../../src/services/motor/firemon/traffic-batch-input';
import type {
  TrafficDesignSelection,
  TrafficDraftRow,
  TrafficProposal,
} from '../../../src/services/motor/firemon/traffic-batch-types';

export type TrafficOrderInput = {
  batchId: string;
  rowId: string;
  selection: TrafficDesignSelection;
};
export type TrafficOrderEvidence = {
  batchId: string;
  rowId: string;
  input: TrafficDraftRow;
  proposals: TrafficProposal[];
  evidenceSetId: 'traffic-config-v3.2';
  analysisFingerprint: string;
  configurationOnly: true;
};

export function buildTrafficChangePlan(
  input: ChangeSubmitInput,
  orderId: string,
): Omit<ChangePlan, 'digest'> {
  const traffic = input.traffic;
  if (!traffic || !/^[a-zA-Z0-9-]{8,80}$/u.test(traffic.batchId))
    throw new Error('批量设计标识无效。');
  validateTrafficDesignSelection(traffic.selection);
  const { selection, rowId, batchId } = traffic;
  if (
    input.instanceId !== selection.scope.instanceId ||
    input.snapshotId !== selection.scope.snapshotId
  )
    throw new Error('设计设备或快照已变化，请重新查询。');
  if (!selection.selectedRowIds.includes(rowId))
    throw new Error('该需求不在本次已选设计中。');
  const row = selection.sourceDraft.find((item) => item.id === rowId);
  const proposals = selection.selectedCandidates.filter(
    (item) => item.rowId === rowId,
  );
  if (!row || !proposals.length) throw new Error('该需求没有可提交的变更。');
  if (
    input.intent.source !== row.source ||
    input.intent.destination !== row.destination ||
    input.intent.service !== trafficServiceInput(row)
  )
    throw new Error('工单访问范围与已核对需求不一致。');
  const suffix = orderId
    .replace(/[^A-Za-z0-9]/gu, '')
    .slice(-24)
    .toUpperCase();
  if (!suffix) throw new Error('工单标识无效。');
  const commands: string[] = [];
  const addresses = new Map<string, string>();
  const services = new Map<string, string>();
  const ruleNames: string[] = [];
  const address = (value: string) => {
    const normalized = value.includes('/') ? value : `${value}/32`;
    const cached = addresses.get(normalized);
    if (cached) return cached;
    const name = `FM_A_${suffix}_${addresses.size + 1}`;
    addresses.set(normalized, name);
    commands.push(`set vsys vsys1 address ${name} ip-netmask ${normalized}`);
    return name;
  };
  const service = (value: string) => {
    const cached = services.get(value);
    if (cached) return cached;
    const match = /^(TCP|UDP)\/(\d+(?:-\d+)?)$/u.exec(value);
    if (!match) throw new Error('当前命令预览仅支持明确的 TCP/UDP 端口。');
    const name = `FM_S_${suffix}_${services.size + 1}`;
    services.set(value, name);
    commands.push(
      `set vsys vsys1 service ${name} protocol ${match[1].toLowerCase()} port ${match[2]}`,
    );
    return name;
  };
  for (const proposal of proposals) {
    if (
      proposal.conditions.evidenceSource !== 'traffic-config-v3.2' ||
      proposal.conditions.application !== 'any' ||
      proposal.conditions.nat !== 'no-translation-in-fixture'
    )
      throw new Error('设计条件不完整，不能生成命令。');
    if (proposal.kind === 'modify') {
      const change = proposal.diff.find((item) => item.field === 'service');
      if (
        !selection.acceptedModificationIds.includes(proposal.id) ||
        !change?.added.length ||
        change.removed.length ||
        proposal.diff.some(
          (item) =>
            item.field !== 'service' &&
            (item.added.length || item.removed.length),
        )
      )
        throw new Error('修改建议尚未明确接受，或包含超出服务扩展的变化。');
      if (!/^[A-Za-z0-9_-]+$/u.test(proposal.ruleName))
        throw new Error('原规则名称不适合生成当前命令预览。');
      const additions = change.added.map(service);
      commands.push(
        `set vsys vsys1 rulebase security rules ${proposal.ruleName} service [ ${additions.join(' ')} ]`,
      );
      ruleNames.push(proposal.ruleName);
      continue;
    }
    const before = proposal.insertBeforeRuleName;
    if (!before || !/^[A-Za-z0-9_-]+$/u.test(before))
      throw new Error('缺少明确的规则插入位置。');
    for (const slice of proposal.uncoveredCombinations) {
      const source = address(slice.source);
      const destination = address(slice.destination);
      const targetService = service(slice.service);
      const name = `FM_ALLOW_${suffix}_${ruleNames.length + 1}`;
      ruleNames.push(name);
      const prefix = `set vsys vsys1 rulebase security rules ${name}`;
      commands.push(
        `${prefix} from ${proposal.conditions.sourceZone}`,
        `${prefix} to ${proposal.conditions.destinationZone}`,
        `${prefix} source ${source}`,
        `${prefix} destination ${destination}`,
        `${prefix} application any`,
        `${prefix} service ${targetService}`,
        `${prefix} action allow`,
        `${prefix} log-end yes`,
        `move vsys vsys1 rulebase security rules ${name} before ${before}`,
      );
    }
  }
  if (!commands.length || commands.length > 8192)
    throw new Error('本条需求的变更规模过大，请拆成更小的需求后重新查询。');
  const zones = (field: 'sourceZone' | 'destinationZone') =>
    [...new Set(proposals.map((p) => p.conditions[field]))].join('、');
  const modified = proposals.filter((p) => p.kind === 'modify').length;
  const added = ruleNames.length - modified;
  return {
    instanceId: input.instanceId,
    snapshotId: input.snapshotId,
    deviceName: '北京 · 生产边界 HA',
    context: 'vsys1',
    member: 'BJ-EDGE-FW01',
    haPeer: 'BJ-EDGE-FW02',
    sourceZone: zones('sourceZone'),
    destinationZone: zones('destinationZone'),
    ruleName: ruleNames.join('、'),
    commands,
    summary: `新增 ${added} 条精确规则，修改 ${modified} 条既有规则；${addresses.size} 个地址对象、${services.size} 个服务对象。本条需求独立确认和执行。`,
    traffic: {
      batchId,
      rowId,
      input: structuredClone(row),
      proposals: structuredClone(proposals),
      evidenceSetId: 'traffic-config-v3.2',
      analysisFingerprint: selection.analysisFingerprint,
      configurationOnly: true,
    },
  };
}
