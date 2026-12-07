import { DeleteOutlined } from '@ant-design/icons';
import {
  type ActionType,
  PageContainer,
  type ProColumns,
  ProTable,
} from '@ant-design/pro-components';
import { useAccess, useLocation } from '@umijs/max';
import { Button, Space, Tag, Typography } from 'antd';
import type { Dayjs } from 'dayjs';
import { useRef, useState } from 'react';
import {
  auditTimeToRfc3339,
  formatAuditTime,
  getOperationName,
  listOperations,
  type OperationLog,
} from '@/services/motor/audit';
import AuditCleanupModal from '../components/AuditCleanupModal';
import { OperationDetailDrawer } from '../components/AuditDetailDrawer';
import AuditWorkspace, { useAuditSearch } from '../components/AuditWorkspace';

interface SearchParams {
  username?: string;
  clientIp?: string;
  timeRange?: [Dayjs, Dayjs];
  current?: number;
  pageSize?: number;
}
export default function OperationLogsPage() {
  const access = useAccess();
  const location = useLocation();
  const auditSearch = useAuditSearch();
  const actionRef = useRef<ActionType>(null);
  const [detail, setDetail] = useState<OperationLog>();
  const [cleanupOpen, setCleanupOpen] = useState(
    () =>
      access.canAuditRemove &&
      new URLSearchParams(location.search).get('panel') === 'cleanup',
  );
  const detailInitialized = useRef(false);
  const columns: ProColumns<OperationLog>[] = [
    {
      title: '操作人',
      dataIndex: 'username',
      width: 110,
      fieldProps: { placeholder: '请输入用户名', allowClear: true },
      order: 3,
      render: (_, row) => (
        <Typography.Text>{row.username || '—'}</Typography.Text>
      ),
    },
    {
      title: '来源 IP',
      dataIndex: 'clientIp',
      width: 130,
      fieldProps: { placeholder: '请输入完整 IP', allowClear: true },
      order: 2,
    },
    {
      title: '时间范围',
      dataIndex: 'timeRange',
      valueType: 'dateTimeRange',
      hideInTable: true,
      order: 1,
      colSize: 2,
      fieldProps: {
        placeholder: ['开始时间', '结束时间'],
        format: 'YYYY-MM-DD HH:mm',
      },
    },
    {
      title: '操作时间',
      dataIndex: 'createdAt',
      search: false,
      width: 170,
      render: (_, row) => formatAuditTime(row.createdAt),
    },
    {
      title: '操作内容',
      dataIndex: 'path',
      search: false,
      width: 320,
      render: (_, row) => (
        <Space orientation="vertical" size={2}>
          <Typography.Text>{getOperationName(row)}</Typography.Text>
          <Space size={8} style={{ fontSize: 12, lineHeight: '16px' }}>
            <Typography.Text
              type="secondary"
              style={{
                fontSize: 12,
                fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
              }}
            >
              {row.method}
            </Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {row.path}
            </Typography.Text>
          </Space>
        </Space>
      ),
    },
    {
      title: 'HTTP 状态',
      dataIndex: 'status',
      search: false,
      width: 100,
      render: (_, row) => (
        <Tag color={row.status < 400 ? 'success' : 'error'}>{row.status}</Tag>
      ),
    },
    {
      title: '耗时',
      dataIndex: 'durationMs',
      search: false,
      width: 86,
      renderText: (value: number) => `${value} ms`,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 70,
      fixed: 'right',
      render: (_, row) => (
        <Button type="link" size="small" onClick={() => setDetail(row)}>
          详情
        </Button>
      ),
    },
  ];
  return (
    <PageContainer
      title="操作日志"
      content="追踪关键写入操作，定位请求结果与访问来源。"
    >
      <AuditWorkspace mode="operations" />
      <ProTable<OperationLog, SearchParams>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        columnsState={{
          defaultValue: {
            username: { order: 1 },
            createdAt: { order: 0 },
            path: { order: 2 },
            status: { order: 3 },
            durationMs: { order: 4 },
            clientIp: { order: 5 },
          },
        }}
        headerTitle="操作记录"
        tooltip="仅记录已认证用户的写入请求，按记录时间倒序排列。"
        form={{
          name: 'motor-audit-operations-search',
          dateFormatter: false,
          initialValues: auditSearch.initialValues,
        }}
        onSubmit={auditSearch.onSubmit}
        onReset={auditSearch.onReset}
        search={{
          labelWidth: 72,
          defaultCollapsed: false,
          span: { xs: 24, sm: 12, md: 8, lg: 8, xl: 8, xxl: 8 },
        }}
        pagination={{
          defaultPageSize: 20,
          showSizeChanger: true,
          pageSizeOptions: ['20', '50', '100', '200'],
          showTotal: (total) => `共 ${total} 条`,
        }}
        scroll={{ x: 1030 }}
        toolBarRender={() =>
          access.canAuditRemove
            ? [
                <Button
                  key="cleanup"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => setCleanupOpen(true)}
                >
                  清理历史日志
                </Button>,
              ]
            : []
        }
        request={async (params) => {
          const result = await listOperations({
            pageIndex: params.current,
            pageSize: params.pageSize,
            username: params.username,
            clientIp: params.clientIp,
            from: auditTimeToRfc3339(params.timeRange?.[0]),
            to: auditTimeToRfc3339(params.timeRange?.[1]),
          });
          if (!detailInitialized.current) {
            detailInitialized.current = true;
            if (new URLSearchParams(location.search).get('panel') === 'detail')
              setDetail(result.list[0]);
          }
          return { data: result.list, total: result.count, success: true };
        }}
      />
      <Typography.Paragraph
        type="secondary"
        style={{ fontSize: 12, marginTop: 16 }}
      >
        时间显示为亚洲 /
        上海（UTC+08:00）。时间范围包含开始时刻，不包含结束时刻。
      </Typography.Paragraph>
      <OperationDetailDrawer
        row={detail}
        onClose={() => setDetail(undefined)}
      />
      {access.canAuditRemove && (
        <AuditCleanupModal
          open={cleanupOpen}
          onOpenChange={setCleanupOpen}
          onSuccess={() => void actionRef.current?.reload()}
        />
      )}
    </PageContainer>
  );
}
