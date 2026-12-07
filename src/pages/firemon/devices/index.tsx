import {
  CloudDownloadOutlined,
  CloudServerOutlined,
  DownloadOutlined,
  EllipsisOutlined,
  HistoryOutlined,
  ImportOutlined,
  ScheduleOutlined,
} from '@ant-design/icons';
import {
  type ActionType,
  type ProColumns,
  type ProFormInstance,
  ProTable,
} from '@ant-design/pro-components';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { history, useAccess, useLocation, useModel } from '@umijs/max';
import {
  Alert,
  App,
  Badge,
  Button,
  Dropdown,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { type Key, useEffect, useRef, useState } from 'react';
import {
  type CollectionBatchResult,
  collectionStatusColors,
  collectionStatusLabels,
  configSourceLabels,
  type DeviceConfigListRow,
  getDeviceConfigSummary,
  listDeviceConfigRows,
  startDeviceCollections,
} from '@/services/motor/firemon/device-config';
import { encodeCsv } from '@/services/motor/firemon/object-export';
import FiremonPage from '../components/FiremonPage';
import { scopeUrl } from '../components/ScopeBar';
import CollectionScheduleModal from './components/CollectionScheduleModal';
import CollectionTasksDrawer from './components/CollectionTasksDrawer';
import ConfigWorkspaceDrawer, {
  type ConfigWorkspaceTab,
} from './components/ConfigWorkspaceDrawer';
import {
  configTime,
  downloadConfigText,
  revisionLabel,
} from './components/config-ui';
import ImportConfigModal from './components/ImportConfigModal';
import './style.less';

function filterRows(
  rows: DeviceConfigListRow[],
  filters: { keyword?: string; vendor?: string; collection?: string },
) {
  const keyword = filters.keyword?.trim().toLowerCase();
  return rows.filter(
    (device) =>
      (!keyword ||
        `${device.name} ${device.member} ${device.location} ${device.model}`
          .toLowerCase()
          .includes(keyword)) &&
      (!filters.vendor || device.vendor === filters.vendor) &&
      (!filters.collection || device.collection === filters.collection),
  );
}
export default function FiremonDevices() {
  const { message, modal } = App.useApp();
  const access = useAccess();
  const { initialState } = useModel('@@initialState');
  const actor = initialState?.currentUser;
  const queryClient = useQueryClient();
  const action = useRef<ActionType>(undefined);
  const searchForm = useRef<ProFormInstance>(undefined);
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const keyword = params.get('keyword') ?? undefined;
  const vendor = params.get('vendor') ?? undefined;
  const collection = params.get('collection') ?? undefined;
  const filters = { keyword, vendor, collection };
  const [selectedKeys, setSelectedKeys] = useState<Key[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importDevice, setImportDevice] = useState<number>();
  const [scheduleDevice, setScheduleDevice] = useState<DeviceConfigListRow>();
  const [taskOpen, setTaskOpen] = useState(false);
  const [batch, setBatch] = useState<CollectionBatchResult>();
  const [taskInstance, setTaskInstance] = useState<number>();
  const rawConfigDevice = params.get('configDeviceId');
  const configDeviceId =
    rawConfigDevice === null
      ? undefined
      : /^[1-9]\d*$/u.test(rawConfigDevice) &&
          Number.isSafeInteger(Number(rawConfigDevice))
        ? Number(rawConfigDevice)
        : 0;
  const configTab =
    (['current', 'history', 'diff', 'members'] as const).find(
      (tab) => tab === params.get('configTab'),
    ) ?? 'current';
  const configRevisionId = params.get('configRevisionId') ?? undefined;
  const canRead = access.canFiremonQuery;
  const canImport = access.canFiremonImport && canRead;
  const canCollect = canRead && access.canFiremonCollect;
  const canSchedule = canCollect && access.canFiremonConfigManage;
  const inventory = useQuery({
    queryKey: ['device-config', 'inventory', actor?.id, canRead],
    queryFn: () => {
      if (!actor) throw new Error('当前身份未载入');
      return listDeviceConfigRows(actor, canRead);
    },
    enabled: !!actor,
    refetchInterval: (query) =>
      query.state.data?.some((row) => row.activeTask) ? 3000 : false,
  });
  const summary = inventory.data
    ? getDeviceConfigSummary(inventory.data)
    : undefined;
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['device-config'] }),
      queryClient.invalidateQueries({ queryKey: ['motor-live'] }),
    ]);
  };
  useEffect(() => {
    searchForm.current?.setFieldsValue({ keyword, vendor, collection });
    setSelectedKeys([]);
  }, [keyword, vendor, collection]);
  if (!actor) return null;
  const patchUrl = (
    patch: Record<string, string | undefined>,
    replace = false,
  ) => {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const url = `${location.pathname}?${next}`;
    if (replace) history.replace(url);
    else history.push(url);
  };
  const openConfig = (
    instanceId: number,
    tab: ConfigWorkspaceTab = 'current',
    revisionId?: string,
  ) =>
    patchUrl({
      configDeviceId: String(instanceId),
      configTab: tab,
      configRevisionId: revisionId,
    });
  const closeConfig = () =>
    patchUrl(
      {
        configDeviceId: undefined,
        configTab: undefined,
        configRevisionId: undefined,
      },
      true,
    );
  const openObjects = (scope: {
    instanceId: number;
    snapshotId: number;
    context: string;
  }) =>
    history.push(
      scopeUrl('/firemon/objects', scope.instanceId, {
        snapshotId: String(scope.snapshotId),
        inventoryReturnTo: `${location.pathname}${location.search}`,
      }),
    );
  const openTasks = (instanceId?: number, result?: CollectionBatchResult) => {
    setTaskInstance(instanceId);
    setBatch(result);
    setTaskOpen(true);
  };
  const collect = async (ids: number[]) => {
    try {
      const result = await startDeviceCollections(actor, ids);
      void refresh();
      openTasks(undefined, result);
      setSelectedKeys([]);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '采集任务未创建');
    }
  };
  const filteredRows = filterRows(inventory.data ?? [], filters);
  const selectedRows = filteredRows.filter((row) =>
    selectedKeys.includes(row.instanceId),
  );
  const confirmBatch = () =>
    modal.confirm({
      title: `采集所选 ${selectedRows.length} 台逻辑防火墙？`,
      icon: <CloudDownloadOutlined />,
      content: (
        <>
          <Typography.Paragraph>
            仅处理当前筛选中已勾选的设备。HA
            按一台逻辑设备创建任务，逐成员保留结果。
          </Typography.Paragraph>
          <div className="dc-selected-devices">
            {selectedRows.map((row) => (
              <Tag key={row.instanceId}>{row.name}</Tag>
            ))}
          </div>
        </>
      ),
      okText: '加入采集队列',
      cancelText: '返回选择',
      onOk: () => collect(selectedRows.map((row) => row.instanceId)),
    });
  const exportDevices = () => {
    const rows = filterRows(inventory.data ?? [], filters);
    if (!rows.length) return;
    downloadConfigText(
      encodeCsv(
        [
          '防火墙',
          '厂商 / 型号',
          '部署方式',
          '成员数',
          '策略上下文',
          '当前配置版本',
          '配置来源',
          '成员一致性',
          '对象台账快照',
        ],
        rows.map((row) => [
          row.name,
          `${row.vendor} / ${row.model}`,
          row.mode,
          row.memberCount,
          row.context,
          row.currentRevision
            ? revisionLabel(row.currentRevision.number)
            : '未建立',
          row.currentRevision
            ? configSourceLabels[row.currentRevision.source]
            : '—',
          row.currentRevision?.consistency ?? '未知',
          row.currentRevision?.verifiedCatalogScope?.snapshotId ?? '未重建',
        ]),
      ),
      'Motor_firemon_devices.csv',
      'text/csv;charset=utf-8',
    );
    message.success(`已发起设备清单下载，共 ${rows.length} 台`);
  };
  const columns: ProColumns<DeviceConfigListRow>[] = [
    {
      title: '关键词',
      dataIndex: 'keyword',
      hideInTable: true,
      fieldProps: { placeholder: '设备名称、成员、位置、型号' },
    },
    {
      title: '厂商',
      dataIndex: 'vendor',
      hideInTable: true,
      valueType: 'select',
      valueEnum: Object.fromEntries(
        [...new Set((inventory.data ?? []).map((d) => d.vendor))].map(
          (value) => [value, value],
        ),
      ),
    },
    {
      title: '采集状态',
      dataIndex: 'collection',
      hideInTable: true,
      valueType: 'select',
      valueEnum: { 已采集: '已采集', 部分采集: '部分采集', 待采集: '待采集' },
    },
    {
      title: '逻辑防火墙',
      dataIndex: 'name',
      search: false,
      width: 260,
      render: (_, row) => (
        <div className="dc-device-cell">
          <span className="dc-device-icon">
            <CloudServerOutlined />
          </span>
          <div>
            <Tooltip
              title={
                row.currentRevision?.verifiedCatalogScope
                  ? '打开当前配置对应的对象台账'
                  : '当前配置尚未重建对象台账；可查看配置工作区'
              }
            >
              <Button
                type="link"
                className="dc-device-name"
                disabled={!canRead}
                onClick={() => {
                  if (row.currentRevision?.verifiedCatalogScope)
                    openObjects(row.currentRevision.verifiedCatalogScope);
                  else openConfig(row.instanceId, 'current');
                }}
              >
                {row.name}
              </Button>
            </Tooltip>
            <div className="dc-secondary">
              {row.vendor} · {row.model}
            </div>
            <div className="dc-secondary">
              {row.location} · <span className="fw-code">{row.context}</span>
            </div>
          </div>
        </div>
      ),
    },
    {
      title: 'HA / 成员',
      search: false,
      width: 150,
      render: (_, row) => (
        <Space orientation="vertical" size={4}>
          <Space size={4}>
            <Tag color={row.mode === '主备' ? 'blue' : 'default'}>
              {row.mode}
            </Tag>
            <Button
              type="link"
              size="small"
              disabled={!canRead}
              aria-label={`查看 ${row.name} 成员`}
              onClick={() => openConfig(row.instanceId, 'members')}
            >
              {row.memberCount} 个成员
            </Button>
          </Space>
          <span className="dc-secondary">
            {row.mode === '主备'
              ? `配置${row.currentRevision?.consistency ?? '未知'}`
              : '独立策略上下文'}
          </span>
        </Space>
      ),
    },
    {
      title: '当前配置',
      search: false,
      width: 208,
      render: (_, row) =>
        row.currentRevision ? (
          <Space orientation="vertical" size={4}>
            <Space size={4}>
              <strong className="fw-code">
                {revisionLabel(row.currentRevision.number)}
              </strong>
              <Tag
                color={
                  row.currentRevision.source === 'offline' ? 'gold' : 'default'
                }
              >
                {configSourceLabels[row.currentRevision.source]}
              </Tag>
            </Space>
            <span className="dc-secondary">
              {configTime(row.currentRevision.createdAt)}
            </span>
            <span className="dc-secondary">
              {row.currentRevision.sourceMember}
            </span>
          </Space>
        ) : (
          <Badge status="default" text="尚无配置" />
        ),
    },
    {
      title: '分析范围',
      search: false,
      width: 140,
      render: (_, row) =>
        row.currentRevision?.verifiedCatalogScope ? (
          <Tag color="success">
            台账 #{row.currentRevision.verifiedCatalogScope.snapshotId}
          </Tag>
        ) : (
          <Tooltip title="仅配置工作区可用；完成对象台账重建后再开放深入分析">
            <Tag>{row.currentRevision ? '待重建台账' : '等待配置'}</Tag>
          </Tooltip>
        ),
    },
    {
      title: '自动采集',
      search: false,
      width: 140,
      render: (_, row) => (
        <Space orientation="vertical" size={3}>
          <span>
            {row.schedule.enabled
              ? row.schedule.frequency === 'daily'
                ? `每天 ${row.schedule.time}`
                : `每 ${row.schedule.intervalHours} 小时`
              : '未启用'}
          </span>
          <span className="dc-secondary">
            {row.schedule.enabled ? '北京时间' : '按需采集'}
          </span>
        </Space>
      ),
    },
    {
      title: '最近任务',
      search: false,
      width: 144,
      render: (_, row) =>
        row.latestTask ? (
          <Button
            type="text"
            size="small"
            aria-label={`查看 ${row.name} 采集任务`}
            disabled={!canRead}
            onClick={() => openTasks(row.instanceId)}
          >
            <Tag color={collectionStatusColors[row.latestTask.status]}>
              {collectionStatusLabels[row.latestTask.status]}
            </Tag>
          </Button>
        ) : (
          <Typography.Text type="secondary">尚无任务</Typography.Text>
        ),
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 196,
      render: (_, row) => [
        <Button
          type="link"
          size="small"
          key="collect"
          disabled={!canCollect || Boolean(row.activeTask)}
          aria-label={`采集 ${row.name} 配置`}
          onClick={() => collect([row.instanceId])}
        >
          {row.activeTask ? '采集中' : '采集'}
        </Button>,
        <Button
          type="link"
          size="small"
          key="config"
          disabled={!canRead}
          aria-label={`查看 ${row.name} 当前配置`}
          onClick={() => openConfig(row.instanceId)}
        >
          配置
        </Button>,
        <Dropdown
          key="more"
          menu={{
            items: [
              {
                key: 'history',
                label: '版本历史',
                icon: <HistoryOutlined />,
                disabled: !canRead,
              },
              {
                key: 'diff',
                label: '版本差异',
                disabled: !canRead || row.revisionCount < 2,
              },
              {
                key: 'schedule',
                label: '采集计划',
                icon: <ScheduleOutlined />,
                disabled: !canSchedule,
              },
              {
                key: 'import',
                label: '离线导入',
                icon: <ImportOutlined />,
                disabled: !canImport || Boolean(row.activeTask),
              },
            ],
            onClick: ({ key }) => {
              if (key === 'history' || key === 'diff')
                openConfig(row.instanceId, key);
              else if (key === 'schedule') setScheduleDevice(row);
              else {
                setImportDevice(row.instanceId);
                setImportOpen(true);
              }
            },
          }}
        >
          <Button
            type="text"
            size="small"
            icon={<EllipsisOutlined />}
            aria-label={`${row.name} 更多操作`}
          />
        </Dropdown>,
      ],
    },
  ];
  return (
    <FiremonPage
      title="防火墙设备"
      subTitle="统一管理逻辑设备、成员配置与采集版本，沿配置来源进入分析"
      breadcrumb={{ items: [{ title: '网络安全' }, { title: '防火墙设备' }] }}
    >
      <section
        className="fw-summary-strip dc-summary"
        aria-label="设备配置概况"
      >
        {[
          [
            '逻辑防火墙',
            summary?.devices ?? '—',
            `${summary?.members ?? '—'} 个物理成员`,
          ],
          ['已有配置', summary?.configured ?? '—', '离线与在线来源分别记录'],
          ['进行中', summary?.running ?? '—', '按逻辑设备互斥'],
          ['需关注', summary?.attention ?? '—', '未采集或解析待处理'],
        ].map(([label, count, note]) => (
          <div className="fw-metric" key={String(label)}>
            <div className="fw-metric-label">{label}</div>
            <div className="fw-metric-value">
              {count}
              <span className="fw-metric-note">{note}</span>
            </div>
          </div>
        ))}
      </section>
      {inventory.isError && (
        <Alert
          type="error"
          showIcon
          title="设备清单加载失败"
          description={inventory.error.message}
          action={
            <Button onClick={() => void inventory.refetch()}>重新加载</Button>
          }
        />
      )}
      {configDeviceId !== undefined && !canRead && (
        <Alert
          type="warning"
          showIcon
          title="当前身份没有配置查看权限"
          className="dc-block-gap"
          action={<Button onClick={closeConfig}>清除配置定位</Button>}
        />
      )}
      <ProTable<DeviceConfigListRow>
        actionRef={action}
        formRef={searchForm}
        rowKey="instanceId"
        columns={columns}
        params={filters}
        headerTitle="设备清单"
        form={{ name: 'motor-firemon-devices-search', initialValues: filters }}
        onSubmit={(values) =>
          patchUrl(
            {
              keyword: values.keyword,
              vendor: values.vendor,
              collection: values.collection,
            },
            true,
          )
        }
        onReset={() =>
          patchUrl(
            { keyword: undefined, vendor: undefined, collection: undefined },
            true,
          )
        }
        search={{ labelWidth: 'auto', defaultCollapsed: false }}
        scroll={{ x: 1238 }}
        pagination={{ pageSize: 20, showSizeChanger: false }}
        options={{
          fullScreen: false,
          density: false,
          reload: () => void refresh(),
        }}
        dataSource={filteredRows}
        loading={inventory.isFetching}
        rowSelection={
          canCollect
            ? {
                selectedRowKeys: selectedKeys,
                onChange: setSelectedKeys,
                preserveSelectedRowKeys: false,
                getCheckboxProps: (row) => ({
                  disabled: Boolean(row.activeTask),
                  'aria-label': `选择 ${row.name}`,
                }),
              }
            : false
        }
        tableAlertRender={({ selectedRowKeys }) => (
          <Typography.Text>
            已选 {selectedRowKeys.length} 台逻辑防火墙 ·
            仅处理当前筛选中明确勾选的设备
          </Typography.Text>
        )}
        toolBarRender={() => [
          <Tooltip key="export" title="导出当前筛选的设备清单">
            <Button
              type="text"
              icon={<DownloadOutlined />}
              aria-label="导出设备清单"
              disabled={!filteredRows.length}
              onClick={exportDevices}
            />
          </Tooltip>,
          <Tooltip key="tasks" title="采集任务记录">
            <Button
              type="text"
              icon={<HistoryOutlined />}
              aria-label="查看采集任务记录"
              disabled={!canRead}
              onClick={() => openTasks()}
            />
          </Tooltip>,
          ...(canCollect
            ? [
                <Button
                  key="batch"
                  icon={<CloudDownloadOutlined />}
                  disabled={!selectedRows.length}
                  onClick={confirmBatch}
                >
                  批量采集
                  {selectedRows.length ? ` (${selectedRows.length})` : ''}
                </Button>,
              ]
            : []),
          ...(canImport
            ? [
                <Button
                  key="import"
                  type="primary"
                  icon={<ImportOutlined />}
                  onClick={() => {
                    setImportDevice(undefined);
                    setImportOpen(true);
                  }}
                >
                  离线导入
                </Button>,
              ]
            : []),
        ]}
      />
      {canRead && (
        <ConfigWorkspaceDrawer
          actor={actor}
          instanceId={configDeviceId}
          revisionId={configRevisionId}
          activeTab={configTab}
          onClose={closeConfig}
          onChange={(tab, revisionId) => {
            if (configDeviceId !== undefined)
              openConfig(configDeviceId, tab, revisionId);
          }}
          onOpenObjects={(revision) => {
            if (revision.verifiedCatalogScope)
              openObjects(revision.verifiedCatalogScope);
          }}
        />
      )}
      <ImportConfigModal
        actor={actor}
        open={importOpen && canImport}
        initialInstanceId={importDevice}
        onClose={() => setImportOpen(false)}
        onImported={(revision) => {
          setImportOpen(false);
          void refresh();
          openConfig(revision.instanceId, 'current', revision.id);
        }}
      />
      <CollectionTasksDrawer
        actor={actor}
        open={taskOpen && canRead}
        batch={batch}
        instanceId={taskInstance}
        canManage={canCollect}
        onClose={() => setTaskOpen(false)}
        onOpenRevision={(instanceId, revisionId) => {
          setTaskOpen(false);
          openConfig(instanceId, 'current', revisionId);
        }}
      />
      <CollectionScheduleModal
        actor={actor}
        device={scheduleDevice}
        onClose={() => {
          setScheduleDevice(undefined);
          void refresh();
        }}
      />
    </FiremonPage>
  );
}
