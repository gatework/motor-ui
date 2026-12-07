import { getToken } from '../http';
import type { CurrentUser } from '../session';
import {
  type ConfigParseReport,
  parseDeviceConfig,
  redactDeviceConfig,
} from './device-config-parser';
import { all, api } from './live/api';
import { devices, type LiveDevice, memberRows } from './live/catalogue';
import type { Batch, ImportJob, Snapshot, Target } from './live/wire';
import type { FirewallDevice } from './types';

export type DeviceConfigActor = Pick<
  CurrentUser,
  'id' | 'name' | 'permissions'
>;
export type ConfigSource = 'offline' | 'online';
export type ConfigMember = {
  id: string;
  name: string;
  declared: '主用' | '备用' | '单机';
  observed: 'active' | 'standby' | 'unknown' | '不适用';
};
export type ConfigMemberEvidence = ConfigMember & {
  status: 'collected' | 'failed';
  observedAt?: string;
  report?: ConfigParseReport;
  error?: string;
};
export type DeviceConfigRevision = {
  id: string;
  number: number;
  instanceId: number;
  context: string;
  source: ConfigSource;
  sourceMemberId: string;
  sourceMember: string;
  createdAt: string;
  observedAt?: string;
  filename?: string;
  parserVersion: string;
  report: ConfigParseReport;
  members: ConfigMemberEvidence[];
  consistency: '一致' | '有差异' | '未知' | '不适用';
  /** Only an explicit association to the persisted object snapshot permits navigation. */
  verifiedCatalogScope?: {
    instanceId: number;
    snapshotId: number;
    context: string;
  };
};
export type CollectionStatus =
  | 'queued'
  | 'collecting'
  | 'parsing'
  | 'succeeded'
  | 'partial'
  | 'failed';
export type CollectionMemberResult = ConfigMember & {
  status: 'queued' | 'collecting' | 'collected' | 'parsed' | 'failed';
  observedAt?: string;
  report?: ConfigParseReport;
  error?: string;
};
export type DeviceCollectionTask = {
  id: string;
  batchId: string;
  instanceId: number;
  deviceName: string;
  status: CollectionStatus;
  attempt: number;
  previousTaskId?: string;
  requesterId: number;
  requesterName: string;
  createdAt: string;
  finishedAt?: string;
  baselineRevisionId?: string;
  revisionId?: string;
  error?: string;
  members: CollectionMemberResult[];
};
export type DeviceCollectionSchedule = {
  version: number;
  enabled: boolean;
  frequency: 'daily' | 'hourly';
  time: string;
  intervalHours: number;
  timezone: 'Asia/Shanghai';
  nextRunAt?: string;
  lastRunAt?: string;
};
export type DeviceConfigWorkspace = {
  device: FirewallDevice;
  members: ConfigMember[];
  currentRevisionId?: string;
  revisions: DeviceConfigRevision[];
};
export type DeviceConfigListRow = FirewallDevice & {
  currentRevision?: Omit<DeviceConfigRevision, 'report' | 'members'> & {
    parseStatus: ConfigParseReport['status'];
    entityCount: number;
  };
  revisionCount: number;
  activeTask?: DeviceCollectionTask;
  latestTask?: DeviceCollectionTask;
  schedule: DeviceCollectionSchedule;
};
export type ConfigImportPreview = {
  token: string;
  text: string;
  actorId: number;
  session: string | undefined;
  complete: boolean;
  targetId: number;
  instanceId: number;
  memberId: string;
  filename: string;
  report: ConfigParseReport;
  baselineRevisionId?: string;
  expiresAt: string;
};
export type CollectionBatchResult = {
  batchId: string;
  items: {
    instanceId: number;
    deviceName: string;
    taskId?: string;
    error?: string;
  }[];
};

export const configSourceLabels: Record<ConfigSource, string> = {
  offline: '离线导入',
  online: '在线采集',
};
export const collectionStatusLabels: Record<CollectionStatus, string> = {
  queued: '排队中',
  collecting: '采集中',
  parsing: '解析中',
  succeeded: '采集完成',
  partial: '部分完成',
  failed: '失败',
};
export const collectionStatusColors: Record<CollectionStatus, string> = {
  queued: 'default',
  collecting: 'processing',
  parsing: 'processing',
  succeeded: 'success',
  partial: 'warning',
  failed: 'error',
};

