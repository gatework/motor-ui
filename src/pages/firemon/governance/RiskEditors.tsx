import {
  Alert,
  App,
  Button,
  Checkbox,
  Col,
  DatePicker,
  Drawer,
  Form,
  Input,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import {
  scopeAddresses,
  servicesIn,
} from '@/services/motor/firemon/governance-api';
import { parsePortRange } from '@/services/motor/firemon/policy-ledger';
import {
  addressInterval,
  type PortDefinition,
  type RiskControl,
  type RiskException,
  type RiskFinding,
  type RiskPolicy,
  type Severity,
  severityLabels,
} from '@/services/motor/firemon/risk-governance';
import { useFiremonVariables } from '../components/FiremonPage';

const splitValues = (raw: string) =>
  raw
    .split(/[\n,，]/u)
    .map((value) => value.trim())
    .filter(Boolean);
export const localTime = (iso: string) =>
  new Date(Date.parse(iso) + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);
export const instantTime = (local: string) => `${local}:00+08:00`;
function addressInput(value: string): boolean {
  if (addressInterval(value)) return true;
  const single = (s: string) => {
    if (addressInterval(s) && !s.includes('/')) return true;
    if (!s.includes(':') || !/^[0-9a-f:.]+$/iu.test(s)) return false;
    try {
      return Boolean(new URL(`http://[${s}]/`).hostname);
    } catch {
      return false;
    }
  };
  const range = value.split('-');
  if (range.length === 2) return range.every(single);
  const parts = value.split('/');
  return (
    parts.length <= 2 &&
    single(parts[0]) &&
    (parts.length === 1 ||
      (/^\d{1,3}$/u.test(parts[1]) &&
        Number(parts[1]) <= (parts[0].includes(':') ? 128 : 32)))
  );
}
const addressRules = [
  { required: true, message: '请明确填写范围；任意范围填写 any' },
  {
    validator: (_: unknown, value: string) =>
      splitValues(value ?? '').every(addressInput)
        ? Promise.resolve()
        : Promise.reject(new Error('填写 IP、CIDR、地址区间或 any，每行一项')),
  },
];

type ControlValues = Omit<
  RiskControl,
  'id' | 'version' | 'sourceNetworks' | 'destinationNetworks'
> & { sources: string; destinations: string };
export function ControlEditor({
  value,
  zones,
  busy,
  ports,
  onSave,
  onClose,
}: {
  value: RiskControl;
  busy: boolean;
  zones: string[];
  ports: PortDefinition[];
  onSave: (value: RiskControl) => void;
  onClose: () => void;
}) {
  const variables = useFiremonVariables();
  const zoneOptions = [
    ...new Set(['*', ...zones, ...value.fromZones, ...value.toZones]),
  ].map((zone) => ({ value: zone, label: zone === '*' ? '任意区域' : zone }));
  const [form] = Form.useForm<ControlValues>();
  const [dirty, setDirty] = useState(false);
  const { modal } = App.useApp();
  const kind = Form.useWatch('kind', form) ?? value.kind;
  const close = () => {
    if (!dirty) return onClose();
    modal.confirm({
      title: '放弃未保存的检查规则？',
      content: '当前匹配条件尚未保存。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      onOk: onClose,
    });
  };
  return (
    <Drawer
      rootStyle={variables}
      title={value.version ? '编辑检查规则' : '新增检查规则'}
      open
      onClose={close}
      size={760}
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={close}>取消</Button>
          <Button type="primary" loading={busy} onClick={() => form.submit()}>
            保存检查规则
          </Button>
        </Space>
      }
    >
      <Form<ControlValues>
        form={form}
        name={`risk-control-${value.id}`}
        layout="vertical"
        initialValues={{
          ...value,
          sources: value.sourceNetworks.join('\n'),
          destinations: value.destinationNetworks.join('\n'),
        }}
        onValuesChange={() => setDirty(true)}
        onFinish={(values) =>
          onSave({
            ...value,
            name: values.name.trim(),
            enabled: values.enabled,
            kind: values.kind,
            severity: values.severity,
            fromZones: values.fromZones,
            toZones: values.toZones,
            sourceNetworks:
              kind === 'unresolved' ? ['any'] : splitValues(values.sources),
            destinationNetworks:
              kind === 'unresolved'
                ? ['any']
                : splitValues(values.destinations),
            action: values.action,
            portIds: kind === 'unresolved' ? [] : values.portIds,
            includeAnyService: values.includeAnyService,
            rationale: values.rationale.trim(),
            version: value.version + 1,
          })
        }
      >
        <Form.Item
          name="name"
          label="规则名称"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input maxLength={80} placeholder="用一句话说明要发现的风险" />
        </Form.Item>
        <Row gutter={20}>
          <Col span={12}>
            <Form.Item name="kind" label="检查类型">
              <Select
                options={[
                  { value: 'ports', label: '高危服务端口' },
                  { value: 'unresolved', label: '对象解析完整性' },
                ]}
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="severity" label="风险级别">
              <Select
                options={Object.entries(severityLabels).map(
                  ([value, label]) => ({ value, label }),
                )}
              />
            </Form.Item>
          </Col>
        </Row>
        <div className="risk-section-label">
          匹配条件 <Tag color="blue">以下条件同时满足 · AND</Tag>
        </div>
        <Row gutter={20}>
          <Col span={12}>
            <Form.Item
              name="fromZones"
              label="源区域"
              rules={[{ required: true, type: 'array', min: 1 }]}
            >
              <Select mode="multiple" options={zoneOptions} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item
              name="toZones"
              label="目的区域"
              rules={[{ required: true, type: 'array', min: 1 }]}
            >
              <Select mode="multiple" options={zoneOptions} />
            </Form.Item>
          </Col>
        </Row>
        {kind === 'ports' && (
          <Row gutter={20}>
            <Col span={12}>
              <Form.Item name="sources" label="源地址范围" rules={addressRules}>
                <Input.TextArea rows={3} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="destinations"
                label="目的地址范围"
                rules={addressRules}
              >
                <Input.TextArea rows={3} />
              </Form.Item>
            </Col>
          </Row>
        )}
        <Row gutter={20}>
          <Col span={12}>
            <Form.Item name="action" label="策略动作">
              <Select
                options={[
                  { value: 'allow', label: '允许' },
                  { value: 'deny', label: '拒绝' },
                  { value: 'any', label: '任意动作' },
                ]}
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="策略状态">
              <Tag>只检查已启用策略</Tag>
            </Form.Item>
          </Col>
        </Row>
        {kind === 'ports' ? (
          <>
            <Form.Item
              name="portIds"
              label="高危服务目录"
              rules={[
                {
                  required: true,
                  type: 'array',
                  min: 1,
                  message: '至少选择一项高危服务',
                },
              ]}
            >
              <Select
                mode="multiple"
                showSearch={{ optionFilterProp: 'label' }}
                options={ports.map((port) => ({
                  value: port.id,
                  label: `${port.name} · ${port.protocol}/${port.ports}`,
                }))}
              />
            </Form.Item>
            <Form.Item name="includeAnyService" valuePropName="checked">
              <Checkbox>策略服务为 ANY 时，也检查其中覆盖的高危端口</Checkbox>
            </Form.Item>
          </>
        ) : (
          <Alert
            type="info"
            showIcon
            title="发现尚不能确定范围的对象"
            description="命中上述区域与动作条件后，检查 FQDN、动态组和 application-default 的解析依据；未知范围保留为待核实。"
          />
        )}
        <Form.Item
          name="rationale"
          label="风险解释与整改建议"
          rules={[{ required: true, whitespace: true }]}
          style={{ marginTop: 20 }}
        >
          <Input.TextArea rows={3} maxLength={300} />
        </Form.Item>
        <Form.Item name="enabled" valuePropName="checked">
          <Checkbox>保存后启用检查</Checkbox>
        </Form.Item>
        {value.version > 0 && (
          <Typography.Paragraph type="secondary">
            保存为 v{value.version + 1}
            。原例外保留历史范围，涉及规则版本变化时进入“需复核”。
          </Typography.Paragraph>
        )}
      </Form>
    </Drawer>
  );
}

