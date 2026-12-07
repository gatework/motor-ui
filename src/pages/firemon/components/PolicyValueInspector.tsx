import './policy-values.less';
import {
  Alert,
  Button,
  Input,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { useState } from 'react';
import {
  deduplicateValues,
  fieldLabels,
  type LedgerRule,
  type PolicyField,
  type PolicyValue,
} from '@/services/motor/firemon/policy-ledger';
import CopyAction from './CopyAction';
import { displayPolicyValue, resolutionLabels } from './PolicyValueCell';

/** Drawer body, so the caller keeps a single details/navigation surface. */
export default function PolicyValueInspector({
  rule,
  field,
  onOpenObject,
}: {
  rule: LedgerRule;
  field: PolicyField;
  onOpenObject?: (objectId: number) => void;
}) {
  const [keyword, setKeyword] = useState('');
  const values = deduplicateValues(rule.fields[field]);
  const visible = values.filter((value) =>
    `${value.value} ${value.origins.map((origin) => origin.path.join(' ')).join(' ')}`
      .toLowerCase()
      .includes(keyword.toLowerCase()),
  );
  const unresolved = values.filter(
    (value) => value.resolution !== 'exact' && value.resolution !== 'any',
  );
  const origins = rule.definitions[field].map((name) => {
    const linkedValues = values.filter(
      (value) =>
        value.origins.some((origin) => origin.path[0] === name) ||
        value.value === name.toUpperCase(),
    );
    const source = linkedValues
      .flatMap((value) => value.origins)
      .find((origin) => origin.path[0] === name);
    return { name, objectId: source?.pathIds[0], values: linkedValues };
  });
  const objectLink = (name: string, id?: number) => (
    <span className="fw-policy-origin-copy fw-copy-host">
      {id && onOpenObject ? (
        <Button
          type="link"
          size="small"
          className="fw-policy-origin-link"
          onClick={() => onOpenObject(id)}
        >
          {name}
        </Button>
      ) : (
        <span className="fw-code">{name}</span>
      )}
      <CopyAction text={name} label={`复制对象名称 ${name}`} />
    </span>
  );
  return (
    <div>
      <Space wrap>
        <Tag color="blue">{fieldLabels[field]}</Tag>
        <Typography.Text strong>{rule.name}</Typography.Text>
        <Tag>#{rule.position}</Tag>
      </Space>
      <div className="fw-ledger-inspector-summary">
        <div>
          <strong>{values.length}</strong>
          <span>实际值（已去重）</span>
        </div>
        <div>
          <strong>{rule.definitions[field].length}</strong>
          <span>规则引用对象</span>
        </div>
        <div>
          <strong>{unresolved.length}</strong>
          <span>动态或未解析项</span>
        </div>
      </div>
      <Typography.Paragraph type="secondary">
        查看这条规则实际包含的地址或服务，点击对象名称可继续查看配置。
        相同值合并显示，所有引用路径保留；网段、域名和动态条件按原配置显示。
      </Typography.Paragraph>
      {!!rule.evidenceNotes?.length && (
        <Alert
          type="info"
          showIcon
          title="匹配依据"
          description={rule.evidenceNotes.join(' · ')}
        />
      )}
      <Tabs
        defaultActiveKey="values"
        items={[
          {
            key: 'values',
            label: `解析值 ${values.length}`,
            children: (
              <>
                <div className="fw-policy-inspector-toolbar">
                  <Input.Search
                    aria-label={`搜索${fieldLabels[field]}解析值`}
                    placeholder="搜索 IP、端口、对象名或组路径"
                    allowClear
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                  />
                  <CopyAction
                    text={visible.map(displayPolicyValue).join('\n')}
                    label={`复制${keyword ? '筛选结果' : '全部'} ${visible.length} 项`}
                    className="fw-copy-always"
                    disabled={visible.length === 0}
                  />
                </div>
                <Table<PolicyValue>
                  rowKey="key"
                  dataSource={visible}
                  size="middle"
                  pagination={{ pageSize: 8, hideOnSinglePage: true }}
                  scroll={{ x: 660 }}
                  columns={[
                    {
                      title:
                        field === 'service' ? '协议 / 端口' : '地址 / 范围',
                      width: 190,
                      render: (_, value) => (
                        <div>
                          <div className="fw-policy-value-line fw-copy-host">
                            <Typography.Text className="fw-code" strong>
                              {displayPolicyValue(value)}
                            </Typography.Text>
                            <CopyAction
                              text={displayPolicyValue(value)}
                              label={`复制${fieldLabels[field]} ${displayPolicyValue(value)}`}
                            />
                          </div>
                          <div style={{ marginTop: 5 }}>
                            <Tag
                              color={
                                value.resolution === 'exact'
                                  ? 'default'
                                  : 'gold'
                              }
                            >
                              {resolutionLabels[value.resolution]}
                            </Tag>
                          </div>
                        </div>
                      ),
                    },
                    {
                      title: '引用对象 / 所属组',
                      render: (_, value) => (
                        <Space orientation="vertical" size={8}>
                          {value.origins.length ? (
                            value.origins.map((origin) => (
                              <div
                                key={`${origin.objectId}-${origin.path.join('/')}`}
                              >
                                {objectLink(origin.objectName, origin.objectId)}
                                <div className="fw-caption fw-policy-origin-path">
                                  {origin.path.length > 1
                                    ? origin.path.join(' → ')
                                    : '规则直接引用'}
                                </div>
                              </div>
                            ))
                          ) : (
                            <Typography.Text type="secondary">
                              规则内联范围
                            </Typography.Text>
                          )}
                        </Space>
                      ),
                    },
                  ]}
                  locale={{ emptyText: '当前筛选没有匹配值' }}
                />
              </>
            ),
          },
          {
            key: 'objects',
            label: `引用对象 ${origins.length}`,
            children: (
              <Table
                rowKey="name"
                size="middle"
                dataSource={origins}
                pagination={false}
                columns={[
                  {
                    title: '规则中引用的对象',
                    render: (_, origin) =>
                      objectLink(origin.name, origin.objectId),
                  },
                  {
                    title: '实际值数量',
                    width: 120,
                    render: (_, origin) => origin.values.length,
                  },
                  {
                    title: '内容摘要',
                    render: (_, origin) => (
                      <span className="fw-code">
                        {origin.values
                          .slice(0, 3)
                          .map(displayPolicyValue)
                          .join('、')}
                        {origin.values.length > 3
                          ? ` … 共 ${origin.values.length} 项`
                          : ''}
                      </span>
                    ),
                  },
                ]}
              />
            ),
          },
        ]}
      />
      {unresolved.length > 0 && (
        <Alert
          style={{ marginTop: 16 }}
          showIcon
          type="info"
          title="部分条件会随设备运行状态变化"
          description="域名地址随 DNS 变化，动态组取决于实际成员，application-default 取决于识别到的应用。请结合设备运行状态核对这些项。"
        />
      )}
    </div>
  );
}