export function nextDeviceCollectionRun(
  input: Pick<DeviceCollectionSchedule, 'frequency' | 'time' | 'intervalHours'>,
  now = new Date(),
) {
  if (!Number.isFinite(now.getTime())) throw new Error('当前时间无效');
  if (input.frequency === 'hourly') {
    if (
      !Number.isInteger(input.intervalHours) ||
      input.intervalHours < 1 ||
      input.intervalHours > 24
    )
      throw new Error('采集间隔应为 1 至 24 小时');
    return new Date(
      now.getTime() + input.intervalHours * 3600_000,
    ).toISOString();
  }
  if (
    input.frequency !== 'daily' ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(input.time)
  )
    throw new Error('每日时间应为 HH:mm');
  const [hour, minute] = input.time.split(':').map(Number);
  const local = new Date(now.getTime() + 8 * 3600_000);
  let next = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate(),
    hour - 8,
    minute,
  );
  if (next <= now.getTime()) next += 24 * 3600_000;
  return new Date(next).toISOString();
}

type ScheduleRow = DeviceCollectionSchedule & { instanceId: number };
type Overview = {
  instanceId: number;
  revisionCount: number;
  snapshot: Snapshot | null;
};
type Capture = Batch & {
  batchKey?: string;
  retryOf?: number;
  attempt: number;
  targets: Target[];
};
type PreviewWire = {
  instanceId: number;
  complete: boolean;
  diagnosticCount: number;
  diagnostics: { line?: number; message: string }[];
  counts: Record<string, number>;
  baseSnapshotId: number;
};
type Source = { instanceId: number; snapshotId: number; text: string };

const scheduleDefaults: DeviceCollectionSchedule = {
  enabled: false,
  version: 0,
  frequency: 'daily',
  time: '02:00',
  intervalHours: 6,
  timezone: 'Asia/Shanghai',
};
function deviceById(id: number) {
  const row = devices.find((d) => d.instanceId === id);
  if (!row) throw new Error('设备实例不存在或当前账号无权读取');
  return row;
}
function sameDevice(a: LiveDevice, b: LiveDevice) {
  return (
    a.instanceId === b.instanceId ||
    Boolean(
      a.instance.clusterId &&
        a.instance.clusterId === b.instance.clusterId &&
        a.instance.policyContextId &&
        a.instance.policyContextId === b.instance.policyContextId,
    )
  );
}
function membersOf(d: LiveDevice) {
  return devices
    .filter((x) => sameDevice(d, x))
    .sort((a, b) => a.instanceId - b.instanceId);
}
export function logicalDevices() {
  return devices.filter((d) => membersOf(d)[0]?.instanceId === d.instanceId);
}
function representative(d: LiveDevice) {
  return membersOf(d)[0] ?? d;
}
function localMember(d: LiveDevice): ConfigMember {
  const found =
    memberRows(d).find((m) => m.source) ??
    memberRows(d).find((m) => m.name === d.member);
  return {
    id: found?.id ?? String(d.instanceId),
    name: found?.name ?? d.member,
    declared: (found?.declared ?? '单机') as ConfigMember['declared'],
    observed: (found?.observed ?? 'unknown') as ConfigMember['observed'],
  };
}
export function getDeviceConfigMembers(device: FirewallDevice): ConfigMember[] {
  const d = deviceById(device.instanceId);
  return memberRows(d).map((m) => ({
    id: m.id,
    name: m.name,
    declared: m.declared as ConfigMember['declared'],
    observed: m.observed as ConfigMember['observed'],
  }));
}
function statusOf(value: string): CollectionStatus {
  switch (value) {
    case 'queued':
      return 'queued';
    case 'running':
      return 'collecting';
    case 'partially_failed':
      return 'partial';
    case 'succeeded':
      return 'succeeded';
    default:
      return 'failed';
  }
}
function groupedTargets(row: Capture) {
  const groups = new Map<number, Target[]>();
  for (const target of row.targets) {
    const device = devices.find((d) => d.instanceId === target.instanceId);
    if (!device) continue;
    const id = representative(device).instanceId;
    const group = groups.get(id) ?? [];
    group.push(target);
    groups.set(id, group);
  }
  return groups;
}
function asTasks(records: Capture[], actor: DeviceConfigActor) {
  return records.flatMap((row) => {
    return [...groupedTargets(row)].map(
      ([instanceId, targets]): DeviceCollectionTask => {
        const device = deviceById(instanceId);
        const failed = targets.filter(
          (t) => t.status === 'failed' || t.status === 'cancelled',
        );
        const running = targets.some(
          (t) => t.status === 'pending' || t.status === 'running',
        );
        const final =
          failed.length === targets.length
            ? 'failed'
            : failed.length
              ? 'partial'
              : 'succeeded';
        return {
          id: String(row.id),
          batchId: row.batchKey ?? String(row.id),
          instanceId,
          deviceName: device.name,
          status: running ? statusOf(row.status) : final,
          attempt: row.attempt || 1,
          previousTaskId: row.retryOf ? String(row.retryOf) : undefined,
          requesterId: row.createdBy,
          requesterName:
            row.createdBy === actor.id ? actor.name : `用户 #${row.createdBy}`,
          createdAt: row.createdAt,
          finishedAt: row.finishedAt ?? undefined,
          revisionId: targets.find((t) => t.snapshotId)?.snapshotId?.toString(),
          error: failed
            .map((t) => t.errorCode)
            .filter(Boolean)
            .join('、'),
          members: targets.map((t) => ({
            ...localMember(deviceById(t.instanceId)),
            status:
              t.status === 'succeeded'
                ? 'parsed'
                : t.status === 'pending'
                  ? 'queued'
                  : t.status === 'running'
                    ? 'collecting'
                    : 'failed',
            error: t.errorCode || undefined,
            observedAt: t.finishedAt ?? undefined,
          })),
        };
      },
    );
  });
}
export async function listDeviceCollectionTasks(actor: DeviceConfigActor) {
  return asTasks(await all<Capture>('/collection-records'), actor);
}
type SnapshotEvidence = Pick<
  Snapshot,
  'instanceId' | 'origin' | 'complete' | 'sourceDigest'
