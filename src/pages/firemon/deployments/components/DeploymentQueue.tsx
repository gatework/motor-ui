import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  FileProtectOutlined,
  LoadingOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { type ProColumns, ProTable } from '@ant-design/pro-components';
import {
  Button,
  Card,
  Checkbox,
  Empty,
  Input,
  Progress,
  Space,
  Tabs,
  Tag,
} from 'antd';
import { useEffect, useState } from 'react';
import {
  type ChangeOrder,
  getOrderProgress,
  statusColors,
  statusLabels,
} from '@/services/motor/firemon/change-workflow';

export type QueueFilter =
  | 'all'
  | 'queued'
  | 'running'
  | 'attention'
  | 'finished';

const matchesStatus = (order: ChangeOrder, filter: QueueFilter) => {
  if (filter === 'all') return true;
  if (filter === 'attention')
    return ['failed', 'unknown'].includes(order.status);
  if (filter === 'finished')
    return ['succeeded', 'cancelled'].includes(order.status);
  return order.status === filter;
};

const queueTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export default function DeploymentQueue({
  orders,
  filter,
  keyword,
  canViewAll,
  onlyMine,
  actorId,
  onOnlyMineChange,
  onFilter,
  onSearch,
  onOpen,
  onCreate,
}: {
  orders: ChangeOrder[];
  filter: QueueFilter;
  keyword: string;
  canViewAll: boolean;
  onlyMine: boolean;
  actorId?: number;
  onOnlyMineChange: (checked: boolean) => void;
  onFilter: (filter: QueueFilter) => void;
  onSearch: (value: string) => void;
  onOpen: (order: ChangeOrder) => void;
  onCreate?: () => void;
}) {
  const [input, setInput] = useState(keyword);
  useEffect(() => setInput(keyword), [keyword]);
  const matchingOrders = orders.filter((order) =>
    `${order.number} ${order.title} ${order.plan.deviceName}`
      .toLocaleLowerCase()
      .includes(keyword.trim().toLocaleLowerCase()),
  );
  const visible = matchingOrders.filter((order) =>
    matchesStatus(order, filter),
  );
  const columns: ProColumns<ChangeOrder>[] = [
    {
      title: '工单 / 开通需求',
      dataIndex: 'title',
      width: 310,
      render: (_, order) => (
        <div>
          <Button
            type="link"
            className="firemon-deployment-link"
            aria-label={`查看工单 ${order.number}`}
            onClick={() => onOpen(order)}
          >
            {order.title}
          </Button>
          <div className="firemon-deployment-number">{order.number}</div>
        </div>
      ),
    },
    {
      title: '下发目标',
      dataIndex: ['plan', 'deviceName'],
      width: 210,
      render: (_, order) => (
        <div>
          <span>{order.plan.deviceName}</span>
          <div className="fw-caption">
            {order.plan.context} · {order.tasks.length} 个独立任务
          </div>
        </div>
      ),
    },
    {
      title: '申请人 / 确认人',
      width: 150,
      render: (_, order) => (
        <div>
          <Space size={5}>
            <span>{order.requester.name}</span>
            {order.requester.id === actorId && <Tag variant="filled">本人</Tag>}
          </Space>
          <div className="fw-caption">
            确认：{order.approval?.actor.name ?? '—'}
          </div>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 116,
      render: (_, order) => (
        <Tag color={statusColors[order.status]}>
          {statusLabels[order.status]}
        </Tag>
      ),
    },
    {
      title: '本工单进度',
      width: 155,
      render: (_, order) => (
        <div style={{ maxWidth: 125 }}>
          <Progress
            size="small"
            percent={getOrderProgress(order)}
            status={
              order.status === 'failed'
                ? 'exception'
                : order.status === 'succeeded'
                  ? 'success'
                  : order.status === 'running'
                    ? 'active'
                    : 'normal'
            }
          />
        </div>
      ),
    },
    {
      title: '入队于 · 北京时间',
      width: 158,
      render: (_, order) => (
        <span className="fw-caption">
          {order.approval ? queueTime.format(new Date(order.approval.at)) : '—'}
        </span>
      ),
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 108,
      render: (_, order) => [
        <Button
          key="detail"
          type="link"
          size="small"
          onClick={() => onOpen(order)}
        >
          查看执行
        </Button>,
      ],
    },
  ];
  const metrics = [
    {
      label: '等待下发',
      count: matchingOrders.filter((o) => o.status === 'queued').length,
      icon: <ClockCircleOutlined />,
      filter: 'queued' as const,
      note: '逐单开始 · 同目标互斥',
    },
    {
      label: '执行中',
      count: matchingOrders.filter((o) => o.status === 'running').length,
      icon: <LoadingOutlined />,
      filter: 'running' as const,
      note: '预检、配置与回读验证',
    },
    {
      label: '待处理',
      count: matchingOrders.filter((o) =>
        ['failed', 'unknown'].includes(o.status),
      ).length,
      icon: <WarningOutlined />,
      filter: 'attention' as const,
      note: '明确失败或结果待核对',
    },
    {
      label: '已结束',
      count: matchingOrders.filter((o) =>
        ['succeeded', 'cancelled'].includes(o.status),
      ).length,
      icon: <CheckCircleOutlined />,
      filter: 'finished' as const,
      note: '验证完成或已撤销',
    },
  ];
  return (
    <>
      <div className="firemon-deployment-metrics">
        {metrics.map((metric) => (
          <button
            type="button"
            className="firemon-deployment-metric"
            key={metric.label}
            aria-label={`筛选${metric.label}的下发工单`}
            aria-pressed={filter === metric.filter}
            onClick={() => onFilter(metric.filter)}
          >
            <div className="firemon-deployment-metric-label">
              {metric.icon}
              {metric.label}
            </div>
            <div className="firemon-deployment-metric-value">
              {metric.count}
            </div>
            <div className="firemon-deployment-metric-note">{metric.note}</div>
          </button>
        ))}
      </div>
      <Card variant="borderless">
        <Tabs
          activeKey={filter}
          onChange={(key) => onFilter(key as QueueFilter)}
          items={[
            { key: 'all', label: `全部工单 ${matchingOrders.length}` },
            { key: 'queued', label: '等待下发' },
            { key: 'running', label: '执行中' },
            { key: 'attention', label: '需处理' },
            { key: 'finished', label: '已结束' },
          ]}
        />
        <div className="firemon-deployment-toolbar">
          <div className="firemon-deployment-filters">
            <Input.Search
              className="firemon-deployment-search"
              aria-label="搜索下发工单"
              placeholder="工单号、需求名称或防火墙"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onSearch={onSearch}
              allowClear
            />
            {canViewAll ? (
              <Checkbox
                aria-label="只看我的工单"
                checked={onlyMine}
                onChange={(event) => onOnlyMineChange(event.target.checked)}
              >
                只看我的工单
              </Checkbox>
            ) : (
              <Tag>仅显示本人创建的工单</Tag>
            )}
          </div>
          <Space size={6} className="fw-caption">
            <SafetyCertificateOutlined />
            <span>每张工单独立确认、排队与执行</span>
          </Space>
        </div>
        <ProTable<ChangeOrder>
          columns={columns}
          rowKey="id"
          dataSource={visible}
          headerTitle="下发工单"
          search={false}
          options={false}
          cardProps={false}
          scroll={{ x: 1180 }}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          locale={{
            emptyText: (
              <Empty
                description={
                  orders.length
                    ? '没有匹配的工单'
                    : '确认申请后，工单将进入这里'
                }
              >
                {!orders.length && onCreate && (
                  <Button type="primary" onClick={onCreate}>
                    前往策略设计
                  </Button>
                )}
              </Empty>
            ),
          }}
        />
        <div className="firemon-deployment-table-note">
          <FileProtectOutlined />
          计数随申请人与搜索范围变化。每行对应一张完整工单，详情仅包含该工单的任务、执行记录和结果。
        </div>
      </Card>
    </>
  );
}
