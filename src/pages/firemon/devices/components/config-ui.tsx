import { DownloadOutlined } from '@ant-design/icons';
import { App, Button, Empty, Table, Tag, Tooltip, Typography } from 'antd';
import { useState } from 'react';
import type { ConfigParseReport } from '@/services/motor/firemon/device-config-parser';
import CopyAction from '../../components/CopyAction';

export function configTime(value?: string) {
  return value
    ? new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
        .format(new Date(value))
        .replaceAll('/', '-')
    : '—';
}
export const revisionLabel = (number: number) =>
  `R${String(number).padStart(3, '0')}`;
export const parserLabels = {
  ready: '解析通过',
  partial: '部分解析',
  failed: '未完成解析',
};
export const entityLabels = {
  address: '地址',
  'address-group': '地址组',
  service: '服务',
  'service-group': '服务组',
  zone: '区域',
  rule: '策略',
};

export function downloadConfigText(
  text: string,
  filename: string,
  type = 'text/plain;charset=utf-8',
) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export function ConfigTextActions({
  text,
  filename,
  label = '当前配置',
}: {
  text: string;
  filename: string;
  label?: string;
}) {
  const { message } = App.useApp();
  return (
    <div className="dc-text-actions">
      <CopyAction text={text} label={`复制${label}（脱敏）`} size="middle" />
      <Tooltip title={`下载${label}（脱敏）`} trigger={['hover', 'focus']}>
        <Button
          type="text"
          icon={<DownloadOutlined />}
          aria-label={`下载${label}（脱敏）`}
          onClick={() => {
            try {
              downloadConfigText(text, filename);
              message.success('已发起脱敏配置下载');
            } catch {
              message.error('下载未完成，请重试');
            }
          }}
        />
      </Tooltip>
    </div>
  );
}

export function ConfigTextView({
  text,
  label = '配置原文（脱敏）',
}: {
  text: string;
  label?: string;
}) {
  const [limit, setLimit] = useState(150);
  const lines = text
    .split('\n')
    .map((value, index) => ({ number: index + 1, value }));
  return (
    <>
      <section className="dc-code" aria-label={label}>
        {lines.slice(0, limit).map((line) => (
          <div className="dc-code-line" key={line.number}>
            <span className="dc-line-number" aria-hidden="true">
              {line.number}
            </span>
            <code>{line.value || ' '}</code>
          </div>
        ))}
      </section>
      {lines.length > limit && (
        <Button
          type="link"
          onClick={() => setLimit((current) => current + 150)}
        >
          继续展示原文（已展示 {limit} / {lines.length} 行）
        </Button>
      )}
    </>
  );
}

export function ParseReportSummary({ report }: { report: ConfigParseReport }) {
  return (
    <section className="dc-parse-summary" aria-label="解析结果摘要">
      <span>
        <strong>{report.serverObjectCount ?? report.entities.length}</strong>{' '}
        个已识别对象
      </span>
      <span>
        <strong>{report.recognized}</strong> 行可比较
      </span>
      <span
        className={
          report.unsupported || report.invalid ? 'dc-warning-text' : ''
        }
      >
        <strong>{report.unsupported + report.invalid}</strong> 行待处理
      </span>
      {report.redacted > 0 && (
        <span>
          <strong>{report.redacted}</strong> 行已脱敏
        </span>
      )}
    </section>
  );
}
export function ParseIssues({ report }: { report: ConfigParseReport }) {
  const rows = report.lines.filter((line) =>
    ['unsupported', 'invalid', 'redacted'].includes(line.status),
  );
  if (!rows.length)
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="当前限定语法范围内未发现待处理行"
      />
    );
  return (
    <Table
      rowKey="number"
      size="small"
      dataSource={rows}
      pagination={{
        pageSize: 6,
        showSizeChanger: false,
        hideOnSinglePage: true,
      }}
      scroll={{ x: 620 }}
      columns={[
        { title: '行', dataIndex: 'number', width: 56 },
        {
          title: '状态',
          dataIndex: 'status',
          width: 92,
          render: (status: string) => (
            <Tag
              color={
                status === 'invalid'
                  ? 'error'
                  : status === 'unsupported'
                    ? 'warning'
                    : 'default'
              }
            >
              {status === 'invalid'
                ? '错误'
                : status === 'unsupported'
                  ? '未支持'
                  : '已脱敏'}
            </Tag>
          ),
        },
        {
          title: '配置 / 原因',
          render: (_, row) => (
            <>
              <code className="dc-wrap-code">{row.text}</code>
              <Typography.Paragraph
                type="secondary"
                style={{ marginBottom: 0, fontSize: 12 }}
              >
                {row.reason}
              </Typography.Paragraph>
            </>
          ),
        },
      ]}
    />
  );
}