>;
export function captureConsistency(
  memberIds: number[],
  declaredMembers: number,
  evidence: SnapshotEvidence[],
): DeviceConfigRevision['consistency'] {
  const digests = new Map(
    evidence
      .filter((s) => s.complete && s.origin === 'capture' && s.sourceDigest)
      .map((s) => [s.instanceId, s.sourceDigest]),
  );
  if (
    declaredMembers < 2 ||
    memberIds.length !== declaredMembers ||
    memberIds.some((id) => !digests.has(id))
  )
    return '未知';
  return new Set(memberIds.map((id) => digests.get(id))).size === 1
    ? '一致'
    : '有差异';
}
function consistencyBySnapshot(snapshots: Snapshot[], captures: Capture[]) {
  const byId = new Map(snapshots.map((s) => [s.id, s]));
  const result = new Map<number, DeviceConfigRevision['consistency']>();
  for (const capture of captures) {
    if (!capture.targets.some((t) => t.snapshotId && byId.has(t.snapshotId)))
      continue;
    for (const [id, targets] of groupedTargets(capture)) {
      const d = deviceById(id);
      if (d.mode !== '主备') continue;
      const evidence = targets.flatMap((t) => {
        const s = t.snapshotId && byId.get(t.snapshotId);
        return t.status === 'succeeded' && s && s.instanceId === t.instanceId
          ? [s]
          : [];
      });
      const consistency = captureConsistency(
        membersOf(d).map((m) => m.instanceId),
        d.memberCount,
        evidence,
      );
      for (const snap of evidence) result.set(snap.id, consistency);
    }
  }
  return result;
}
function reportFor(
  text: string,
  context: string,
  complete: boolean,
  parserVersion: string,
  errors: string[] = [],
  objectCounts?: Record<string, number>,
): ConfigParseReport {
  const local = parseDeviceConfig(text, context);
  return {
    ...local,
    serverObjectCount: objectCounts
      ? Object.values(objectCounts).reduce((sum, n) => sum + n, 0)
      : undefined,
    parserVersion,
    status: complete ? 'ready' : 'partial',
    errors,
  };
}
function metadata(
  d: LiveDevice,
  snap: Snapshot,
  consistency: Map<number, DeviceConfigRevision['consistency']>,
): DeviceConfigRevision {
  const member = localMember(d),
    scope = {
      instanceId: d.instanceId,
      snapshotId: snap.id,
      context: d.context,
    };
  return {
    id: String(snap.id),
    number: snap.id,
    instanceId: d.instanceId,
    context: d.context,
    source: snap.origin === 'capture' ? 'online' : 'offline',
    sourceMemberId: member.id,
    sourceMember: member.name,
    createdAt: snap.createdAt,
    observedAt: snap.capturedAt ?? undefined,
    parserVersion: snap.parserVersion,
    report: reportFor(
      '',
      d.context,
      snap.complete,
      snap.parserVersion,
      [],
      snap.objectCounts,
    ),
    members: [
      {
        ...member,
        status: 'collected',
        observedAt: snap.capturedAt ?? undefined,
      },
    ],
    consistency:
      d.mode === '主备' ? (consistency.get(snap.id) ?? '未知') : '不适用',
    verifiedCatalogScope: scope,
  };
}
export async function getRevisionReport(
  revision: DeviceConfigRevision,
  signal?: AbortSignal,
) {
  const [source, snap] = await Promise.all([
    api<Source>(`/snapshots/${revision.id}/source`, { signal }),
    api<Snapshot>(`/snapshots/${revision.id}`, { signal }),
  ]);
  if (
    source.instanceId !== revision.instanceId ||
    source.snapshotId !== Number(revision.id) ||
    snap.instanceId !== revision.instanceId
  )
    throw new Error('配置版本与成员实例不一致');
  return reportFor(
    source.text,
    revision.context,
    snap.complete,
    snap.parserVersion,
    (snap.diagnostics ?? []).map((d) => d.message ?? d.code ?? ''),
    snap.objectCounts,
  );
}
export async function listDeviceConfigRows(
  actor: DeviceConfigActor,
  canQuery: boolean,
) {
  const [overview, schedules, captures] = await Promise.all([
    api<Overview[]>('/configuration-overview'),
    api<ScheduleRow[]>('/collection-schedules'),
    canQuery ? all<Capture>('/collection-records') : Promise.resolve([]),
  ]);
  const snapshots = overview.flatMap((row) =>
    row.snapshot ? [row.snapshot] : [],
  );
  const tasks = asTasks(captures, actor);
  const consistency = consistencyBySnapshot(snapshots, captures);
  return logicalDevices().map((d): DeviceConfigListRow => {
    const members = membersOf(d),
      ids = new Set(members.map((m) => m.instanceId));
    const current = snapshots
      .filter((s) => ids.has(s.instanceId))
      .sort((a, b) => b.id - a.id)[0];
    const revision = current
      ? metadata(deviceById(current.instanceId), current, consistency)
      : undefined;
    const ownTasks = tasks.filter((t) => t.instanceId === d.instanceId);
    return {
      ...d,
      currentRevision:
        revision && current
          ? {
              ...revision,
              parseStatus: revision.report.status,
              entityCount: Object.values(current.objectCounts ?? {}).reduce(
                (sum, n) => sum + n,
                0,
              ),
            }
          : undefined,
      revisionCount: overview
        .filter((x) => ids.has(x.instanceId))
        .reduce((sum, x) => sum + x.revisionCount, 0),
      activeTask: ownTasks.find((t) =>
        ['queued', 'collecting', 'parsing'].includes(t.status),
      ),
      latestTask: ownTasks[0],
      schedule: {
        ...scheduleDefaults,
        ...schedules.find((s) => s.instanceId === d.instanceId),
      },
    };
  });
}
export function getDeviceConfigSummary(rows: DeviceConfigListRow[]) {
  return {
    devices: rows.length,
    members: rows.reduce((sum, r) => sum + r.memberCount, 0),
    configured: rows.filter((r) => r.currentRevision).length,
    attention: rows.filter(
      (r) =>
        r.currentRevision?.parseStatus !== 'ready' ||
        (r.mode === '主备' && r.currentRevision?.consistency === '未知') ||
        ['failed', 'partial'].includes(r.latestTask?.status ?? ''),
    ).length,
    running: rows.filter((r) => r.activeTask).length,
  };
}
export async function getDeviceConfigWorkspace(
  _actor: DeviceConfigActor,
  id: number,
): Promise<DeviceConfigWorkspace> {
  const d = deviceById(id),
    members = membersOf(d);
  const [pages, captures] = await Promise.all([
    Promise.all(
      members.map((m) => all<Snapshot>(`/instances/${m.instanceId}/snapshots`)),
    ),
    d.mode === '主备'
      ? all<Capture>('/collection-records', { query: { instanceId: id } })
      : Promise.resolve([]),
  ]);
  const snapshots = pages.flat();
  const consistency = consistencyBySnapshot(snapshots, captures);
  const revisions = snapshots
    .map((s) => metadata(deviceById(s.instanceId), s, consistency))
    .sort((a, b) => b.number - a.number);
  const current =
    revisions.find((r) =>
      members.some((m) => m.instance.currentSnapshotId === r.number),
    ) ?? revisions[0];
  return {
    device: d,
    members: getDeviceConfigMembers(d),
    currentRevisionId: current?.id,
    revisions,
  };
}

