import { ArrowRightOutlined, ClusterOutlined } from '@ant-design/icons';
import {
  Card,
  Collapse,
  Descriptions,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ChangeOrder } from '@/services/motor/firemon/change-workflow';
import TrafficChangeEvidence from './TrafficChangeEvidence';

export function AccessIntent({
  source,
  destination,
  service,
  sourceZone,
  destinationZone,
}: {
  source: string;
  destination: string;
  service: string;
  sourceZone?: string;
  destinationZone?: string;
}) {
  return (
    <div className="fm-change-flow">
      <div className="fm-change-flow-cell">
        <span>源地址{sourceZone ? ` · ${sourceZone}` : ''}</span>
        <strong className="fw-code">{source}</strong>
      </div>
      <ArrowRightOutlined className="fm-change-flow-arrow" />
      <div className="fm-change-flow-cell">
        <span>目的地址{destinationZone ? ` · ${destinationZone}` : ''}</span>
        <strong className="fw-code">{destination}</strong>
      </div>
      <div className="fm-change-flow-cell">
        <span>服务协议 / 端口</span>
        <strong className="fw-code">{service}</strong>
      </div>
    </div>
  );
}

export function ChangeDiff({
  source,
  destination,
  service,
  ruleName,
}: {
  source: string;
  destination: string;
  service: string;
  ruleName?: string;
}) {
  return (
    <Table
      size="middle"
      rowKey="key"
      pagination={false}
      scroll={{ x: 620 }}
      dataSource={[
        {
          key: 'scope',
          subject: '允许范围',
          before: '由 DEFAULT-DENY 拒绝',
          after: `${source} → ${destination} · ${service}`,
        },
        {
          key: 'resources',
          subject: '策略与对象',
          before: '无本工单专属规则',
          after: ruleName
            ? `${ruleName}；新增源地址、目的地址与服务对象`
            : '新增 1 条允许规则及 3 个专属对象；提交时分配工单资源名',
        },
        {
          key: 'position',
          subject: '规则位置',
          before: '兜底规则 DEFAULT-DENY',
          after: '插入 DEFAULT-DENY 之前，保留其他规则相对顺序',
        },
        {
          key: 'logs',
          subject: '会话日志',
          before: '沿用既有规则配置',
          after: '新增规则开启会话结束日志',
        },
      ]}
      columns={[
        { title: '变更项', dataIndex: 'subject', width: 112 },
        { title: '变更前', dataIndex: 'before', width: 180 },
        {
          title: '本工单变更',
          dataIndex: 'after',
          render: (value: string) => <Typography.Text>{value}</Typography.Text>,
        },
      ]}
    />
  );
}

export default function ChangeEvidence({ order }: { order: ChangeOrder }) {
  return (
    <div className="fm-change-main">
      <Card title="申请范围" variant="borderless">
        {order.plan.traffic ? (
          <>
            <Space wrap style={{ marginBottom: 16 }}>
              <Tag color="blue">
                批量来源 · {order.plan.traffic.batchId.slice(0, 8)}
              </Tag>
              <Tag>本工单独立处理</Tag>
            </Space>
            <Table
              size="small"
              pagination={false}
              rowKey="key"
              dataSource={[
                { key: 'source', label: '源 IP', value: order.intent.source },
                {
                  key: 'destination',
                  label: '目的 IP',
                  value: order.intent.destination,
                },
                { key: 'service', label: '服务', value: order.intent.service },
              ]}
              columns={[
                { title: '字段', dataIndex: 'label', width: 92 },
                {
                  title: '完整请求值',
                  dataIndex: 'value',
                  render: (value: string) => (
                    <Typography.Paragraph
                      className="fw-code"
                      style={{ whiteSpace: 'pre-line', marginBottom: 0 }}
                      ellipsis={{
                        rows: 3,
                        expandable: true,
                        symbol: '展开全部',
                      }}
                    >
                      {value}
                    </Typography.Paragraph>
                  ),
                },
              ]}
            />
          </>
        ) : (
          <AccessIntent
            {...order.intent}
            sourceZone={order.plan.sourceZone}
            destinationZone={order.plan.destinationZone}
          />
        )}
        {order.intent.reason && (
          <Descriptions
            column={1}
            size="small"
            items={[
              {
                key: 'reason',
                label: '接口描述',
                children: order.intent.reason,
              },
            ]}
          />
        )}
      </Card>
      <Card
        title="目标与配置基线"
        variant="borderless"
        extra={<Tag color="blue">1 个逻辑防火墙</Tag>}
      >
        <Space size={12} style={{ marginBottom: 20 }} align="start">
          <ClusterOutlined
            style={{ fontSize: 24, color: 'var(--fw-primary)' }}
          />
          <div>
            <Typography.Text strong>{order.plan.deviceName}</Typography.Text>
            <div className="fw-caption">HA 主备 · {order.plan.context}</div>
          </div>
        </Space>
        <Descriptions
          size="small"
          column={2}
          items={[
            { key: 'member', label: '执行成员', children: order.plan.member },
            { key: 'peer', label: '同步检查', children: order.plan.haPeer },
            {
              key: 'snapshot',
              label: '基线快照',
              children: `#${order.plan.snapshotId}`,
            },
            {
              key: 'revision',
              label: '申请版本',
              children: `v${order.revision}`,
            },
          ]}
        />
        <div className="fm-change-footer-note">
          本工单对逻辑防火墙执行一次变更，并检查备用成员同步状态。
        </div>
      </Card>
      <Card
        title="变更差异"
        variant="borderless"
        extra={<Tag>{'Motor 变更证据'}</Tag>}
      >
        {order.plan.traffic ? (
          <TrafficChangeEvidence proposals={order.plan.traffic.proposals} />
        ) : (
          <ChangeDiff {...order.intent} ruleName={order.plan.ruleName} />
        )}
        <div className="fm-change-footer-note">
          本次审批绑定以上访问范围、目标、基线与命令版本；重新修改需求后需重新提交确认。
        </div>
      </Card>
      <Card variant="borderless" styles={{ body: { padding: 0 } }}>
        <Collapse
          ghost
          items={[
            {
              key: 'commands',
              label: '查看本工单命令与审阅摘要',
              extra: <Tag>{order.plan.commands.length} 条命令</Tag>,
              children: (
                <>
                  <Typography.Paragraph type="secondary">
                    审阅摘要：
                    <Typography.Text code>{order.plan.digest}</Typography.Text>
                  </Typography.Paragraph>
                  <pre className="fm-change-commands fw-code">
                    {order.plan.commands.join('\n')}
                  </pre>
                </>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
