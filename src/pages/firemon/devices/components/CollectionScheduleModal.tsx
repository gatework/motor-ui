import { ClockCircleOutlined } from '@ant-design/icons';
import {
  App,
  Form,
  InputNumber,
  Modal,
  Radio,
  Space,
  Switch,
  Tag,
  TimePicker,
  Typography,
} from 'antd';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import {
  type DeviceConfigActor,
  type DeviceConfigListRow,
  nextDeviceCollectionRun,
  saveDeviceCollectionSchedule,
} from '@/services/motor/firemon/device-config';
import { configTime } from './config-ui';

type ScheduleForm = {
  enabled: boolean;
  frequency: 'daily' | 'hourly';
  time: dayjs.Dayjs;
  intervalHours: number;
};
export default function CollectionScheduleModal({
  actor,
  device,
  onClose,
}: {
  actor: DeviceConfigActor;
  device?: DeviceConfigListRow;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<ScheduleForm>();
  const frequency = Form.useWatch('frequency', form);
  const enabled = Form.useWatch('enabled', form);
  const time = Form.useWatch('time', form);
  const intervalHours = Form.useWatch('intervalHours', form);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (device)
      form.setFieldsValue({
        ...device.schedule,
        time: dayjs(`2000-01-01T${device.schedule.time}:00`),
      });
  }, [device, form]);
  let next: string | undefined;
  try {
    if (enabled && time && frequency)
      next = nextDeviceCollectionRun({
        frequency,
        time: time.format('HH:mm'),
        intervalHours: intervalHours ?? 6,
      });
  } catch {
    /* The form retains invalid draft fields for correction. */
  }
  const save = async () => {
    const values = await form.validateFields().catch(() => undefined);
    if (!values || !device) return;
    setSaving(true);
    try {
      await saveDeviceCollectionSchedule(
        actor,
        device.instanceId,
        { ...values, time: values.time.format('HH:mm') },
        device.schedule.version,
      );
      message.success(values.enabled ? '采集计划已保存' : '自动采集已暂停');
      onClose();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '计划未保存');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title={
        <Space>
          <ClockCircleOutlined />
          自动采集计划
        </Space>
      }
      open={Boolean(device)}
      onCancel={onClose}
      onOk={save}
      okText="保存计划"
      cancelText="取消"
      confirmLoading={saving}
      width={560}
      destroyOnHidden
    >
      <Typography.Paragraph strong>{device?.name}</Typography.Paragraph>
      <Form
        form={form}
        name="firemon-device-collection-schedule"
        layout="vertical"
      >
        <Form.Item name="enabled" label="启用自动采集" valuePropName="checked">
          <Switch aria-label="启用自动采集" />
        </Form.Item>
        <Form.Item
          name="frequency"
          label="采集频率"
          rules={[{ required: true }]}
        >
          <Radio.Group
            optionType="button"
            buttonStyle="solid"
            options={[
              { value: 'daily', label: '每天定时' },
              { value: 'hourly', label: '固定间隔' },
            ]}
          />
        </Form.Item>
        <Form.Item
          name="intervalHours"
          label="间隔（小时）"
          hidden={frequency !== 'hourly'}
          rules={[{ required: true, type: 'number', min: 1, max: 24 }]}
        >
          <InputNumber
            aria-label="采集间隔小时"
            min={1}
            max={24}
            precision={0}
          />
        </Form.Item>
        <Form.Item
          name="time"
          label="执行时间"
          hidden={frequency === 'hourly'}
          rules={[{ required: true }]}
        >
          <TimePicker
            aria-label="每日采集时间"
            format="HH:mm"
            allowClear={false}
            needConfirm={false}
          />
        </Form.Item>
      </Form>
      <div className="dc-schedule-preview">
        <Tag>Asia/Shanghai · UTC+8</Tag>
        <Typography.Paragraph style={{ margin: '8px 0 0' }}>
          {enabled ? `下次执行：${configTime(next)}` : '当前计划已暂停'}
        </Typography.Paragraph>
      </div>
      <Typography.Paragraph
        type="secondary"
        style={{ margin: '14px 0 0', fontSize: 12 }}
      >
        Motor
        按北京时间入队采集任务，并按成员记录结果。同设备已有采集任务时等待其结束。
      </Typography.Paragraph>
    </Modal>
  );
}
