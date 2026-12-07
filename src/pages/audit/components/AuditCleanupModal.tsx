import {
  ModalForm,
  ProFormCheckbox,
  ProFormDateTimePicker,
  ProFormDependency,
} from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Alert, App, Button, Descriptions, Typography } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useEffect, useState } from 'react';
import { auditTimeToRfc3339, pruneAudit } from '@/services/motor/audit';
import { MotorApiError } from '@/services/motor/http';

interface CleanupValues {
  before: Dayjs;
  confirmed: boolean;
}
export default function AuditCleanupModal({
  open,
  onOpenChange,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}) {
  const { message } = App.useApp();
  const access = useAccess();
  const [uncertain, setUncertain] = useState<string>();
  const [blocked, setBlocked] = useState<string>();
  useEffect(() => {
    if (!open) {
      setUncertain(undefined);
      setBlocked(undefined);
    }
  }, [open]);
  if (!access.canAuditRemove) return null;
  return (
    <ModalForm<CleanupValues>
      name="motor-audit-cleanup"
      title="清理历史日志"
      width={560}
      open={open}
      onOpenChange={onOpenChange}
      dateFormatter={false}
      initialValues={{
        before: dayjs().subtract(30, 'day').startOf('day'),
        confirmed: false,
      }}
      modalProps={{ destroyOnHidden: true, mask: { closable: false } }}
      submitter={{
        searchConfig: { submitText: '确认清理', resetText: '取消' },
        submitButtonProps: {
          'aria-label': '确认清理',
          danger: true,
          disabled: !access.canAuditRemove || !!uncertain || !!blocked,
        },
      }}
      onFinish={async (values) => {
        if (!access.canAuditRemove || uncertain || blocked) return false;
        const before = auditTimeToRfc3339(values.before);
        if (!before) return false;
        let deleted: number;
        try {
          ({ deleted } = await pruneAudit(before));
        } catch (error) {
          if (
            error instanceof MotorApiError &&
            [401, 403].includes(error.status)
          ) {
            setBlocked(error.message);
            return false;
          }
          setUncertain(
            error instanceof Error
              ? error.message
              : '清理未完成，请刷新两类日志核对结果',
          );
          return false;
        }
        message.success(`已清理 ${deleted} 条历史日志`);
        try {
          onSuccess();
        } catch {
          message.warning('清理已完成，列表暂未刷新，请手动刷新。');
        }
        return true;
      }}
    >
      <Alert
        style={{ marginBottom: 24 }}
        type="warning"
        showIcon
        title="清理后不可恢复"
        description="将同时删除登录日志和操作日志中的历史记录，不受当前页面筛选条件影响。"
      />
      {blocked && (
        <Alert
          type="error"
          showIcon
          title="当前无法清理日志"
          description={blocked}
          style={{ marginBottom: 24 }}
          action={<Button onClick={() => onOpenChange(false)}>关闭</Button>}
        />
      )}
      {uncertain && (
        <Alert
          type="error"
          showIcon
          title="清理结果需要核对"
          description={uncertain}
          style={{ marginBottom: 24 }}
          action={
            <Button
              onClick={() => {
                onOpenChange(false);
                onSuccess();
              }}
            >
              关闭并刷新
            </Button>
          }
        />
      )}
      <ProFormDateTimePicker
        name="before"
        label="清理截止时间"
        fieldProps={{ style: { width: '100%' }, format: 'YYYY-MM-DD HH:mm:ss' }}
        rules={[{ required: true, message: '请选择清理截止时间' }]}
        extra="按亚洲 / 上海（UTC+08:00）时间，仅清理早于该时刻的记录。"
      />
      <ProFormDependency name={['before']}>
        {({ before }: { before?: Dayjs }) => (
          <Descriptions
            size="small"
            column={1}
            style={{ margin: '20px 0' }}
            items={[
              {
                key: 'scope',
                label: '清理范围',
                children: '全部登录日志、全部操作日志',
              },
              {
                key: 'cutoff',
                label: '截止时刻',
                children: (
                  <Typography.Text strong>
                    {before
                      ? dayjs(before).format('YYYY-MM-DD HH:mm:ss')
                      : '请选择时间'}
                  </Typography.Text>
                ),
              },
            ]}
          />
        )}
      </ProFormDependency>
      <ProFormCheckbox
        name="confirmed"
        rules={[
          {
            validator: (_, value: boolean) =>
              value
                ? Promise.resolve()
                : Promise.reject(new Error('请确认已知晓清理范围及不可恢复性')),
          },
        ]}
      >
        我已确认清理范围，并知晓此操作不可恢复
      </ProFormCheckbox>
    </ModalForm>
  );
}
