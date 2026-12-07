import { SearchOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Checkbox,
  Empty,
  Form,
  Input,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import { useEffect } from 'react';
import {
  addressBounds,
  defaultLedgerLookupState,
  fieldLabels,
  findAddressPolicies,
  findServicePolicies,
  type LedgerLookupState,
  type LedgerMatch,
  type PolicyField,
  parsePortRange,
  policyAction,
} from '@/services/motor/firemon/policy-ledger';
import { displayPolicyValue } from './PolicyValueCell';

type LookupValues = Omit<LedgerLookupState, 'submitted'>;

export default function PolicyLedgerLookup({
  kind,
  state,
  onStateChange,
  onOpenRule,
  onExpand,
}: {
  kind: 'address' | 'service';
  state: LedgerLookupState;
  onStateChange: (state: LedgerLookupState) => void;
  onOpenRule: (ruleId: number) => void;
  onExpand: (ruleId: number, field: PolicyField) => void;
}) {
  const [form] = Form.useForm<LookupValues>();
  const isAddress = kind === 'address';
  const { value, protocol, field, mode, includeAny } = state;
  useEffect(() => {
    form.setFieldsValue({ value, protocol, field, mode, includeAny });
  }, [form, value, protocol, field, mode, includeAny]);
  const result = state.submitted
    ? isAddress
      ? findAddressPolicies(state.value, state)
      : findServicePolicies(state.protocol, state.value, state)
    : undefined;
  return (
    <Card
      variant="borderless"
      title={isAddress ? '按地址查策略' : '按服务查策略'}
      extra={<Tag color="blue">配置台账</Tag>}
    >
      <Typography.Paragraph type="secondary">
        {isAddress
          ? '直接输入 IP 或网段，找到源、目的字段中覆盖它的策略，同时保留原对象与组路径。'
          : '输入协议和端口，找到服务对象或服务组中覆盖它的策略，展开实际端口范围。'}
      </Typography.Paragraph>
      <Form<LookupValues>
        form={form}
        name={`motor-ledger-lookup-${kind}`}
        layout="vertical"
        initialValues={state}
        onValuesChange={(_, values) =>
          onStateChange({ ...state, ...values, submitted: false })
        }
        onFinish={(values) =>
          onStateChange({ ...state, ...values, submitted: true })
        }
      >
        <div className="fw-ledger-query-form">
          <Form.Item
            name="value"
            label={isAddress ? 'IP / 网段' : '端口 / 端口范围'}
            rules={[
              {
                required: true,
                message: isAddress ? '请输入 IP 或网段' : '请输入端口或范围',
              },
              {
                validator: async (_, value: string) => {
                  if (
                    value &&
                    !(isAddress ? addressBounds(value) : parsePortRange(value))
                  )
                    throw new Error(
                      isAddress
                        ? '请输入 IPv4、IPv6、网段或地址范围'
                        : '请输入 0–65535 的端口或有序范围，如 8000-8010',
                    );
                },
              },
            ]}
          >
            <Input
              placeholder={
                isAddress
                  ? '例如 10.80.10.11 或 10.80.10.0/24'
                  : '例如 3389 或 8000-8010'
              }
            />
          </Form.Item>
          {isAddress ? (
            <Form.Item name="field" label="查询字段">
              <Select
                options={[
                  { value: 'both', label: '源地址与目的地址' },
                  { value: 'source', label: '仅源地址' },
                  { value: 'destination', label: '仅目的地址' },
                ]}
              />
            </Form.Item>
          ) : (
            <Form.Item name="protocol" label="协议">
              <Select
                options={[
                  { value: 'TCP', label: 'TCP' },
                  { value: 'UDP', label: 'UDP' },
                ]}
              />
            </Form.Item>
          )}
          <Form.Item name="mode" label="匹配方式">
            <Select
              options={[
                {
                  value: 'contains',
                  label: isAddress ? '包含查询范围' : '包含查询端口',
                },
                { value: 'exact', label: '定义值完全相同' },
                { value: 'overlaps', label: '范围存在交集' },
              ]}
            />
          </Form.Item>
        </div>
        <div className="fw-ledger-scope-line">
          <Space wrap>
            <Form.Item name="includeAny" valuePropName="checked" noStyle>
              <Checkbox>同时查找 ANY</Checkbox>
            </Form.Item>
            <Typography.Text type="secondary">
              域名、动态条件单独保留，不按猜测值匹配
            </Typography.Text>
          </Space>
          <Space>
            <Button
              onClick={() => {
                const defaults = defaultLedgerLookupState(kind);
                form.setFieldsValue(defaults);
                onStateChange(defaults);
              }}
            >
              重置
            </Button>
            <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>
              {isAddress ? '查找关联策略' : '查找端口策略'}
            </Button>
          </Space>
        </div>
      </Form>
      {result === undefined ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="提交条件后，按原生规则顺序查看匹配结果"
        />
      ) : (
        <>
          <div className="fw-ledger-result-meta">
            <Space>
              <Typography.Text strong>
                找到 {new Set(result.map((item) => item.rule.id)).size} 条策略
              </Typography.Text>
              <Tag>{result.length} 项字段匹配</Tag>
            </Space>
            <Typography.Text type="secondary">
              配置匹配不等于访问已经放行
            </Typography.Text>
          </div>
          <Table<LedgerMatch>
            rowKey={(item) => `${item.rule.id}:${item.field}:${item.value.key}`}
            dataSource={result}
            size="middle"
            pagination={{ pageSize: 8, hideOnSinglePage: true }}
            scroll={{ x: 860 }}
            locale={{ emptyText: '当前条件没有匹配到确定的配置值' }}
            columns={[
              {
                title: '顺序 / 策略',
                width: 245,
                render: (_, item) => (
                  <div>
                    <Typography.Text type="secondary">
                      #{item.rule.position}
                    </Typography.Text>
                    <br />
                    <Button
                      type="link"
                      className="fw-ledger-rule-name"
                      onClick={() => onOpenRule(item.rule.id)}
                    >
                      {item.rule.name}
                    </Button>
                    <div className="fw-caption">
                      {item.rule.from} → {item.rule.to}
                    </div>
                  </div>
                ),
              },
              {
                title: '匹配字段',
                width: 100,
                render: (_, item) => <Tag>{fieldLabels[item.field]}</Tag>,
              },
              {
                title: '展开值 / 匹配依据',
                width: 260,
                render: (_, item) => (
                  <div>
                    <Typography.Text className="fw-code" strong>
                      {displayPolicyValue(item.value)}
                    </Typography.Text>
                    <div className="fw-caption" style={{ marginTop: 5 }}>
                      {item.reason}
                      {item.value.value.includes('<-') ? ' · 有源端口限制' : ''}
                      {item.rule.evidenceNotes?.length
                        ? ` · ${item.rule.evidenceNotes.join(' · ')}`
                        : ''}
                    </div>
                    <div className="fw-caption">
                      {item.value.origins
                        .map((origin) => origin.objectName)
                        .join('、') || '规则内联范围'}
                    </div>
                  </div>
                ),
              },
              {
                title: '动作',
                width: 95,
                render: (_, item) => (
                  <Tag color={policyAction(item.rule).color}>
                    {policyAction(item.rule).label}
                  </Tag>
                ),
              },
              {
                title: '操作',
                width: 130,
                fixed: 'right',
                render: (_, item) => (
                  <Button
                    type="link"
                    onClick={() => onExpand(item.rule.id, item.field)}
                  >
                    查看全部与来源
                  </Button>
                ),
              },
            ]}
          />
        </>
      )}
    </Card>
  );
}
