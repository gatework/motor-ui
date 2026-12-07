import { Alert, Modal, Radio, Space, Table, Tag, Typography } from 'antd';
import { trafficServiceInput } from '@/services/motor/firemon/traffic-batch-input';
import { TRAFFIC_LIMITS } from '@/services/motor/firemon/traffic-batch-types';
import type { importTrafficWorkbook } from '@/services/motor/firemon/traffic-workbook';

export type TrafficImportPreviewData = Awaited<
  ReturnType<typeof importTrafficWorkbook>
>;
export type TrafficImportMode = 'append' | 'replace';

type Props = {
  preview?: TrafficImportPreviewData;
  mode: TrafficImportMode;
  existingCount: number;
  onModeChange: (mode: TrafficImportMode) => void;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function TrafficImportPreview({
  preview,
  mode,
  existingCount,
  onModeChange,
  onCancel,
  onConfirm,
}: Props) {
  const nextCount =
    (preview?.rows.length ?? 0) + (mode === 'append' ? existingCount : 0);
  const exceedsLimit = nextCount > TRAFFIC_LIMITS.rows;
  return (
    <Modal
      title="确认导入流量需求"
      open={Boolean(preview)}
      onCancel={onCancel}
      onOk={onConfirm}
      okText="确认导入"
      cancelText="保留现有草稿"
      okButtonProps={{ disabled: !preview?.canImport || exceedsLimit }}
      width={1040}
      destroyOnHidden
      className="fw-traffic-import"
    >
      {preview && (
        <>
          <div className="fw-traffic-import-heading">
            <div>
              <Typography.Text strong>{preview.filename}</Typography.Text>
              <div className="fw-caption">
                预览确认前，现有草稿与查询结果均保留
              </div>
            </div>
            <Space>
              <Tag>{preview.rows.length} 行需求</Tag>
              <Tag color={preview.errors.length ? 'error' : 'success'}>
                {preview.errors.length
                  ? `${preview.errors.length} 处错误`
                  : '校验通过'}
              </Tag>
            </Space>
          </div>
          <Radio.Group
            aria-label="导入方式"
            value={mode}
            onChange={(event) =>
              onModeChange(event.target.value as TrafficImportMode)
            }
            optionType="button"
            buttonStyle="solid"
            options={[
              { value: 'append', label: '追加到现有草稿' },
              { value: 'replace', label: '替换现有草稿' },
            ]}
          />
          <Typography.Paragraph
            type="secondary"
            className="fw-traffic-import-impact"
          >
            {mode === 'replace'
              ? `确认后以文件中的 ${preview.rows.length} 行替换现有 ${existingCount} 行。`
              : `确认后共 ${nextCount} 行，现有内容保持不变。`}
          </Typography.Paragraph>
          {exceedsLimit && (
            <Alert
              type="error"
              showIcon
              title={`确认后将超过 ${TRAFFIC_LIMITS.rows} 行上限，请拆分文件或选择替换。`}
            />
          )}
          {preview.errors.length > 0 && (
            <>
              <Alert
                type="error"
                showIcon
                title="请修正文件后重新导入"
                description="整批文件暂不导入，避免遗漏错误行。Excel 行号包含标题行。"
              />
              <Table
                aria-label="导入错误明细"
                rowKey={(item) =>
                  `${item.excelRow}-${item.column}-${item.code}-${item.message}`
                }
                size="small"
                dataSource={preview.errors}
                pagination={{
                  pageSize: 5,
                  hideOnSinglePage: true,
                  showSizeChanger: false,
                }}
                columns={[
                  { title: 'Excel 行', dataIndex: 'excelRow', width: 90 },
                  { title: '字段', dataIndex: 'column', width: 120 },
                  { title: '问题', dataIndex: 'message' },
                ]}
              />
            </>
          )}
          {preview.warnings.length > 0 && (
            <Alert
              type="warning"
              showIcon
              title="导入提示"
              description={preview.warnings.map((warning) => (
                <div
                  key={
                    typeof warning === 'string'
                      ? warning
                      : JSON.stringify(warning)
                  }
                >
                  {typeof warning === 'string'
                    ? warning
                    : JSON.stringify(warning)}
                </div>
              ))}
            />
          )}
          <Table
            aria-label="待导入需求预览"
            className="fw-traffic-import-table"
            rowKey={(item) => `${item.excelRow}-${item.row.id}`}
            dataSource={preview.entries}
            size="small"
            tableLayout="fixed"
            scroll={{ x: 960, y: 300 }}
            pagination={{
              pageSize: 8,
              showSizeChanger: false,
              hideOnSinglePage: true,
            }}
            columns={[
              { title: 'Excel 行', dataIndex: 'excelRow', width: 80 },
              {
                title: '源 IP',
                key: 'source',
                width: 195,
                render: (_, item) => (
                  <pre className="fw-traffic-import-value">
                    {item.row.source}
                  </pre>
                ),
              },
              {
                title: '目的 IP',
                key: 'destination',
                width: 195,
                render: (_, item) => (
                  <pre className="fw-traffic-import-value">
                    {item.row.destination}
                  </pre>
                ),
              },
              {
                title: '服务端口',
                key: 'ports',
                width: 250,
                render: (_, item) => (
                  <pre className="fw-traffic-import-value">
                    {trafficServiceInput(item.row)}
                  </pre>
                ),
              },
              {
                title: '接口描述',
                key: 'remark',
                render: (_, item) => (
                  <pre className="fw-traffic-import-value">
                    {item.row.remark || '—'}
                  </pre>
                ),
              },
            ]}
          />
        </>
      )}
    </Modal>
  );
}
