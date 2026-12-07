import { DeleteOutlined } from '@ant-design/icons';
import {
  type ActionType,
  PageContainer,
  type ProColumns,
  ProTable,
} from '@ant-design/pro-components';
import { useAccess, useLocation } from '@umijs/max';
import { Button, Tag, Typography } from 'antd';
import type { Dayjs } from 'dayjs';
import { useRef, useState } from 'react';
import {
  auditTimeToRfc3339,
  formatAuditTime,
  getLoginReason,
  getLoginResult,
  type LoginLog,
  listLogins,
} from '@/services/motor/audit';
import AuditCleanupModal from '../components/AuditCleanupModal';
import { LoginDetailDrawer } from '../components/AuditDetailDrawer';
import AuditWorkspace, { useAuditSearch } from '../components/AuditWorkspace';

interface SearchParams {
  username?: string;
  clientIp?: string;
  timeRange?: [Dayjs, Dayjs];
  current?: number;
  pageSize?: number;
}
export default function LoginLogsPage() {
  const access = useAccess();
  const location = useLocation();
  const auditSearch = useAuditSearch();
  const actionRef = useRef<ActionType>(null);
  const [detail, setDetail] = useState<LoginLog>();
  const [cleanupOpen, setCleanupOpen] = useState(
    () =>
      access.canAuditRemove &&
      new URLSearchParams(location.search).get('panel') === 'cleanup',
  );
  const detailInitialized = useRef(false);
  const columns: ProColumns<LoginLog>[] = [
    {
      title: '用户名',
      dataIndex: 'username',
      width: 130,
      order: 3,
      fieldProps: { placeholder: '请输入用户名', allowClear: true },
    },
    {
      title: '来源 IP',
      dataIndex: 'clientIp',
      width: 140,
      order: 2,
      fieldProps: { placeholder: '请输入完整 IP', allowClear: true },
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
      title: '登录时间',
      dataIndex: 'createdAt',
      search: false,
      width: 180,
      render: (_, row) => formatAuditTime(row.createdAt),
    },
    {
      title: '认证结果',
      dataIndex: 'success',
      search: false,
      width: 130,
      render: (_, row) => {
        const result = getLoginResult(row);
        return <Tag color={result.color}>{result.label}</Tag>;
      },
    },
    {
      title: '结果说明',
      dataIndex: 'reason',
      search: false,
      width: 220,
      render: (_, row) => (
        <Typography.Text
          type={row.reason === 'mfa_required' ? undefined : 'secondary'}
        >
          {getLoginReason(row)}
        </Typography.Text>
      ),
    },
    {
      title: '访问终端',
      dataIndex: 'userAgent',
      search: false,
      width: 160,
      render: (_, row) =>
        row.userAgent.includes('Edg/')
          ? 'Edge / Windows'
          : row.userAgent.includes('Version/')
            ? 'Safari / macOS'
            : row.userAgent.includes('Macintosh')
              ? 'Chrome / macOS'
              : 'Chrome / Windows',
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
      title="登录日志"
      content="查看账号认证记录，识别登录失败与待完成的二次验证。"
    >
      <AuditWorkspace mode="logins" />
      <ProTable<LoginLog, SearchParams>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        columnsState={{
          defaultValue: {
            createdAt: { order: 0 },
            username: { order: 1 },
            success: { order: 2 },
            reason: { order: 3 },
            clientIp: { order: 4 },
            userAgent: { order: 5 },
          },
        }}
        headerTitle="登录记录"
        tooltip="待二次验证表示密码阶段通过，尚不能判定用户已经登录。"
        form={{
          name: 'motor-audit-logins-search',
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
          const result = await listLogins({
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
        时间显示为亚洲 / 上海（UTC+08:00）。MFA 待验证记录不代表最终登录成功。
      </Typography.Paragraph>
      <LoginDetailDrawer row={detail} onClose={() => setDetail(undefined)} />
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
