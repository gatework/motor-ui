import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Input, Table, Tooltip, theme } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { ReactNode } from 'react';
import { trafficRowToTsv } from '@/services/motor/firemon/traffic-batch-input';
import {
  TRAFFIC_LIMITS,
  type TrafficDraftRow,
  type TrafficField,
  type TrafficValidation,
} from '@/services/motor/firemon/traffic-batch-types';
import CopyAction from '../../components/CopyAction';
import TrafficServiceEditor from './TrafficServiceEditor';

type Props = {
  rows: TrafficDraftRow[];
  validation: Map<string, TrafficValidation>;
  disabled?: boolean;
  onChange: (id: string, changes: Partial<TrafficDraftRow>) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  actions?: ReactNode;
};

function FieldErrors({
  validation,
  field,
  id,
}: {
  validation?: TrafficValidation;
  field: TrafficField;
  id: string;
}) {
  const { token } = theme.useToken();
  const issues =
    validation?.errors.filter((issue) => issue.field === field) ?? [];
  if (!issues.length) return null;
  return (
    <div
      id={id}
      className="fw-traffic-field-errors"
      role="status"
      style={{ color: token.colorError }}
    >
      {issues.map((issue) => (
        <div key={`${issue.code}-${issue.token ?? issue.message}`}>
          {issue.token && <code>{issue.token} · </code>}
          {issue.message}
        </div>
      ))}
    </div>
  );
}

export default function TrafficDraftTable({
  rows,
  validation,
  disabled,
  onChange,
  onAdd,
  onDelete,
  actions,
}: Props) {
  const addressColumn = (
    field: 'source' | 'destination',
  ): ColumnsType<TrafficDraftRow>[number] => ({
    title: field === 'source' ? '源 IP' : '目的 IP',
    key: field,
    width: 226,
    render: (_, row, index) => {
      const label = field === 'source' ? '源 IP' : '目的 IP';
      const invalid = validation
        .get(row.id)
        ?.errors.some((issue) => issue.field === field);
      const errorId = `traffic-${row.id}-${field}-error`;
      return (
        <div className="fw-traffic-input-cell fw-copy-host">
          <Input.TextArea
            value={row[field]}
            disabled={disabled}
            aria-label={`第 ${index + 1} 行${label}`}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
            status={invalid ? 'error' : undefined}
            autoSize={{ minRows: 2, maxRows: 5 }}
            style={{ paddingInlineEnd: 34 }}
            maxLength={TRAFFIC_LIMITS.fieldCharacters}
            placeholder={
              field === 'source'
                ? '10.64.20.10\n或 10.64.20.0/24'
                : '10.64.30.10\n多个地址用逗号或换行分隔'
            }
            onChange={(event) =>
              onChange(row.id, { [field]: event.target.value })
            }
          />
          <CopyAction
            text={row[field]}
            label={`复制第 ${index + 1} 行${label}`}
            tooltip={`复制${label}`}
            className="fw-traffic-cell-copy"
            disabled={disabled || !row[field].trim()}
          />
          <FieldErrors
            validation={validation.get(row.id)}
            field={field}
            id={errorId}
          />
        </div>
      );
    },
  });
  const columns: ColumnsType<TrafficDraftRow> = [
    {
      title: '#',
      width: 44,
      key: 'number',
      render: (_, row, index) => (
        <span
          className="fw-traffic-row-number"
          title={validation
            .get(row.id)
            ?.errors.filter((item) => item.field === 'row')
            .map((item) => item.message)
            .join('；')}
        >
          {index + 1}
        </span>
      ),
    },
    addressColumn('source'),
    addressColumn('destination'),
    {
      title: '服务',
      key: 'service',
      width: 344,
      render: (_, row, index) => {
        const invalid = validation
          .get(row.id)
          ?.errors.some(
            (issue) => issue.field === 'ports' || issue.field === 'protocol',
          );
        const errorId = `traffic-${row.id}-ports-error`;
        return (
          <div className="fw-traffic-service-cell fw-copy-host">
            <TrafficServiceEditor
              value={{ protocol: row.protocol, ports: row.ports }}
              rowNumber={index + 1}
              disabled={disabled}
              invalid={invalid}
              errorId={errorId}
              onChange={(value) => onChange(row.id, value)}
            />
            <FieldErrors
              validation={validation.get(row.id)}
              field="ports"
              id={errorId}
            />
            <FieldErrors
              validation={validation.get(row.id)}
              field="protocol"
              id={`${errorId}-protocol`}
            />
          </div>
        );
      },
    },
    {
      title: '接口描述',
      key: 'remark',
      width: 180,
      render: (_, row, index) => (
        <div className="fw-traffic-input-cell fw-copy-host">
          <Input.TextArea
            aria-label={`第 ${index + 1} 行接口描述`}
            value={row.remark ?? ''}
            disabled={disabled}
            placeholder="选填"
            autoSize={{ minRows: 2, maxRows: 4 }}
            maxLength={TRAFFIC_LIMITS.remarkCharacters}
            style={{ paddingInlineEnd: 32 }}
            onChange={(event) =>
              onChange(row.id, { remark: event.target.value })
            }
          />
          <CopyAction
            text={row.remark ?? ''}
            label={`复制第 ${index + 1} 行接口描述`}
            tooltip="复制描述"
            className="fw-traffic-cell-copy"
            disabled={disabled || !row.remark?.trim()}
          />
          <FieldErrors
            validation={validation.get(row.id)}
            field="remark"
            id={`traffic-${row.id}-remark-error`}
          />
        </div>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 72,
      render: (_, row, index) => (
        <div className="fw-traffic-row-actions fw-copy-host">
          <CopyAction
            text={trafficRowToTsv(row)}
            label={`复制第 ${index + 1} 行到剪贴板`}
            tooltip="复制整行"
            disabled={disabled}
          />
          <Tooltip title="删除此行" trigger={['hover', 'focus']}>
            <Button
              type="text"
              size="small"
              icon={<DeleteOutlined aria-hidden />}
              aria-label={`删除第 ${index + 1} 行`}
              disabled={disabled}
              onClick={() => onDelete(row.id)}
            />
          </Tooltip>
        </div>
      ),
    },
  ];
  return (
    <div className="fw-traffic-editor">
      <Table<TrafficDraftRow>
        rowKey="id"
        aria-label="批量流量录入表"
        columns={columns}
        dataSource={rows}
        pagination={false}
        size="middle"
        scroll={{ x: 1092 }}
        tableLayout="fixed"
        onRow={() => ({ className: 'fw-traffic-draft-row fw-copy-host' })}
      />
      <div className="fw-traffic-editor-foot">
        <Button
          type="dashed"
          icon={<PlusOutlined aria-hidden />}
          disabled={disabled || rows.length >= TRAFFIC_LIMITS.rows}
          onClick={onAdd}
        >
          增加一行
        </Button>
        <span className="fw-caption fw-traffic-row-count">
          {rows.length} / {TRAFFIC_LIMITS.rows} 条需求
        </span>
        {actions}
      </div>
    </div>
  );
}
