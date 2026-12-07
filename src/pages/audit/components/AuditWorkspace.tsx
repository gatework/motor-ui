import {
  AuditOutlined,
  ClockCircleOutlined,
  EyeOutlined,
  LoginOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { history, useAccess, useLocation } from '@umijs/max';
import { Card, Space, Tabs, Tag, Typography } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useRef } from 'react';
import { auditTimeToRfc3339 } from '@/services/motor/audit';

export interface AuditSearchValues {
  username?: string;
  clientIp?: string;
  timeRange?: [Dayjs, Dayjs];
}

const filterKeys = ['username', 'clientIp', 'from', 'to'] as const;

/** URL stores submitted filters; ProTable remains the sole list owner. */
export function useAuditSearch() {
  const location = useLocation();
  const initialValues = useRef<AuditSearchValues | undefined>(undefined);
  if (!initialValues.current) {
    const query = new URLSearchParams(location.search);
    const from = query.get('from');
    const to = query.get('to');
    initialValues.current = {
      username: query.get('username') || undefined,
      clientIp: query.get('clientIp') || undefined,
      timeRange:
        from && to && dayjs(from).isValid() && dayjs(to).isValid()
          ? [dayjs(from).utcOffset(8), dayjs(to).utcOffset(8)]
          : undefined,
    };
  }
  const remember = (values: AuditSearchValues) => {
    const next = new URLSearchParams(location.search);
    for (const key of filterKeys) next.delete(key);
    if (values.username) next.set('username', values.username);
    if (values.clientIp) next.set('clientIp', values.clientIp);
    const from = auditTimeToRfc3339(values.timeRange?.[0]);
    const to = auditTimeToRfc3339(values.timeRange?.[1]);
    if (from) next.set('from', from);
    if (to) next.set('to', to);
    history.replace(`${location.pathname}${next.size ? `?${next}` : ''}`);
  };
  return {
    initialValues: initialValues.current,
    onSubmit: remember,
    onReset: () => remember(initialValues.current ?? {}),
  };
}

export default function AuditWorkspace({
  mode,
}: {
  mode: 'operations' | 'logins';
}) {
  const { search } = useLocation();
  const access = useAccess();
  return (
    <Card
      role="region"
      aria-label="审计日志工作区"
      styles={{ body: { padding: '4px 24px 20px' } }}
      style={{ marginBottom: 24 }}
    >
      <Tabs
        activeKey={mode}
        onChange={(key) => {
          const current = new URLSearchParams(search);
          const next = new URLSearchParams();
          for (const filter of filterKeys) {
            const value = current.get(filter);
            if (value) next.set(filter, value);
          }
          history.push(`/audit/${key}${next.size ? `?${next}` : ''}`);
        }}
        items={[
          {
            key: 'operations',
            label: (
              <Space>
                <AuditOutlined />
                操作日志
              </Space>
            ),
          },
          {
            key: 'logins',
            label: (
              <Space>
                <LoginOutlined />
                登录日志
              </Space>
            ),
          },
        ]}
        tabBarExtraContent={
          access.canAuditRemove ? (
            <Tag
              color="blue"
              icon={<SafetyCertificateOutlined />}
              variant="filled"
            >
              管理员维护
            </Tag>
          ) : (
            <Tag icon={<EyeOutlined />} variant="filled">
              只读审计
            </Tag>
          )
        }
      />
      <Space size={[16, 8]} wrap>
        <Typography.Text type="secondary">
          {mode === 'operations'
            ? '按操作人、来源与时间定位记录，使用请求 ID 继续追踪执行证据。'
            : '结合认证结果与原因查看登录过程，待二次验证表示认证尚未完成。'}
        </Typography.Text>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          <ClockCircleOutlined /> 北京时间
        </Typography.Text>
      </Space>
    </Card>
  );
}
