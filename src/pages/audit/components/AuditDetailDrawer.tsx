import {
  AuditOutlined,
  ClockCircleOutlined,
  LoginOutlined,
} from '@ant-design/icons';
import { ProDescriptions } from '@ant-design/pro-components';
import {
  Alert,
  Avatar,
  Button,
  Card,
  Drawer,
  Flex,
  Space,
  Tag,
  Typography,
  theme,
} from 'antd';
import { createStyles } from 'antd-style';
import type { ReactNode } from 'react';
import {
  formatAuditTime,
  getLoginReason,
  getLoginResult,
  getOperationName,
  type LoginLog,
  type OperationLog,
} from '@/services/motor/audit';

const useStyles = createStyles(({ token }) => ({
  content: { display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 },
  identity: { display: 'flex', gap: 16, alignItems: 'center', minWidth: 0 },
  summary: { minWidth: 0 },
  heading: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '8px 12px',
    marginBottom: 8,
  },
  time: { color: token.colorTextSecondary, fontSize: 12 },
  value: {
    overflowWrap: 'anywhere',
    fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
    fontSize: 13,
  },
  evidence: {
    padding: '14px 16px',
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadius,
    background: token.colorFillQuaternary,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  label: { fontSize: 12, color: token.colorTextSecondary },
}));

function AuditDrawer({
  title,
  open,
  onClose,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { token } = theme.useToken();
  return (
    <Drawer
      title={title}
      size={680}
      open={open}
      onClose={onClose}
      destroyOnHidden
      styles={{
        wrapper: { maxWidth: '100vw' },
        body: { background: token.colorBgLayout, padding: 24 },
        footer: { padding: '16px 24px' },
      }}
      footer={
        <Flex justify="flex-end">
          <Button onClick={onClose}>关闭</Button>
        </Flex>
      }
    >
      {children}
    </Drawer>
  );
}

function EvidenceField({ label, value }: { label: string; value: string }) {
  const { styles } = useStyles();
  return (
    <div className={styles.evidence}>
      <span className={styles.label}>{label}</span>
      <Typography.Text
        className={styles.value}
        copyable={
          value ? { text: value, tooltips: [`复制${label}`, '已复制'] } : false
        }
      >
        {value || '—'}
      </Typography.Text>
    </div>
  );
}

export function OperationDetailDrawer({
  row,
  onClose,
}: {
  row?: OperationLog;
  onClose: () => void;
}) {
  const { styles } = useStyles();
  const { token } = theme.useToken();
  return (
    <AuditDrawer title="操作详情" open={Boolean(row)} onClose={onClose}>
      {row && (
        <div className={styles.content}>
          <Card>
            <div className={styles.identity}>
              <Avatar
                shape="square"
                size={48}
                icon={<AuditOutlined />}
                style={{
                  background: token.colorPrimaryBg,
                  color: token.colorPrimary,
                }}
              />
              <div className={styles.summary}>
                <div className={styles.heading}>
                  <Typography.Title level={4} style={{ margin: 0 }}>
                    {getOperationName(row)}
                  </Typography.Title>
                  <Tag color={row.status < 400 ? 'success' : 'error'}>
                    {row.status < 400 ? '操作成功' : '操作失败'}
                  </Tag>
                </div>
                <div className={styles.time}>
                  <ClockCircleOutlined /> {formatAuditTime(row.createdAt)} ·
                  北京时间
                </div>
              </div>
            </div>
          </Card>
          <Card title="操作信息">
            <ProDescriptions<OperationLog>
              column={{ xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2 }}
              layout="vertical"
              colon={false}
              size="small"
              dataSource={row}
              columns={[
                { title: '操作人', dataIndex: 'username' },
                {
                  title: '用户 ID',
                  dataIndex: 'userId',
                  renderText: (value: number | null) => value ?? '—',
                },
                { title: '来源 IP', dataIndex: 'clientIp', copyable: true },
                {
                  title: '请求耗时',
                  dataIndex: 'durationMs',
                  renderText: (value: number) => `${value} ms`,
                },
                {
                  title: '请求方式',
                  dataIndex: 'method',
                  render: (_, record) => (
                    <Tag color="blue">{record.method}</Tag>
                  ),
                },
                {
                  title: 'HTTP 状态',
                  dataIndex: 'status',
                  render: (_, record) => (
                    <Tag color={record.status < 400 ? 'success' : 'error'}>
                      {record.status}
                    </Tag>
                  ),
                },
              ]}
            />
          </Card>
          <Card title="请求证据">
            <Space orientation="vertical" size={12} style={{ width: '100%' }}>
              <EvidenceField label="实际路径" value={row.path} />
              <EvidenceField label="路由模板" value={row.route} />
              <EvidenceField label="请求 ID" value={row.requestId} />
            </Space>
          </Card>
          <Alert
            type="info"
            showIcon
            title="使用请求 ID 关联服务端日志"
            description="审计记录保留请求元信息，不保存请求正文和响应正文。"
          />
        </div>
      )}
    </AuditDrawer>
  );
}

export function LoginDetailDrawer({
  row,
  onClose,
}: {
  row?: LoginLog;
  onClose: () => void;
}) {
  const { styles } = useStyles();
  const { token } = theme.useToken();
  const result = row ? getLoginResult(row) : undefined;
  return (
    <AuditDrawer title="登录详情" open={Boolean(row)} onClose={onClose}>
      {row && (
        <div className={styles.content}>
          <Card>
            <div className={styles.identity}>
              <Avatar
                shape="square"
                size={48}
                icon={<LoginOutlined />}
                style={{
                  background: token.colorPrimaryBg,
                  color: token.colorPrimary,
                }}
              />
              <div className={styles.summary}>
                <div className={styles.heading}>
                  <Typography.Title level={4} style={{ margin: 0 }}>
                    {row.username || '未识别账号'}
                  </Typography.Title>
                  <Tag color={result?.color}>{result?.label}</Tag>
                </div>
                <div className={styles.time}>
                  <ClockCircleOutlined /> {formatAuditTime(row.createdAt)} ·
                  北京时间
                </div>
              </div>
            </div>
          </Card>
          {row.reason === 'mfa_required' && (
            <Alert
              type="info"
              showIcon
              title="此次记录仅表示密码阶段通过"
              description="用户仍需完成二次验证，不能据此判定已成功登录。"
            />
          )}
          <Card title="认证信息">
            <ProDescriptions<LoginLog>
              column={{ xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2 }}
              layout="vertical"
              colon={false}
              size="small"
              dataSource={row}
              columns={[
                { title: '用户名', dataIndex: 'username' },
                {
                  title: '用户 ID',
                  dataIndex: 'userId',
                  renderText: (value: number | null) => value ?? '—',
                },
                { title: '来源 IP', dataIndex: 'clientIp', copyable: true },
                {
                  title: '认证结果',
                  dataIndex: 'success',
                  render: (_, record) => getLoginReason(record),
                },
              ]}
            />
          </Card>
          <Card title="终端与原因">
            <Space orientation="vertical" size={12} style={{ width: '100%' }}>
              <EvidenceField label="原因代码" value={row.reason} />
              <EvidenceField label="User-Agent" value={row.userAgent} />
            </Space>
          </Card>
        </div>
      )}
    </AuditDrawer>
  );
}
