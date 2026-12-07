import { Card, Space, Table, Tag, Typography } from 'antd';
import type { TrafficProposal } from '@/services/motor/firemon/traffic-batch-types';

const labels = { source: '源地址', destination: '目的地址', service: '服务' };
function Values({
  values,
  kind,
}: {
  values: string[];
  kind?: 'added' | 'removed';
}) {
  if (!values.length)
    return <Typography.Text type="secondary">—</Typography.Text>;
  return (
    <Space size={[4, 6]} wrap>
      {values.map((value) => (
        <Tag
          key={value}
          color={
            kind === 'added' ? 'green' : kind === 'removed' ? 'red' : undefined
          }
        >
          <span className="fw-code">
            {kind === 'added' ? '+ ' : kind === 'removed' ? '− ' : ''}
            {value}
          </span>
        </Tag>
      ))}
    </Space>
  );
}
export default function TrafficChangeEvidence({
  proposals,
}: {
  proposals: TrafficProposal[];
}) {
  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      {proposals.map((proposal) => (
        <Card
          key={proposal.id}
          size="small"
          title={
            <Space>
              <Tag color={proposal.kind === 'add' ? 'blue' : 'gold'}>
                {proposal.kind === 'add' ? '新增策略' : '修改策略'}
              </Tag>
              <span className="fw-code">{proposal.ruleName}</span>
            </Space>
          }
        >
          <Typography.Paragraph type="secondary">
            {proposal.reason}
          </Typography.Paragraph>
          <Table
            size="small"
            rowKey="field"
            pagination={false}
            scroll={{ x: 640 }}
            dataSource={proposal.diff}
            columns={[
              {
                title: '字段',
                dataIndex: 'field',
                width: 86,
                render: (field: keyof typeof labels) => labels[field],
              },
              {
                title: '保留',
                dataIndex: 'retained',
                render: (value: string[]) => <Values values={value} />,
              },
              {
                title: '新增',
                dataIndex: 'added',
                render: (value: string[]) => (
                  <Values values={value} kind="added" />
                ),
              },
              {
                title: '移除',
                dataIndex: 'removed',
                render: (value: string[]) => (
                  <Values values={value} kind="removed" />
                ),
              },
            ]}
          />
          <Typography.Paragraph
            type="secondary"
            style={{ marginTop: 12, marginBottom: 0 }}
          >
            {proposal.conditions.sourceZone} →{' '}
            {proposal.conditions.destinationZone} · 应用{' '}
            {proposal.conditions.application} ·{' '}
            {proposal.uncoveredCombinations.length} 个精确变更切片
            {proposal.kind === 'add'
              ? ` · 插入 ${proposal.insertBeforeRuleName ?? '待核实位置'} 之前`
              : ' · 保留原规则位置'}
          </Typography.Paragraph>
        </Card>
      ))}
    </Space>
  );
}
