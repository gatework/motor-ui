import {
  ArrowRightOutlined,
  AuditOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloudServerOutlined,
  ExclamationCircleOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import {
  PageContainer,
  type ProColumns,
  ProTable,
} from '@ant-design/pro-components';
import { history, useAccess, useModel } from '@umijs/max';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Empty,
  Segmented,
  Skeleton,
  Space,
  Tag,
  Typography,
  theme,
} from 'antd';
import dayjs from 'dayjs';
import { type CSSProperties, type ReactNode, useRef, useState } from 'react';
import useFiremonChangeWorkspace from '@/hooks/useFiremonChangeWorkspace';
import {
  type ChangeOrder,
  statusColors,
  statusLabels,
} from '@/services/motor/firemon/change-workflow';
import { useFiremonInventory } from '@/services/motor/firemon/live/provider';
import { getAvailableNavigation } from '@/utils/navigation';
import styles from './index.module.less';
import { changeOrderPath, personalWorkSummary } from './model';

function WorkMetric({
  label,
  value,
  note,
  icon,
  onOpen,
}: {
  label: string;
  value: ReactNode;
  note: string;
  icon: ReactNode;
  onOpen: () => void;
}) {
  return (
    <Card styles={{ body: { padding: 20 } }}>
      <div className={styles.metricHeading}>
        <span>{label}</span>
        <span className={styles.metricIcon} aria-hidden>
          {icon}
        </span>
      </div>
      <div className={styles.metricValue}>{value}</div>
      <div className={styles.metricFooter}>
        <span>{note}</span>
        <Button
          type="text"
          size="small"
          icon={<ArrowRightOutlined />}
          aria-label={`查看${label}`}
          onClick={onOpen}
        />
      </div>
    </Card>
  );
}

