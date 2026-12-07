import { Button, Table, Typography } from 'antd';
import { useState } from 'react';
import { servicesIn } from '@/services/motor/firemon/governance-api';
import type {
  ExceptionState,
  RiskFinding,
  RiskSpace,
} from '@/services/motor/firemon/risk-governance';
import { localTime } from './RiskEditors';

export const statusColor: Record<RiskFinding['status'], string> = {
  open: 'error',
  partial: 'warning',
  excepted: 'success',
  unknown: 'default',
};
export const exceptionColor: Record<ExceptionState, string> = {
  active: 'success',
  scheduled: 'processing',
  expired: 'default',
  revoked: 'default',
  review: 'warning',
};
export const clockLabel = (value: string) => localTime(value).replace('T', ' ');
export function ValueLines({
  values,
  limit = 3,
}: {
  values: string[];
  limit?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="risk-service-stack">
      {(expanded ? values : values.slice(0, limit)).map((value) => (
        <span key={value} className="risk-code">
          {value}
        </span>
      ))}
      {values.length > limit && (
        <Button
          type="link"
          size="small"
          style={{ padding: 0, height: 'auto' }}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '收起' : `展开全部 ${values.length} 项`}
        </Button>
      )}
      {!values.length && <Typography.Text type="secondary">—</Typography.Text>}
    </div>
  );
}

export function FlowScope({ spaces }: { spaces: RiskSpace[] }) {
  const [expanded, setExpanded] = useState(false);
  const rows = spaces.map((space) => ({
    key: JSON.stringify(space),
    source: space.src,
    destination: space.dst,
    services: servicesIn([space]),
  }));
  return (
    <>
      <Table
        size="small"
        rowKey="key"
        pagination={false}
        dataSource={expanded ? rows : rows.slice(0, 3)}
        columns={[
          {
            title: '源地址范围',
            dataIndex: 'source',
            render: (value) => <span className="risk-code">{value}</span>,
          },
          {
            title: '目的地址范围',
            dataIndex: 'destination',
            render: (value) => <span className="risk-code">{value}</span>,
          },
          {
            title: '协议 / 端口',
            key: 'services',
            render: (_, row) => <ValueLines values={row.services} />,
          },
        ]}
      />
      {rows.length > 3 && (
        <Button type="link" size="small" onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起组合' : `展开全部 ${rows.length} 个流量组合`}
        </Button>
      )}
      <Typography.Paragraph
        type="secondary"
        style={{ margin: '10px 0 0', fontSize: 12 }}
      >
        每行是一个独立流量组合；不同列不能跨行任意组合。
      </Typography.Paragraph>
    </>
  );
}
