import { ArrowRightOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  type ExceptionState,
  exceptionLabels,
  findingLabels,
  type RiskException,
  type RiskFinding,
} from '@/services/motor/firemon/risk-governance';
import { useFiremonVariables } from '../components/FiremonPage';
import {
  clockLabel,
  exceptionColor,
  FlowScope,
  statusColor,
  ValueLines,
} from './RiskPresentation';

export default function RiskFindingDrawer({
  detail,
  canManage,
  now,
  snapshotId,
  exceptions,
  currentState,
  onClose,
  onOpenPolicy,
  onCreateException,
}: {
  detail?: RiskFinding;
  canManage: boolean;
  now: string;
  snapshotId: number;
  exceptions: RiskException[];
  currentState: (exception: RiskException) => ExceptionState;
  onClose: () => void;
  onOpenPolicy: (id: number) => void;
  onCreateException: (id: string) => void;
}) {
  const variables = useFiremonVariables();
  return (
    <Drawer
      title="风险发现依据"
      open={Boolean(detail)}
      onClose={onClose}
      size={820}
      rootStyle={variables}
      extra={
        detail && (
          <Tag color={statusColor[detail.status]}>
            {findingLabels[detail.status]}
          </Tag>
        )
      }
      footer={
        detail && (
          <Space style={{ display: 'flex', justifyContent: 'space-between' }}>
            <Button
              icon={<ArrowRightOutlined />}
              disabled={!detail.policy.id}
              onClick={() => onOpenPolicy(detail.policy.id)}
            >
              查看完整策略
            </Button>
            <Button
              type="primary"
              disabled={
                !canManage ||
                detail.status === 'unknown' ||
                detail.status === 'excepted'
              }
              onClick={() => onCreateException(detail.id)}
            >
              为选定流量设置例外
            </Button>
          </Space>
        )
      }
    >
      {detail && (
        <>
          <Typography.Title level={4}>{detail.control.name}</Typography.Title>
          <Descriptions
            column={2}
            size="small"
            items={[
              {
                key: 'control',
                label: '检查依据',
                children: `${detail.control.id} · v${detail.control.version}`,
              },
              {
                key: 'time',
                label: '评审时间',
                children: `${clockLabel(now)} UTC+8`,
              },
              {
                key: 'policy',
                label: '策略',
                children: detail.policy.name,
                span: 2,
              },
              {
                key: 'zone',
                label: '区域',
                children: `${detail.policy.from} → ${detail.policy.to}`,
              },
              {
                key: 'snapshot',
                label: '证据基线',
                children: `快照 #${snapshotId}`,
              },
            ]}
          />
          <Card size="small" title="为什么发现" className="risk-evidence-card">
            <div className="risk-condition">
              <Tag>
                {detail.policy.from} → {detail.policy.to}
              </Tag>
              <span className="risk-condition-and">AND</span>
              <Tag>{detail.policy.action === 'allow' ? '允许' : '拒绝'}</Tag>
              <span className="risk-condition-and">AND</span>
              <Tag>
                {detail.control.kind === 'ports'
                  ? '服务与高危目录相交'
                  : '对象解析存在缺口'}
              </Tag>
            </div>
            <Typography.Paragraph style={{ margin: '12px 0 0' }}>
              {detail.control.rationale}
            </Typography.Paragraph>
          </Card>
          {!!detail.evidence?.raw.length && (
            <Card
              size="small"
              className="risk-evidence-card"
              title="原始命中范围 · 保留证据"
            >
              <FlowScope spaces={detail.evidence.raw} />
            </Card>
          )}
          {detail.status === 'partial' && (
            <Alert
              style={{ marginTop: 20 }}
              showIcon
              type="warning"
              title="部分流量已获批，剩余风险继续显示"
              description="例外只作用于匹配的源、目的、协议和端口交集，不隐藏整条策略。"
            />
          )}
          {!!detail.evidence?.remaining.length && (
            <Card
              size="small"
              className="risk-evidence-card"
              title="当前仍需处理的范围"
            >
              <FlowScope spaces={detail.evidence.remaining} />
            </Card>
          )}
          {detail.status === 'excepted' && (
            <Alert
              style={{ marginTop: 20 }}
              showIcon
              type="success"
              title="当前命中范围已被有效例外覆盖"
              description="原始风险事实保留；例外到期、撤销或需复核时重新参与发现。"
            />
          )}
          {detail.reasons.length > 0 && (
            <Card
              size="small"
              title="需要补充的解析依据"
              className="risk-evidence-card"
            >
              <ValueLines values={detail.reasons} />
              <Typography.Paragraph
                type="secondary"
                style={{ margin: '14px 0 0' }}
              >
                未知范围不能通过配置例外变成已证明安全。
              </Typography.Paragraph>
            </Card>
          )}
          {exceptions.some(
            (item) =>
              item.controlId === detail.control.id &&
              item.policyFingerprint === detail.policy.fingerprint,
          ) && (
            <Card
              size="small"
              title="相关例外与状态"
              className="risk-evidence-card"
            >
              <Table<RiskException>
                rowKey="id"
                size="small"
                pagination={false}
                dataSource={exceptions.filter(
                  (item) =>
                    item.controlId === detail.control.id &&
                    item.policyFingerprint === detail.policy.fingerprint,
                )}
                columns={[
                  { title: '例外', dataIndex: 'title' },
                  {
                    title: '服务',
                    render: (_, item) => <ValueLines values={item.services} />,
                  },
                  {
                    title: '状态',
                    render: (_, item) => (
                      <Tag color={exceptionColor[currentState(item)]}>
                        {exceptionLabels[currentState(item)]}
                      </Tag>
                    ),
                  },
                  {
                    title: '到期时间',
                    render: (_, item) => clockLabel(item.endsAt),
                  },
                ]}
              />
            </Card>
          )}
        </>
      )}
    </Drawer>
  );
}
