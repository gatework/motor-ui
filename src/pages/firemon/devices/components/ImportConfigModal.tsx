import { InboxOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Checkbox,
  Collapse,
  Form,
  Modal,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import { useEffect, useRef, useState } from 'react';
import {
  type ConfigImportPreview,
  commitDeviceConfigImport,
  type DeviceConfigActor,
  getDeviceConfigMembers,
  getImportJob,
  logicalDevices,
  previewDeviceConfigImport,
} from '@/services/motor/firemon/device-config';
import { CONFIG_FILE_MAX_BYTES } from '@/services/motor/firemon/device-config-parser';
import { useFiremonVariables } from '../../components/FiremonPage';
import { ConfigTextView, ParseIssues, ParseReportSummary } from './config-ui';

export default function ImportConfigModal({
  open,
  actor,
  initialInstanceId,
  onClose,
  onImported,
}: {
  open: boolean;
  actor: DeviceConfigActor;
  initialInstanceId?: number;
  onClose: () => void;
  onImported: (revision: { id: string; instanceId: number }) => void;
}) {
  const { message, modal } = App.useApp();
  const variables = useFiremonVariables();
  const [form] = Form.useForm<{ instanceId: number; memberId: string }>();
  const instanceId = Form.useWatch('instanceId', form);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<ConfigImportPreview>();
  const [acceptPartial, setAcceptPartial] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const devices = logicalDevices();
  const [queued, setQueued] = useState<number>();
  const job = useQuery({
    queryKey: ['device-config', 'import', actor.id, queued],
    queryFn: () => {
      if (!queued) throw new Error('缺少导入任务');
      return getImportJob(queued);
    },
    enabled: open && !!queued,
    refetchInterval: (q) =>
      ['queued', 'running'].includes(q.state.data?.status ?? 'queued')
        ? 1250
        : false,
  });
  useEffect(() => {
    if (open && job.data?.status === 'succeeded' && job.data.snapshotId) {
      setQueued(undefined);
      message.success('新版本已保存到配置工作区');
      onImported({
        id: String(job.data.snapshotId),
        instanceId: job.data.instanceId,
      });
    }
  }, [open, job.data, onImported, message]);
  const device = devices.find((entry) => entry.instanceId === instanceId);
  const members = device ? getDeviceConfigMembers(device) : [];
  const clearPreview = () => {
    request.current += 1;
    setPreview(undefined);
    setAcceptPartial(false);
  };
  useEffect(() => {
    if (!open) return;
    setFile(undefined);
    setQueued(undefined);
    setPreview(undefined);
    setAcceptPartial(false);
    setBusy(false);
    const selected = devices.find(
      (entry) => entry.instanceId === initialInstanceId,
    );
    form.setFieldsValue({
      instanceId: selected?.instanceId,
      memberId:
        selected?.mode === '单机'
          ? getDeviceConfigMembers(selected)[0].id
          : undefined,
    });
  }, [open, initialInstanceId, form]);
  const close = () => {
    if (busy) return;
    const finish = () => {
      clearPreview();
      onClose();
    };
    if (file && !queued)
      modal.confirm({
        title: '放弃本次未保存的配置导入？',
        content: '现有配置基线不会改变。',
        okText: '放弃导入',
        cancelText: '继续预览',
        onOk: finish,
      });
    else finish();
  };
  const parseFile = async () => {
    const values = await form.validateFields().catch(() => undefined);
    if (!values || !file) return;
    const version = ++request.current;
    setBusy(true);
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      if (version !== request.current) return;
      const parsed = await previewDeviceConfigImport(actor, {
        ...values,
        filename: file.name,
        text,
      });
      if (version !== request.current) return;
      setPreview(parsed);
      setAcceptPartial(false);
    } catch (error) {
      if (version === request.current)
        message.error(
          error instanceof TypeError
            ? '文件不是有效的 UTF-8 文本，请转换编码后重试'
            : error instanceof Error
              ? error.message
              : '文件读取失败',
        );
    } finally {
      if (version === request.current) setBusy(false);
    }
  };
  const save = async () => {
    if (!preview || busy) return;
    setBusy(true);
    try {
      const revision = await commitDeviceConfigImport(
        actor,
        preview,
        acceptPartial,
      );
      setFile(undefined);
      setPreview(undefined);
      setQueued(revision.id);
      message.success('配置已进入解析队列');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '导入未完成');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="离线配置导入"
      open={open}
      onCancel={close}
      width={880}
      styles={{ body: { maxHeight: '72vh', overflowY: 'auto' } }}
      rootClassName="dc-config-modal"
      style={variables}
      destroyOnHidden
      footer={
        <div className="dc-modal-footer">
          <Typography.Text type="secondary">
            保留配置来源与解析记录
          </Typography.Text>
          <Space>
            <Button onClick={close}>取消</Button>
            {preview && (
              <Button loading={busy} onClick={parseFile}>
                重新预览
              </Button>
            )}
            <Button
              type="primary"
              loading={busy}
              disabled={
                !file ||
                preview?.report.status === 'failed' ||
                (preview?.report.status === 'partial' && !acceptPartial)
              }
              onClick={preview ? save : parseFile}
            >
              {preview ? '保存配置版本' : '解析预览'}
            </Button>
          </Space>
        </div>
      }
    >
      {queued && (
        <Alert
          showIcon
          type={
            job.isError ||
            job.data?.status === 'failed' ||
            job.data?.status === 'cancelled'
              ? 'error'
              : 'info'
          }
          title={`导入任务 #${queued}`}
          description={
            job.error?.message ||
            job.data?.errorCode ||
            (job.data?.status === 'cancelled'
              ? '任务已取消'
              : '等待 Motor 解析并发布配置版本')
          }
          action={
            <Button
              onClick={() =>
                job.isError ? void job.refetch() : setQueued(undefined)
              }
            >
              {job.isError ? '重试查询' : '返回导入'}
            </Button>
          }
        />
      )}
      <Form
        form={form}
        disabled={!!queued}
        name="firemon-config-import"
        layout="vertical"
        onValuesChange={(changed) => {
          clearPreview();
          if ('instanceId' in changed) {
            const next = devices.find(
              (entry) => entry.instanceId === changed.instanceId,
            );
            form.setFieldValue(
              'memberId',
              next?.mode === '单机'
                ? getDeviceConfigMembers(next)[0].id
                : undefined,
            );
          }
        }}
      >
        <div className="dc-form-grid">
          <Form.Item
            name="instanceId"
            label="目标防火墙"
            rules={[{ required: true, message: '请选择配置所属的防火墙' }]}
          >
            <Select
              aria-label="导入目标防火墙"
              placeholder="选择防火墙设备"
              disabled={busy}
              options={devices.map((entry) => ({
                value: entry.instanceId,
                label: entry.name,
              }))}
            />
          </Form.Item>
          <Form.Item
            name="memberId"
            label="配置来源成员"
            rules={[
              { required: true, message: '请选择文件实际来源的物理成员' },
            ]}
          >
            <Select
              aria-label="配置来源成员"
              placeholder="明确文件来源，不推断 HA 同步"
              disabled={!device || busy}
              options={members.map((member) => ({
                value: member.id,
                label: `${member.name} · ${member.declared}`,
              }))}
            />
          </Form.Item>
        </div>
      </Form>
      <Upload.Dragger
        accept=".txt,.set,.conf,.cfg"
        maxCount={1}
        disabled={busy}
        fileList={
          file ? [{ uid: file.name, name: file.name, status: 'done' }] : []
        }
        beforeUpload={(next) => {
          if (next.size > CONFIG_FILE_MAX_BYTES) {
            message.error('文件超过 2 MiB，请精简后重新选择');
            return Upload.LIST_IGNORE;
          }
          clearPreview();
          setFile(next);
          return false;
        }}
        onChange={({ fileList }) => {
          if (fileList.length === 0) setFile(undefined);
        }}
        onRemove={() => {
          clearPreview();
          setFile(undefined);
          return true;
        }}
      >
        <p className="dc-upload-icon">
          <InboxOutlined />
        </p>
        <Typography.Text strong>选择或拖入配置文件</Typography.Text>
        <p className="dc-secondary">PAN-OS set · UTF-8 · 最大 2 MiB</p>
      </Upload.Dragger>
      <div className="dc-inline-note">
        <Space size={6}>
          <Tag>PAN-OS set / 1.0</Tag>
          <Typography.Text type="secondary">
            地址、组、服务、安全区域与安全策略
          </Typography.Text>
          <Tooltip title="仅识别明确支持的 set 子集；网络接口、路由、NAT 等暂未覆盖的行保留原文并逐行说明，不视为完整解析。敏感行展示、复制与下载统一脱敏。">
            <InfoCircleOutlined />
          </Tooltip>
        </Space>
      </div>
      {preview && (
        <div className="dc-block-gap">
          <Alert
            showIcon
            type={
              preview.report.status === 'failed'
                ? 'error'
                : preview.report.status === 'partial'
                  ? 'warning'
                  : 'success'
            }
            title={
              preview.report.status === 'failed'
                ? '解析未通过，现有基线保持不变'
                : preview.report.status === 'partial'
                  ? '部分内容已识别，请核对待处理行'
                  : '解析预览通过，可以保存新版本'
            }
            description={
              preview.report.errors.length
                ? preview.report.errors.join('；')
                : device?.mode === '主备'
                  ? '这是指定成员的离线文件；没有实际采集时间，也不能证明主备配置一致。'
                  : '文件原始内容保留在本次会话中，界面、复制和下载展示脱敏文本。'
            }
          />
          <ParseReportSummary report={preview.report} />
          <Collapse
            defaultActiveKey={
              preview.report.status === 'ready' ? [] : ['issues']
            }
            items={[
              {
                key: 'issues',
                label: `待处理行（${preview.report.unsupported + preview.report.invalid + preview.report.redacted}）`,
                children: <ParseIssues report={preview.report} />,
              },
              {
                key: 'source',
                label: '配置原文（脱敏）',
                children: <ConfigTextView text={preview.report.displayText} />,
              },
            ]}
          />
          {preview.report.status === 'partial' && (
            <Checkbox
              className="dc-block-gap"
              checked={acceptPartial}
              onChange={(event) => setAcceptPartial(event.target.checked)}
            >
              保留未支持或脱敏配置，不将其视为已解析
            </Checkbox>
          )}
        </div>
      )}
    </Modal>
  );
}