export function PortLibrary({
  ports,
  writable,
  busy,
  inUse,
  onRemove,
  onSave,
  onClose,
}: {
  ports: PortDefinition[];
  busy: boolean;
  writable: boolean;
  inUse: string[];
  onRemove: (id: string) => Promise<boolean>;
  onSave: (value: PortDefinition) => Promise<boolean>;
  onClose: () => void;
}) {
  const variables = useFiremonVariables();
  const { modal } = App.useApp();
  const [editing, setEditing] = useState<PortDefinition>();
  const [dirty, setDirty] = useState(false);
  const [form] = Form.useForm<PortDefinition>();
  const close = (leaveLibrary = false) => {
    const finish = () => {
      setDirty(false);
      setEditing(undefined);
      if (leaveLibrary) onClose();
    };
    if (!dirty) return finish();
    modal.confirm({
      title: '放弃未保存的端口定义？',
      content: '协议、端口范围与业务用途尚未保存，当前检查结果不会改变。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      onOk: finish,
    });
  };
  const edit = (port?: PortDefinition) => {
    const next = port ?? {
      id: `port-custom-${Date.now()}`,
      name: '',
      protocol: 'TCP' as const,
      ports: '',
      purpose: '',
    };
    form.setFieldsValue(next);
    setDirty(false);
    setEditing(next);
  };
  return (
    <Drawer
      rootStyle={variables}
      title="高危端口库"
      open
      onClose={() => close(true)}
      size={820}
      extra={
        <Button type="primary" disabled={!writable} onClick={() => edit()}>
          新增高危端口
        </Button>
      }
    >
      <Typography.Paragraph type="secondary">
        把组织认定的敏感服务定义为目录，再由检查规则选择。TCP 与 UDP
        分开匹配，端口区间按相交范围判断。
      </Typography.Paragraph>
      <Table<PortDefinition>
        rowKey="id"
        size="middle"
        pagination={false}
        dataSource={ports}
        columns={[
          { title: '服务名称', dataIndex: 'name', width: 140 },
          {
            title: '协议 / 端口',
            render: (_, port) => (
              <Typography.Text code>
                {port.protocol}/{port.ports}
              </Typography.Text>
            ),
            width: 150,
          },
          { title: '用途', dataIndex: 'purpose' },
          {
            title: '操作',
            width: 72,
            render: (_, port) => (
              <Space size={0}>
                <Button
                  disabled={!writable || busy}
                  type="link"
                  onClick={() => edit(port)}
                  aria-label={`编辑 ${port.name}`}
                >
                  编辑
                </Button>
                <Popconfirm
                  title="删除这项端口定义？"
                  onConfirm={() => onRemove(port.id)}
                >
                  <Button
                    type="link"
                    danger
                    size="small"
                    disabled={!writable || busy || inUse.includes(port.id)}
                    aria-label={`删除 ${port.name}`}
                  >
                    删除
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <Modal
        title={
          editing && ports.some((item) => item.id === editing.id)
            ? '编辑高危端口'
            : '新增高危端口'
        }
        open={Boolean(editing)}
        onCancel={() => close()}
        onOk={() => form.submit()}
        confirmLoading={busy}
        okText="保存端口定义"
        cancelText="取消"
        destroyOnHidden
      >
        <Form<PortDefinition>
          form={form}
          name="risk-port-library-editor"
          layout="vertical"
          onValuesChange={() => setDirty(true)}
          onFinish={async (values) => {
            if (!editing) return;
            const saved = await onSave({
              ...editing,
              name: values.name.trim(),
              protocol: values.protocol,
              ports: values.ports.trim(),
              purpose: values.purpose.trim(),
            });
            if (!saved) return;
            setDirty(false);
            setEditing(undefined);
          }}
        >
          <Form.Item
            name="name"
            label="服务名称"
            rules={[{ required: true, whitespace: true }]}
          >
            <Input maxLength={50} />
          </Form.Item>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="protocol" label="协议">
                <Select
                  options={[
                    { value: 'TCP', label: 'TCP' },
                    { value: 'UDP', label: 'UDP' },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col span={16}>
              <Form.Item
                name="ports"
                label="端口或区间"
                rules={[
                  { required: true },
                  {
                    validator: (_, value: string) =>
                      parsePortRange(value ?? '')
                        ? Promise.resolve()
                        : Promise.reject(
                            new Error(
                              '填写 0–65535 内的单端口或递增区间，如 5900-5905',
                            ),
                          ),
                  },
                ]}
              >
                <Input placeholder="例如 22 或 5900-5905" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name="purpose"
            label="业务用途"
            rules={[{ required: true, whitespace: true }]}
          >
            <Input.TextArea rows={2} maxLength={160} />
          </Form.Item>
          {editing && ports.some((item) => item.id === editing.id) && (
            <Alert
              showIcon
              type="info"
              title="协议或端口变更会重新评估风险"
              description="引用该定义的检查规则会升级版本，已有的访问例外需要重新复核。仅修改名称与用途不改变匹配范围。"
            />
          )}
        </Form>
      </Modal>
    </Drawer>
  );
}

type ExceptionValues = {
  title: string;
  sources: string;
  destinations: string;
  services: string[];
  owner: string;
  reason: string;
  startsAt: string;
  endsAt: string;
};
export function ExceptionEditor({
  busy,
  finding,
  policy,
  control,
  now,
  existing,
  onSave,
  onClose,
}: {
  finding?: RiskFinding;
  busy: boolean;
  policy: RiskPolicy;
  control: RiskControl;
  now: string;
  existing?: RiskException;
  onSave: (value: RiskException) => void;
  onClose: () => void;
}) {
  const variables = useFiremonVariables();
  const [form] = Form.useForm<ExceptionValues>();
  const [dirty, setDirty] = useState(false);
  const { modal } = App.useApp();
  const available = finding?.evidence?.remaining ?? [];
  const services = available.length
    ? servicesIn(available)
    : (existing?.services ?? []);
  const selectedSpace = available[0];
  const close = () => {
    if (!dirty) return onClose();
    modal.confirm({
      title: '放弃未保存的例外？',
      content: '范围、责任人与有效期尚未保存。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      onOk: onClose,
    });
  };
  return (
    <Drawer
      rootStyle={variables}
      title={existing ? '重新申请限时例外' : '新增限时例外'}
      open
      onClose={close}
      size={760}
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={close}>取消</Button>
          <Button type="primary" loading={busy} onClick={() => form.submit()}>
            保存限时例外
          </Button>
        </Space>
      }
    >
      <div className="risk-exception-intro">
        <Space wrap>
          <Tag color="blue">
            {control.id} · v{control.version}
          </Tag>
          <Tag>{policy.name}</Tag>
        </Space>
        <Typography.Paragraph style={{ margin: '10px 0 0' }}>
          仅将批准的访问范围从本项检查的待处理结果中排除。策略的其他流量、其他检查仍继续发现，设备策略不改变。
        </Typography.Paragraph>
      </div>
      <Form<ExceptionValues>
        form={form}
        name={`risk-exception-${control.id}-${policy.id}`}
        layout="vertical"
        initialValues={{
          title: existing?.title ?? `${policy.owner || policy.name}访问例外`,
          sources: (
            existing?.sourceNetworks ??
            (selectedSpace
              ? scopeAddresses(selectedSpace, 'src')
              : policy.source)
          ).join('\n'),
          destinations: (
            existing?.destinationNetworks ??
            (selectedSpace
              ? scopeAddresses(selectedSpace, 'dst')
              : policy.destination)
          ).join('\n'),
          services:
            existing?.services?.filter((v) => services.includes(v)) ??
            (selectedSpace ? servicesIn([selectedSpace]).slice(0, 1) : []),
          owner: existing?.owner ?? policy.owner,
          reason: '',
          startsAt: localTime(now),
          endsAt: localTime(
            new Date(Date.parse(now) + 24 * 3600_000).toISOString(),
          ),
        }}
        onValuesChange={() => setDirty(true)}
        onFinish={(values) =>
          onSave({
            id: `EX-NEW-${Date.now()}`,
            title: values.title.trim(),
            controlId: control.id,
            controlVersion: control.version,
            policyId: policy.id,
            policyFingerprint: policy.fingerprint,
            sourceNetworks: splitValues(values.sources),
            destinationNetworks: splitValues(values.destinations),
            services: values.services,
            owner: values.owner.trim(),
            reason: values.reason.trim(),
            startsAt: instantTime(values.startsAt),
            endsAt: instantTime(values.endsAt),
            state: 'approved',
            scopeMode: 'frozen',
            createdAt: now,
          })
        }
      >
        <Form.Item
          name="title"
          label="例外名称"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input maxLength={80} />
        </Form.Item>
        <Row gutter={20}>
          <Col span={12}>
            <Form.Item
              name="sources"
              label="例外源地址"
              rules={addressRules}
              extra="冻结当前明确范围，每行一个 IP 或 CIDR"
            >
              <Input.TextArea rows={3} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item
              name="destinations"
              label="例外目的地址"
              rules={addressRules}
            >
              <Input.TextArea rows={3} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item
          name="services"
          label="例外服务"
          rules={[
            {
              required: true,
              type: 'array',
              min: 1,
              message: '选择本次明确批准的服务',
            },
          ]}
          extra="只排除选中的协议和端口，不排除整条策略"
        >
          <Select
            mode="multiple"
            options={services.map((value) => ({ value, label: value }))}
          />
        </Form.Item>
        <Form.Item
          name="owner"
          label="责任人 / 业务团队"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input maxLength={60} />
        </Form.Item>
        <Row gutter={20}>
          <Col span={12}>
            <Form.Item
              name="startsAt"
              label="开始时间"
              rules={[{ required: true }]}
              getValueProps={(value: string) => ({
                value: value ? dayjs(value) : null,
              })}
              normalize={(value: Dayjs | null) =>
                value?.format('YYYY-MM-DDTHH:mm') ?? ''
              }
            >
              <DatePicker
                aria-label="开始时间"
                format="YYYY-MM-DD HH:mm"
                showTime={{ format: 'HH:mm' }}
                needConfirm={false}
                style={{ width: '100%' }}
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item
              name="endsAt"
              label="到期时间"
              dependencies={['startsAt']}
              getValueProps={(value: string) => ({
                value: value ? dayjs(value) : null,
              })}
              normalize={(value: Dayjs | null) =>
                value?.format('YYYY-MM-DDTHH:mm') ?? ''
              }
              rules={[
                { required: true },
                {
                  validator: (_, value: string) =>
                    value &&
                    Date.parse(instantTime(value)) >
                      Date.parse(instantTime(form.getFieldValue('startsAt')))
                      ? Promise.resolve()
                      : Promise.reject(new Error('到期时间必须晚于开始时间')),
                },
              ]}
            >
              <DatePicker
                aria-label="到期时间"
                format="YYYY-MM-DD HH:mm"
                showTime={{ format: 'HH:mm' }}
                needConfirm={false}
                style={{ width: '100%' }}
              />
            </Form.Item>
          </Col>
        </Row>
        <Typography.Paragraph type="secondary" style={{ marginTop: -10 }}>
          北京时间（UTC+8）；到期时刻立即停止排除，未整改的风险重新出现。
        </Typography.Paragraph>
        <Form.Item
          name="reason"
          label="例外原因 / 批准依据"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input.TextArea
            rows={3}
            placeholder="说明业务需要、批准依据与到期后的处理安排"
            maxLength={400}
          />
        </Form.Item>
        <Alert
          type="info"
          showIcon
          title="按当前解析结果冻结范围"
          description="地址组新增成员不会自动获得例外。策略范围或检查规则版本变化后，例外需要重新复核；历史记录仍可查看。"
        />
      </Form>
    </Drawer>
  );
}

export const defaultControl = (id: string): RiskControl => ({
  id,
  name: '',
  version: 0,
  enabled: true,
  kind: 'ports',
  severity: 'high' as Severity,
  fromZones: ['*'],
  toZones: ['*'],
  sourceNetworks: ['any'],
  destinationNetworks: ['any'],
  action: 'allow',
  portIds: [],
  includeAnyService: true,
  rationale: '',
});