export async function previewDeviceConfigImport(
  actor: DeviceConfigActor,
  input: {
    instanceId: number;
    memberId: string;
    filename: string;
    text: string;
  },
): Promise<ConfigImportPreview> {
  const d = deviceById(input.instanceId),
    target = membersOf(d).find((m) => localMember(m).id === input.memberId);
  if (!target)
    throw new Error('该成员没有此策略上下文的实例，请选择已纳管成员');
  const token = crypto.randomUUID(),
    session = getToken();
  const server = await api<PreviewWire>(
    `/instances/${target.instanceId}/import-preview`,
    { method: 'POST', body: { text: input.text } },
  );
  if (server.instanceId !== target.instanceId)
    throw new Error('导入预览属于其他实例');
  const report = reportFor(
    input.text,
    target.context,
    server.complete,
    'Motor',
    server.diagnostics.map((d) => d.message),
    server.counts,
  );
  if (!Object.values(server.counts ?? {}).some((n) => n > 0))
    report.status = 'failed';
  return {
    ...input,
    token,
    actorId: actor.id,
    session,
    complete: server.complete,
    targetId: target.instanceId,
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    baselineRevisionId: String(server.baseSnapshotId),
    report,
  };
}
export async function commitDeviceConfigImport(
  actor: DeviceConfigActor,
  preview: ConfigImportPreview,
  acceptPartial: boolean,
) {
  if (
    preview.actorId !== actor.id ||
    preview.session !== getToken() ||
    Date.now() >= Date.parse(preview.expiresAt)
  )
    throw new Error('导入预览已过期，请重新预览');
  if (
    preview.report.status === 'failed' ||
    (!acceptPartial && preview.report.status === 'partial')
  )
    throw new Error('请先确认解析预览');
  return api<ImportJob>(`/instances/${preview.targetId}/imports`, {
    method: 'POST',
    body: {
      requestKey: preview.token,
      text: preview.text,
      filename: preview.filename,
      complete: preview.complete,
      expectedSnapshotId: Number(preview.baselineRevisionId),
    },
  });
}
export async function getImportJob(id: number) {
  return api<ImportJob>(`/imports/${id}`);
}
export async function startDeviceCollections(
  _actor: DeviceConfigActor,
  ids: number[],
  batchId = crypto.randomUUID(),
): Promise<CollectionBatchResult> {
  if (!ids.length) throw new Error('请选择需要采集的设备');
  const items = await Promise.all(
    [...new Set(ids)].map(async (instanceId) => {
      const d = deviceById(instanceId);
      try {
        const targets = membersOf(d).map((m) => m.instanceId);
        const job = await api<Capture>('/collections', {
          method: 'POST',
          body: {
            requestKey: crypto.randomUUID(),
            batchKey: batchId,
            kind: 'capture',
            instanceIds: targets,
          },
        });
        return { instanceId, deviceName: d.name, taskId: String(job.id) };
      } catch (error) {
        return {
          instanceId,
          deviceName: d.name,
          error: error instanceof Error ? error.message : '采集任务未创建',
        };
      }
    }),
  );
  return { batchId, items };
}
export function retryDeviceCollection(
  _actor: DeviceConfigActor,
  id: string,
  instanceId: number,
) {
  return api<Capture>(`/collections/${id}/retry`, {
    method: 'POST',
    body: { requestKey: crypto.randomUUID(), instanceId },
  });
}
export function saveDeviceCollectionSchedule(
  _actor: DeviceConfigActor,
  id: number,
  input: Pick<
    DeviceCollectionSchedule,
    'enabled' | 'frequency' | 'time' | 'intervalHours'
  >,
  version: number,
) {
  return api<ScheduleRow>(`/instances/${id}/collection-schedule`, {
    method: 'PUT',
    body: { ...input, version },
  });
}
export function getDeviceConfigDownload(
  revision: DeviceConfigRevision,
  report: ConfigParseReport,
) {
  return {
    text: redactDeviceConfig(report.displayText),
    filename: `Motor_I${revision.instanceId}_R${revision.number}_${revision.source}_redacted.txt`,
  };
}
