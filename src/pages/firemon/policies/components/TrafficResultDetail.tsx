import {
  Alert,
  Checkbox,
  Collapse,
  Descriptions,
  Drawer,
  Empty,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type {
  TrafficProposal,
  TrafficRowAnalysis,
} from '@/services/motor/firemon/traffic-batch-types';
import CopyAction from '../../components/CopyAction';
import { useFiremonVariables } from '../../components/FiremonPage';

export const trafficStatus = {
  existing: {
    label: '已有策略',
    color: 'success',
    hint: '配置已覆盖，无需新增',
  },
  add: { label: '建议新增', color: 'blue', hint: '为未覆盖的范围新增规则' },
  modify: {
    label: '建议修改',
    color: 'gold',
    hint: '核对差异后，明确接受修改',
  },
  review: {
    label: '待核实',
    color: 'orange',
    hint: '证据不足，不进入设计候选',
  },
} as const;

function Values({ values }: { values: string[] }) {
  return values.length ? (
    <div className="fw-traffic-full-values">
      {values.map((value) => (
        <code key={value}>{value}</code>
      ))}
    </div>
  ) : (
    <span className="fw-caption">—</span>
  );
}

function ProposalDiff({ proposal }: { proposal: TrafficProposal }) {
  return (
    <>
      <Typography.Paragraph type="secondary">
        {proposal.reason}
      </Typography.Paragraph>
      <div className="fw-traffic-diff-scroll">
        <table
          className="fw-traffic-diff-table"
          aria-label={`${proposal.ruleName} 变更差异`}
        >
          <thead>
            <tr>
              <th scope="col">字段</th>
              <th scope="col">保留</th>
              <th scope="col">新增</th>
              <th scope="col">移除</th>
            </tr>
          </thead>
          <tbody>
            {proposal.diff.map((item) => (
              <tr key={item.field}>
                <th scope="row">
                  {
                    {
                      source: '源 IP',
                      destination: '目的 IP',
                      service: '服务',
                    }[item.field]
                  }
                </th>
                <td>
                  <Values values={item.retained} />
                </td>
                <td className="fw-traffic-diff-added">
                  <Values values={item.added} />
                </td>
                <td
                  className={
                    item.removed.length ? 'fw-traffic-diff-removed' : ''
                  }
                >
                  <Values values={item.removed} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Descriptions
        className="fw-traffic-conditions"
        size="small"
        column={{ xs: 1, sm: 2 }}
        items={[
          {
            key: 'zone',
            label: '区域',
            children: `${proposal.conditions.sourceZone} → ${proposal.conditions.destinationZone}`,
          },
          {
            key: 'app',
            label: '应用条件',
            children: proposal.conditions.application,
          },
          { key: 'nat', label: 'NAT', children: proposal.conditions.nat },
          {
            key: 'routing',
            label: '路径依据',
            children: proposal.conditions.routing,
          },
          ...(proposal.insertBeforeRuleId
            ? [
                {
                  key: 'position',
                  label: '插入位置',
                  children: `规则 #${proposal.insertBeforeRuleId} 之前`,
                },
              ]
            : []),
        ]}
      />
      {proposal.uncoveredCombinations.length > 1 && (
        <Typography.Paragraph
          type="secondary"
          className="fw-traffic-slice-note"
        >
          本建议保留 {proposal.uncoveredCombinations.length}{' '}
          个独立流量切片，设计交接不将不相关源目合并放大。
        </Typography.Paragraph>
      )}
    </>
  );
}

type Props = {
  row?: TrafficRowAnalysis;
  rowNumber?: number;
  acceptedModificationIds: string[];
  onAccept: (proposalId: string, accepted: boolean) => void;
  onClose: () => void;
  disabled?: boolean;
};

export default function TrafficResultDetail({
  row,
  rowNumber,
  acceptedModificationIds,
  onAccept,
  onClose,
  disabled,
}: Props) {
  const variables = useFiremonVariables();
  return (
    <Drawer
      title={row ? `第 ${rowNumber} 行 · 查询与设计依据` : '查询与设计依据'}
      open={Boolean(row)}
      onClose={onClose}
      size={Math.min(
        900,
        typeof window === 'undefined' ? 900 : window.innerWidth,
      )}
      destroyOnHidden
      rootStyle={variables}
      className="fw-traffic-detail"
      extra={
        row && (
          <Tag color={trafficStatus[row.status].color}>
            {trafficStatus[row.status].label}
          </Tag>
        )
      }
    >
      {row && (
        <>
          <Space wrap size={[4, 8]}>
            <Tag>Motor 配置快照</Tag>
            <Tag color="blue">设备内配置匹配</Tag>
          </Space>
          <Typography.Paragraph className="fw-traffic-detail-lead">
            {row.reasons.join(' ') || trafficStatus[row.status].hint}
          </Typography.Paragraph>
          <div className="fw-traffic-detail-input">
            <div>
              <span>源 IP</span>
              <Values values={row.normalized?.sources ?? [row.input.source]} />
            </div>
            <div>
              <span>目的 IP</span>
              <Values
                values={row.normalized?.destinations ?? [row.input.destination]}
              />
            </div>
            <div>
              <span>服务</span>
              <Values
                values={
                  row.normalized?.services ?? [
                    row.input.ports || row.input.protocol.toUpperCase(),
                  ]
                }
              />
            </div>
          </div>
          <Tabs
            defaultActiveKey={row.proposals.length ? 'diff' : 'evidence'}
            items={[
              {
                key: 'diff',
                label: `变更差异${row.proposals.length ? ` · ${row.proposals.length}` : ''}`,
                children: row.proposals.length ? (
                  <Collapse
                    defaultActiveKey={[row.proposals[0].id]}
                    items={row.proposals.map((proposal) => ({
                      key: proposal.id,
                      label: (
                        <Space wrap>
                          <Tag
                            color={proposal.kind === 'modify' ? 'gold' : 'blue'}
                          >
                            {proposal.kind === 'modify' ? '修改' : '新增'}
                          </Tag>
                          <Typography.Text strong>
                            {proposal.ruleName}
                          </Typography.Text>
                        </Space>
                      ),
                      children: (
                        <>
                          <ProposalDiff proposal={proposal} />
                          {proposal.requiresAcceptance && (
                            <div className="fw-traffic-accept">
                              <Checkbox
                                checked={acceptedModificationIds.includes(
                                  proposal.id,
                                )}
                                disabled={disabled}
                                onChange={(event) =>
                                  onAccept(proposal.id, event.target.checked)
                                }
                                aria-label={`接受修改 ${proposal.ruleName}`}
                              >
                                我已核对保留、新增与移除范围，接受此修改
                              </Checkbox>
                            </div>
                          )}
                        </>
                      ),
                    }))}
                  />
                ) : (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      row.status === 'existing'
                        ? '已有配置覆盖，不重复生成变更'
                        : '待核实需求不生成变更候选'
                    }
                  />
                ),
              },
              {
                key: 'evidence',
                label: `规则证据 · ${row.matches.length}`,
                children: row.matches.length ? (
                  <Collapse
                    defaultActiveKey={[String(row.matches[0].ruleId)]}
                    items={row.matches.map((match) => ({
                      key: String(match.ruleId),
                      label: (
                        <Space wrap>
                          <span className="fw-code">#{match.position}</span>
                          <Typography.Text strong>
                            {match.ruleName}
                          </Typography.Text>
                          <Tag
                            color={
                              match.action === 'allow' ? 'success' : 'error'
                            }
                          >
                            {match.action === 'allow' ? '允许' : '拒绝'}
                          </Tag>
                          <Tag>
                            {match.status === 'enabled' ? '启用' : '停用'}
                          </Tag>
                        </Space>
                      ),
                      children: (
                        <>
                          <div className="fw-traffic-evidence-heading">
                            <span className="fw-caption">
                              规则 #{match.ruleId} · 独立评审证据
                            </span>
                            <CopyAction
                              text={[
                                `规则 ${match.ruleName}`,
                                `源 IP: ${match.sources.join(', ')}`,
                                `目的 IP: ${match.destinations.join(', ')}`,
                                `服务: ${match.services.join(', ')}`,
                                `动作: ${match.action}`,
                                `状态: ${match.status}`,
                                ...match.notes,
                              ].join('\n')}
                              label={`复制规则 ${match.ruleName} 的结构化证据`}
                              tooltip="复制完整结构化证据"
                              className="fw-copy-always"
                            />
                          </div>
                          <Descriptions
                            size="small"
                            column={1}
                            items={[
                              {
                                key: 'source',
                                label: '源 IP',
                                children: <Values values={match.sources} />,
                              },
                              {
                                key: 'destination',
                                label: '目的 IP',
                                children: (
                                  <Values values={match.destinations} />
                                ),
                              },
                              {
                                key: 'service',
                                label: '服务',
                                children: <Values values={match.services} />,
                              },
                              {
                                key: 'notes',
                                label: '匹配说明',
                                children: match.notes.map((note) => (
                                  <div key={`${match.ruleId}-${note}`}>
                                    {note}
                                  </div>
                                )),
                              },
                            ]}
                          />
                        </>
                      ),
                    }))}
                  />
                ) : (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="当前范围没有可引用的规则证据"
                  />
                ),
              },
              {
                key: 'combinations',
                label: `访问组合 · ${row.coverage.total}`,
                children: (
                  <>
                    <div className="fw-traffic-coverage-line">
                      <span>已覆盖 {row.coverage.covered}</span>
                      <span>部分覆盖 {row.coverage.partial}</span>
                      <span>未覆盖 {row.coverage.uncovered}</span>
                      <span>待核实 {row.coverage.review}</span>
                    </div>
                    <Table
                      rowKey="id"
                      size="small"
                      dataSource={row.combinations}
                      pagination={{
                        pageSize: 8,
                        showSizeChanger: false,
                        hideOnSinglePage: true,
                      }}
                      scroll={{ x: 650 }}
                      columns={[
                        {
                          title: '源 IP',
                          dataIndex: 'source',
                          render: (value: string) => <code>{value}</code>,
                        },
                        {
                          title: '目的 IP',
                          dataIndex: 'destination',
                          render: (value: string) => <code>{value}</code>,
                        },
                        {
                          title: '服务',
                          dataIndex: 'service',
                          render: (value: string) => <code>{value}</code>,
                        },
                        {
                          title: '配置结论',
                          dataIndex: 'status',
                          render: (
                            value:
                              | 'covered'
                              | 'partial'
                              | 'uncovered'
                              | 'review',
                          ) => (
                            <Tag
                              color={
                                {
                                  covered: 'success',
                                  partial: 'gold',
                                  uncovered: 'blue',
                                  review: 'orange',
                                }[value]
                              }
                            >
                              {
                                {
                                  covered: '已覆盖',
                                  partial: '部分覆盖',
                                  uncovered: '未覆盖',
                                  review: '待核实',
                                }[value]
                              }
                            </Tag>
                          ),
                        },
                      ]}
                      expandable={{
                        expandedRowRender: (combination) => (
                          <div className="fw-traffic-slices">
                            {(
                              ['covered', 'uncovered', 'review'] as const
                            ).flatMap((kind) =>
                              combination[kind].map((slice) => (
                                <div
                                  key={`${kind}-${slice.source}-${slice.destination}-${slice.service}-${slice.reason}`}
                                >
                                  <Tag>
                                    {
                                      {
                                        covered: '覆盖范围',
                                        uncovered: '缺口范围',
                                        review: '待核实范围',
                                      }[kind]
                                    }
                                  </Tag>
                                  <code>
                                    {slice.source} → {slice.destination} ·{' '}
                                    {slice.service}
                                  </code>
                                  <div className="fw-caption">
                                    {slice.reason}
                                  </div>
                                </div>
                              )),
                            )}
                          </div>
                        ),
                      }}
                    />
                  </>
                ),
              },
            ]}
          />
          <Alert
            className="fw-traffic-detail-boundary"
            type="info"
            showIcon
            title="配置匹配不等于端到端可达"
            description="结果依据所选配置快照的策略、路由与 NAT 证据。"
          />
        </>
      )}
    </Drawer>
  );
}
