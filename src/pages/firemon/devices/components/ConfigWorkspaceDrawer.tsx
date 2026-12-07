import {
  ArrowRightOutlined,
  HistoryOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Collapse,
  Descriptions,
  Drawer,
  Empty,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useMemo, useState } from 'react';
import {
  configSourceLabels,
  type DeviceConfigActor,
  type DeviceConfigRevision,
  getDeviceConfigDownload,
  getDeviceConfigWorkspace,
  getRevisionReport,
} from '@/services/motor/firemon/device-config';
import {
  type ConfigDiffRow,
  compareDeviceConfigs,
} from '@/services/motor/firemon/device-config-parser';
import { useFiremonVariables } from '../../components/FiremonPage';
import {
  ConfigTextActions,
  ConfigTextView,
  configTime,
  entityLabels,
  ParseIssues,
  ParseReportSummary,
  parserLabels,
  revisionLabel,
} from './config-ui';

export type ConfigWorkspaceTab = 'current' | 'history' | 'diff' | 'members';
export default function ConfigWorkspaceDrawer({
  actor,
  instanceId,
  revisionId,
  activeTab,
  onClose,
  onChange,
  onOpenObjects,
}: {
  actor: DeviceConfigActor;
  instanceId?: number;
  revisionId?: string;
  activeTab: ConfigWorkspaceTab;
  onClose: () => void;
  onChange: (tab: ConfigWorkspaceTab, revisionId?: string) => void;
  onOpenObjects: (revision: DeviceConfigRevision) => void;
}) {
  const variables = useFiremonVariables();
  const { data, isLoading, error } = useQuery({
    queryKey: ['device-config', 'workspace', actor.id, instanceId],
    queryFn: async () => getDeviceConfigWorkspace(actor, instanceId ?? 0),
    enabled: instanceId !== undefined,
  });
  const selectedMeta = data?.revisions.find(
    (revision) => revision.id === (revisionId ?? data.currentRevisionId),
  );
  const [leftId, setLeftId] = useState<string>();
  const [rightId, setRightId] = useState<string>();
  const leftMeta =
    data?.revisions.find((revision) => revision.id === leftId) ??
    data?.revisions[1];
  const rightMeta =
    data?.revisions.find((revision) => revision.id === rightId) ??
    selectedMeta ??
    data?.revisions[0];
  const loadReport = (
    revision: DeviceConfigRevision | undefined,
    enabled: boolean,
  ) => ({
    queryKey: ['device-config', 'source', actor.id, revision?.id],
    queryFn: ({ signal }: { signal: AbortSignal }) => {
      if (!revision) throw new Error('请先选择配置版本');
      return getRevisionReport(revision, signal);
    },
    enabled: !!revision && enabled,
    staleTime: Infinity,
  });
  const source = useQuery(loadReport(selectedMeta, activeTab === 'current'));
  const leftSource = useQuery(loadReport(leftMeta, activeTab === 'diff'));
  const rightSource = useQuery(loadReport(rightMeta, activeTab === 'diff'));
  const selected = selectedMeta && {
    ...selectedMeta,
    report: source.data ?? selectedMeta.report,
  };
  const left =
    leftMeta && leftSource.data
      ? { ...leftMeta, report: leftSource.data }
      : undefined;
  const right =
    rightMeta && rightSource.data
      ? { ...rightMeta, report: rightSource.data }
      : undefined;
  const sourceError =
    activeTab === 'current'
      ? source.error
      : activeTab === 'diff'
        ? (leftSource.error ?? rightSource.error)
        : undefined;
  const diff = useMemo(
    () =>
      left && right
        ? compareDeviceConfigs(left.report, right.report)
        : undefined,
    [left, right],
  );
  const options =
    data?.revisions.map((revision) => ({
      value: revision.id,
      label: `${revisionLabel(revision.number)} · ${revision.sourceMember} · ${configSourceLabels[revision.source]}`,
    })) ?? [];
  const download =
    selected && source.data
      ? getDeviceConfigDownload(selected, source.data)
      : undefined;
  const history = (
    <Table<DeviceConfigRevision>
      rowKey="id"
      size="middle"
      dataSource={data?.revisions}
      pagination={{ pageSize: 8, hideOnSinglePage: true }}
      scroll={{ x: 800 }}
      columns={[
        {
          title: '版本 / 来源',
          width: 186,
          render: (_, revision) => (
            <Space orientation="vertical" size={3}>
              <Space>
                <strong>{revisionLabel(revision.number)}</strong>
                {revision.id === data?.currentRevisionId && (
                  <Tag color="blue">当前</Tag>
                )}
              </Space>
              <span className="dc-secondary">
                {configSourceLabels[revision.source]}
              </span>
            </Space>
          ),
        },
        { title: '来源成员', dataIndex: 'sourceMember', width: 180 },
        {
          title: '保存 / 采集时间',
          width: 180,
          render: (_, revision) => (
            <>
              <div>{configTime(revision.createdAt)}</div>
              <span className="dc-secondary">
                {revision.observedAt
                  ? `采集 ${configTime(revision.observedAt)}`
                  : '离线文件 · 无实际采集时间'}
              </span>
            </>
          ),
        },
        {
          title: '解析',
          width: 130,
          render: (_, revision) => (
            <Tag
              color={revision.report.status === 'ready' ? 'success' : 'warning'}
            >
              {parserLabels[revision.report.status]}
            </Tag>
          ),
        },
        {
          title: '操作',
          width: 148,
          render: (_, revision) => (
            <Space size={0}>
              <Button
                type="link"
                aria-label={`查看 ${revisionLabel(revision.number)} 配置`}
                onClick={() => onChange('current', revision.id)}
              >
                查看
              </Button>
              <Button
                type="link"
                aria-label={`比较 ${revisionLabel(revision.number)} 与当前配置`}
                disabled={revision.id === data?.currentRevisionId}
                onClick={() => {
                  setLeftId(revision.id);
                  setRightId(data?.currentRevisionId);
                  onChange('diff');
                }}
              >
                比较
              </Button>
            </Space>
          ),
        },
      ]}
    />
  );
  const current = selected ? (
    <>
      <div className="dc-revision-heading">
        <Space wrap>
          <Tag color="blue">{revisionLabel(selected.number)}</Tag>
          <Tag>{configSourceLabels[selected.source]}</Tag>
          <Tag
            color={selected.report.status === 'ready' ? 'success' : 'warning'}
          >
            {parserLabels[selected.report.status]}
          </Tag>
          <Typography.Text type="secondary">
            {selected.parserVersion}
          </Typography.Text>
        </Space>
        {download && (
          <ConfigTextActions
            text={download.text}
            filename={download.filename}
          />
        )}
      </div>
      <Descriptions
        size="small"
        column={{ xs: 1, sm: 2 }}
        items={[
          {
            key: 'member',
            label: '配置来源',
            children: <span className="fw-code">{selected.sourceMember}</span>,
          },
          { key: 'context', label: '策略上下文', children: selected.context },
          {
            key: 'time',
            label: selected.source === 'offline' ? '导入时间' : '保存时间',
            children: configTime(selected.createdAt),
          },
          {
            key: 'observed',
            label: '实际采集时间',
            children: selected.observedAt
              ? configTime(selected.observedAt)
              : '离线文件 · 无采集观测',
          },
        ]}
      />
      {!selected.verifiedCatalogScope && (
        <Alert
          className="dc-block-gap"
          type="info"
          showIcon
          title={
            selected.source === 'offline' && data?.device.mode === '主备'
              ? '单成员离线配置 · HA 一致性未知 · 对象台账尚未重建'
              : '配置工作区版本 · 对象台账尚未重建'
          }
        />
      )}
      {source.isFetching && (
        <Typography.Text type="secondary">正在读取配置原文…</Typography.Text>
      )}
      <ParseReportSummary report={selected.report} />
      <ConfigTextView key={selected.id} text={selected.report.displayText} />
      <Collapse
        className="dc-block-gap"
        items={[
          {
            key: 'issues',
            label: `解析明细与待处理行（${selected.report.unsupported + selected.report.invalid + selected.report.redacted}）`,
            children: <ParseIssues report={selected.report} />,
          },
        ]}
      />
    </>
  ) : (
    <Empty
      description={
        revisionId
          ? '请求的配置版本不属于当前设备'
          : '还没有配置版本，可导入文件或发起采集'
      }
    />
  );
  const comparison = (
    <>
      <div className="dc-diff-selectors">
        <label htmlFor="device-config-diff-baseline">
          基线版本
          <Select
            id="device-config-diff-baseline"
            aria-label="基线配置版本"
            value={left?.id}
            options={options}
            onChange={setLeftId}
          />
        </label>
        <Tooltip title="交换对比版本">
          <Button
            type="text"
            size="small"
            icon={<SwapOutlined aria-hidden />}
            aria-label="交换对比版本"
            disabled={!left || !right}
            onClick={() => {
              setLeftId(right?.id);
              setRightId(left?.id);
            }}
          />
        </Tooltip>
        <label htmlFor="device-config-diff-target">
          对比版本
          <Select
            id="device-config-diff-target"
            aria-label="对比配置版本"
            value={right?.id}
            options={options}
            onChange={setRightId}
          />
        </label>
      </div>
      {diff && left && right ? (
        <>
          <section className="dc-diff-summary" aria-label="配置差异摘要">
            <span>已识别对象</span>
            <Tag color="success">新增 {diff.added}</Tag>
            <Tag color="processing">修改 {diff.changed}</Tag>
            <Tag color="error">删除 {diff.removed}</Tag>
            <span className="dc-secondary">原文变化 {diff.lineChanges} 行</span>
          </section>
          {left.sourceMemberId !== right.sourceMemberId && (
            <Alert
              type="info"
              showIcon
              title="正在比较不同 HA 成员的历史配置，不代表当前主备同步状态"
              className="dc-block-gap"
            />
          )}
          {(left.report.unsupported ||
            right.report.unsupported ||
            left.report.redacted ||
            right.report.redacted) > 0 && (
            <Alert
              type="info"
              showIcon
              title="对象摘要只覆盖已识别语法；未支持行见原文，敏感内容不参与明文差异"
              className="dc-block-gap"
            />
          )}
          {diff.entities.length > 0 && (
            <Collapse
              className="dc-block-gap"
              items={[
                {
                  key: 'entities',
                  label: `对象变化（${diff.entities.length}）`,
                  children: (
                    <Table
                      rowKey="key"
                      size="small"
                      pagination={{ pageSize: 5, hideOnSinglePage: true }}
                      dataSource={diff.entities}
                      columns={[
                        {
                          title: '变化',
                          dataIndex: 'change',
                          render: (change) => (
                            <Tag
                              color={
                                change === 'added'
                                  ? 'success'
                                  : change === 'removed'
                                    ? 'error'
                                    : 'blue'
                              }
                            >
                              {change === 'added'
                                ? '新增'
                                : change === 'removed'
                                  ? '删除'
                                  : '修改'}
                            </Tag>
                          ),
                        },
                        {
                          title: '对象',
                          render: (_, row) => (
                            <>
                              <strong>{row.name}</strong>
                              <span className="dc-secondary">
                                {' '}
                                · {entityLabels[row.kind]}
                              </span>
                            </>
                          ),
                        },
                        {
                          title: '字段',
                          dataIndex: 'fields',
                          render: (fields: string[]) => fields.join(' · '),
                        },
                      ]}
                    />
                  ),
                },
              ]}
            />
          )}
          <Table<ConfigDiffRow>
            className="dc-diff-table"
            aria-label="配置原文行级差异"
            rowKey="id"
            size="small"
            dataSource={diff.rows}
            pagination={{
              pageSize: 50,
              showSizeChanger: false,
              hideOnSinglePage: true,
            }}
            scroll={{ x: 1000 }}
            columns={[
              {
                title: `${revisionLabel(left.number)} · ${left.sourceMember}`,
                width: '50%',
                render: (_, row) => (
                  <div
                    className={`dc-diff-cell ${row.kind === 'removed' || row.kind === 'changed' ? 'dc-diff-cell-old' : ''}`}
                  >
                    <span className="dc-line-number">{row.leftLine ?? ''}</span>
                    <code>{row.left || ' '}</code>
                  </div>
                ),
              },
              {
                title: `${revisionLabel(right.number)} · ${right.sourceMember}`,
                width: '50%',
                render: (_, row) => (
                  <div
                    className={`dc-diff-cell ${row.kind === 'added' || row.kind === 'changed' ? 'dc-diff-cell-new' : ''}`}
                  >
                    <span className="dc-line-number">
                      {row.rightLine ?? ''}
                    </span>
                    <code>{row.right || ' '}</code>
                  </div>
                ),
              },
            ]}
          />
        </>
      ) : (
        <Empty description="至少需要两个配置版本进行比较" />
      )}
    </>
  );
  const members = data ? (
    <>
      <Alert
        type={selected?.consistency === '一致' ? 'success' : 'info'}
        showIcon
        title={`当前版本成员配置一致性：${selected?.consistency ?? '未知'}`}
        description={
          selected?.source === 'offline'
            ? '离线导入仅更新所选成员的配置证据；其他成员保留各自最近证据，不推断整组同步。'
            : '下方保留每个成员最近一次证据，运行观察与配置保存时间独立呈现。'
        }
      />
      <Table
        className="dc-block-gap"
        rowKey="id"
        size="middle"
        pagination={false}
        scroll={{ x: 760 }}
        dataSource={data.members.map((member) => {
          const version = data.revisions.find((revision) =>
            revision.members.some((evidence) => evidence.id === member.id),
          );
          const evidence = version?.members.find(
            (entry) => entry.id === member.id,
          );
          return { ...member, evidence, version };
        })}
        columns={[
          {
            title: '成员',
            render: (_, row) => (
              <>
                <strong>{row.name}</strong>
                <div className="dc-secondary">声明：{row.declared}</div>
              </>
            ),
          },
          {
            title: '运行观察',
            render: (_, row) => (
              <Tag>
                {row.version?.source === 'offline'
                  ? '未知'
                  : (row.evidence?.observed ?? '未知')}
              </Tag>
            ),
          },
          {
            title: '配置来源',
            render: (_, row) =>
              row.version ? (
                <Space orientation="vertical" size={2}>
                  <span>{configSourceLabels[row.version.source]}</span>
                  <span className="dc-secondary">
                    {revisionLabel(row.version.number)}
                  </span>
                </Space>
              ) : (
                '无配置证据'
              ),
          },
          {
            title: '观测时间',
            render: (_, row) => configTime(row.evidence?.observedAt),
          },
          {
            title: '结果',
            render: (_, row) =>
              row.evidence?.status === 'failed' ? (
                <Tag color="warning">采集失败</Tag>
              ) : row.version?.source === 'offline' ? (
                <Tag>文件已导入</Tag>
              ) : row.version ? (
                <Tag color="success">已有配置</Tag>
              ) : (
                <Tag>无配置证据</Tag>
              ),
          },
        ]}
      />
    </>
  ) : null;
  return (
    <Drawer
      title={
        <Space>
          <HistoryOutlined />
          <span>{data?.device.name ?? '设备配置工作区'}</span>
        </Space>
      }
      open={instanceId !== undefined}
      onClose={onClose}
      size={1120}
      styles={{ wrapper: { maxWidth: '100vw' } }}
      rootStyle={variables}
      footer={
        <div className="dc-modal-footer">
          <Typography.Text type="secondary">
            配置版本与对象台账分别溯源
          </Typography.Text>
          <Space>
            <Button onClick={onClose}>返回设备清单</Button>
            <Tooltip
              title={
                selected?.verifiedCatalogScope
                  ? '打开此版本对应的对象台账'
                  : '此版本尚未建立对象台账映射'
              }
            >
              <span>
                <Button
                  type="primary"
                  icon={<ArrowRightOutlined />}
                  disabled={!selected?.verifiedCatalogScope}
                  onClick={() => selected && onOpenObjects(selected)}
                >
                  查看对象
                </Button>
              </span>
            </Tooltip>
          </Space>
        </div>
      }
    >
      {sourceError && (
        <Alert
          type="error"
          showIcon
          title="配置原文读取失败"
          description={sourceError.message}
          action={
            <Button
              onClick={() => {
                if (activeTab === 'current') void source.refetch();
                else {
                  void leftSource.refetch();
                  void rightSource.refetch();
                }
              }}
            >
              重新加载
            </Button>
          }
        />
      )}
      {isLoading ? (
        <Spin />
      ) : error ? (
        <Alert
          type="error"
          showIcon
          title={error instanceof Error ? error.message : '配置载入失败'}
        />
      ) : (
        <>
          <div className="dc-workspace-toolbar">
            <Typography.Text type="secondary">
              {data?.device.model} · {data?.device.context}
            </Typography.Text>
            {data?.revisions.length ? (
              <Select
                aria-label="选择配置版本"
                className="dc-version-select"
                value={selected?.id}
                placeholder={revisionId ? '版本无效，请明确选择' : '选择版本'}
                options={options}
                onChange={(value) => onChange(activeTab, value)}
              />
            ) : null}
          </div>
          {revisionId && !selected ? (
            <Alert
              type="warning"
              showIcon
              title="请求的版本不属于当前设备，请明确选择有效版本"
            />
          ) : (
            <Tabs
              activeKey={activeTab}
              onChange={(tab) =>
                onChange(tab as ConfigWorkspaceTab, selected?.id)
              }
              items={[
                {
                  key: 'current',
                  label:
                    selected?.id === data?.currentRevisionId
                      ? '当前配置'
                      : '配置内容',
                  children: current,
                },
                {
                  key: 'history',
                  label: `版本历史 ${data?.revisions.length ?? 0}`,
                  children: history,
                },
                { key: 'diff', label: '版本差异', children: comparison },
                { key: 'members', label: 'HA / 成员证据', children: members },
              ]}
            />
          )}
        </>
      )}
    </Drawer>
  );
}