export default function Workbench() {
  const access = useAccess();
  const { initialState } = useModel('@@initialState');
  const user = initialState?.currentUser;
  const { token } = theme.useToken();
  const workspace = useFiremonChangeWorkspace({
    enabled: access.canFiremonChangeRead,
  });
  const { devices, instanceId, snapshotId } = useFiremonInventory();
  const summary = personalWorkSummary(workspace.orders, user?.id ?? 0);
  const [taskView, setTaskView] = useState<
    'all' | 'pending' | 'queued' | 'attention'
  >('all');
  const todoAnchor = useRef<HTMLDivElement>(null);
  const openTasks = (view: typeof taskView) => {
    setTaskView(view);
    todoAnchor.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  };
  const visibleTasks = summary.todo.filter(
    (order) =>
      taskView === 'all' ||
      (taskView === 'pending' && order.status === 'pending_approval') ||
      (taskView === 'queued' && order.status === 'queued') ||
      (taskView === 'attention' &&
        ['failed', 'unknown', 'returned'].includes(order.status)),
  );
  const unavailable = workspace.isLoading || Boolean(workspace.error);
  const attentionDevices = devices.filter(
    (device) => device.collection !== '已采集',
  );
  const shortcuts = getAvailableNavigation(
    access,
    initialState?.navigation?.items ?? [],
  ).filter((item) =>
    [
      '/firemon/devices',
      '/firemon/objects',
      '/firemon/policies',
      '/firemon/governance',
      '/system/users',
      '/system/roles',
      '/audit/operations',
      '/account/settings',
    ].includes(item.path),
  );
  const variables = {
    '--work-primary': token.colorPrimary,
    '--work-primary-bg': token.colorPrimaryBg,
    '--work-text': token.colorText,
    '--work-secondary': token.colorTextSecondary,
    '--work-tertiary': token.colorTextTertiary,
    '--work-border': token.colorBorderSecondary,
    '--work-fill': token.colorFillQuaternary,
  } as CSSProperties;
  const columns: ProColumns<ChangeOrder>[] = [
    {
      title: '工单 / 访问申请',
      dataIndex: 'number',
      width: 290,
      render: (_, order) => (
        <div className={styles.orderIdentity}>
          <Button
            type="link"
            style={{ padding: 0, height: 'auto' }}
            onClick={() => history.push(changeOrderPath(order))}
          >
            {order.title}
          </Button>
          <span className={styles.code}>{order.number}</span>
        </div>
      ),
    },
    {
      title: '目标防火墙',
      dataIndex: ['plan', 'deviceName'],
      width: 190,
      render: (_, order) => (
        <div className={styles.orderIdentity}>
          <span>{order.plan.deviceName}</span>
          <span className={styles.meta}>{order.plan.context}</span>
        </div>
      ),
    },
    {
      title: '当前状态',
      dataIndex: 'status',
      width: 155,
      render: (_, order) => (
        <Tag color={statusColors[order.status]}>
          {statusLabels[order.status]}
        </Tag>
      ),
    },
    {
      title: '操作',
      valueType: 'option',
      width: 88,
      render: (_, order) => (
        <Button
          type="link"
          size="small"
          aria-label={`处理工单 ${order.number}`}
          onClick={() => history.push(changeOrderPath(order))}
        >
          {order.status === 'pending_approval' ? '查看审批' : '查看'}
        </Button>
      ),
    },
  ];
  return (
    <div className={styles.workbench} style={variables}>
      <PageContainer
        title="工作台"
        content="查看本人变更待办、设备采集状态和常用管理入口。"
        breadcrumb={{ items: [{ title: '工作台' }] }}
      >
        <Card className={styles.welcome} styles={{ body: { padding: 24 } }}>
          <div className={styles.welcomeMain}>
            <Avatar
              size={56}
              style={{
                background: token.colorPrimaryBg,
                color: token.colorPrimary,
                flexShrink: 0,
              }}
            >
              {user?.name.slice(-1) ?? '用'}
            </Avatar>
            <div className={styles.welcomeCopy}>
              <Typography.Title level={3} style={{ margin: '0 0 6px' }}>
                {user?.name ?? '用户'}，你好
              </Typography.Title>
              <Space size={[12, 6]} wrap>
                <Typography.Text type="secondary">
                  {dayjs().utcOffset(8).format('YYYY年M月D日')} · 北京时间
                </Typography.Text>
                <Tag>
                  {workspace.canViewAll ? '管理员视图' : '个人工作视图'}
                </Tag>
              </Space>
            </div>
            {access.canFiremonSubmit && (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() =>
                  history.push(
                    instanceId && snapshotId
                      ? `/firemon/policies/design?instanceId=${instanceId}&snapshotId=${snapshotId}`
                      : '/firemon/policies/design',
                  )
                }
              >
                申请策略开通
              </Button>
            )}
          </div>
        </Card>
        <div className={styles.metrics}>
          {access.canFiremonChangeRead && (
            <>
              <WorkMetric
                label="我的待审批"
                value={unavailable ? '—' : summary.pending}
                note="等待独立审批账号复核"
                icon={<AuditOutlined />}
                onOpen={() => openTasks('pending')}
              />
              <WorkMetric
                label="我的待下发"
                value={unavailable ? '—' : summary.queued}
                note="已获批准，等待执行"
                icon={<SendOutlined />}
                onOpen={() => openTasks('queued')}
              />
              <WorkMetric
                label="我的需跟进"
                value={unavailable ? '—' : summary.attention}
                note="退回、检查失败或结果待核对"
                icon={<ExclamationCircleOutlined />}
                onOpen={() => openTasks('attention')}
              />
            </>
          )}
          {access.canFiremonList && (
            <WorkMetric
              label="采集待关注"
              value={attentionDevices.length}
              note={`${devices.length} 个逻辑防火墙中的采集缺口`}
              icon={<CloudServerOutlined />}
              onOpen={() => history.push('/firemon/devices')}
            />
          )}
        </div>
        <div className={styles.mainGrid}>
          <div className={styles.mainColumn} ref={todoAnchor}>
            {access.canFiremonChangeRead ? (
              <Card
                title={
                  <Space>
                    <ClockCircleOutlined />
                    <span>我的待办</span>
                    <Tag>
                      {unavailable ? '读取中' : `${summary.todo.length} 项`}
                    </Tag>
                  </Space>
                }
                extra={
                  <Button
                    type="link"
                    onClick={() =>
                      history.push(
                        `/firemon/approvals?tab=all&requester=${workspace.canViewAll ? 'all' : 'mine'}`,
                      )
                    }
                  >
                    {workspace.canViewAll ? '查看全部工单' : '查看我的工单'}
                  </Button>
                }
                styles={{ body: { padding: 0 } }}
              >
                {workspace.isLoading ? (
                  <div className={styles.feedback}>
                    <Skeleton active />
                  </div>
                ) : workspace.error ? (
                  <div className={styles.feedback}>
                    <Alert
                      type="error"
                      showIcon
                      title="暂时无法读取工单"
                      description="请重试获取最新待办。"
                      action={
                        <Button onClick={() => void workspace.reload()}>
                          重试
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  <ProTable<ChangeOrder>
                    toolbar={{
                      title: (
                        <Segmented
                          value={taskView}
                          options={[
                            { label: '全部待办', value: 'all' },
                            { label: '待审批', value: 'pending' },
                            { label: '待下发', value: 'queued' },
                            { label: '需跟进', value: 'attention' },
                          ]}
                          onChange={(value) =>
                            setTaskView(value as typeof taskView)
                          }
                        />
                      ),
                    }}
                    rowKey="id"
                    columns={columns}
                    dataSource={visibleTasks.slice(0, 6)}
                    search={false}
                    options={false}
                    pagination={false}
                    scroll={{ x: 740 }}
                    cardProps={{ variant: 'borderless' }}
                    locale={{
                      emptyText: (
                        <Empty
                          image={Empty.PRESENTED_IMAGE_SIMPLE}
                          description="当前分类没有需要处理的本人申请"
                        />
                      ),
                    }}
                  />
                )}
                <div className={styles.panelFoot}>
                  <SafetyCertificateOutlined />{' '}
                  数量仅统计本人创建的工单。每张工单由独立账号审批，执行结果按工单记录。
                </div>
              </Card>
            ) : (
              <Card title="我的工作">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="当前账号可从右侧入口开始日常管理"
                />
              </Card>
            )}
            {access.canFiremonList && (
              <Card
                title="设备关注"
                extra={
                  <Button
                    type="link"
                    onClick={() => history.push('/firemon/devices')}
                  >
                    全部设备
                  </Button>
                }
              >
                <div className={styles.deviceRows}>
                  {attentionDevices.map((device) => (
                    <div className={styles.deviceRow} key={device.instanceId}>
                      <div className={styles.deviceMark} aria-hidden>
                        <CloudServerOutlined />
                      </div>
                      <div className={styles.deviceIdentity}>
                        <strong>{device.name}</strong>
                        <span>
                          {device.vendor} · {device.context} · {device.mode}
                        </span>
                      </div>
                      <Badge
                        status={
                          device.collection === '部分采集'
                            ? 'warning'
                            : 'default'
                        }
                        text={device.collection}
                      />
                      <Button
                        aria-label={`查看设备 ${device.name}`}
                        onClick={() =>
                          history.push(
                            `/firemon/devices?${new URLSearchParams({ keyword: device.name })}`,
                          )
                        }
                      >
                        查看设备
                      </Button>
                    </div>
                  ))}
                </div>
                {attentionDevices.length === 0 && (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="当前设备均已完成采集"
                  />
                )}
              </Card>
            )}
          </div>
          <div className={styles.sideColumn}>
            <Card title="常用入口" styles={{ body: { padding: 12 } }}>
              <div className={styles.shortcutGrid}>
                {shortcuts.map((item) => (
                  <Button
                    key={item.path}
                    type="text"
                    className={styles.shortcut}
                    onClick={() => history.push(item.path)}
                  >
                    <span className={styles.shortcutIcon} aria-hidden>
                      {item.group === '网络安全' ? (
                        <SafetyCertificateOutlined />
                      ) : item.group === '审计中心' ? (
                        <AuditOutlined />
                      ) : (
                        <SettingOutlined />
                      )}
                    </span>
                    <span>{item.name}</span>
                    <ArrowRightOutlined aria-hidden />
                  </Button>
                ))}
              </div>
            </Card>
            <Card title="变更处理路径">
              <ol className={styles.workflow}>
                <li>
                  <span>1</span>
                  <div>
                    <strong>核对配置依据</strong>
                    <p>确认防火墙、上下文与快照，查看对象和策略引用。</p>
                  </div>
                </li>
                <li>
                  <span>2</span>
                  <div>
                    <strong>申请变更并提交审批</strong>
                    <p>
                      核对源、目的、服务和变更差异后提交工单，由其他账号审批。
                    </p>
                  </div>
                </li>
                <li>
                  <span>3</span>
                  <div>
                    <strong>执行后回读验证</strong>
                    <p>按工单查看任务与日志；结果待核对时先核实设备状态。</p>
                  </div>
                </li>
              </ol>
              <div className={styles.workflowNote}>
                <CheckCircleOutlined /> 申请、审批与执行记录可持续追溯
              </div>
            </Card>
          </div>
        </div>
      </PageContainer>
    </div>
  );
}
