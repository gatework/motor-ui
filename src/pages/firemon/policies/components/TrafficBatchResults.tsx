import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  EditOutlined,
  FileAddOutlined,
  QuestionCircleOutlined,
} from '@ant-design/icons';
import {
  Button,
  Card,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import { useState } from 'react';
import type {
  TrafficAnalysisStatus,
  TrafficBatchAnalysis,
  TrafficRowAnalysis,
} from '@/services/motor/firemon/traffic-batch-types';
import TrafficResultDetail, { trafficStatus } from './TrafficResultDetail';

type Props = {
  analysis: TrafficBatchAnalysis;
  selectedRowIds: string[];
  acceptedModificationIds: string[];
  onSelect: (ids: string[]) => void;
  onAccept: (proposalId: string, accepted: boolean) => void;
  onCreateDesign: () => void;
  canDesign: boolean;
  creating: boolean;
};

function ValueSummary({
  values,
  onExpand,
}: {
  values: string[];
  onExpand: () => void;
}) {
  return (
    <div className="fw-traffic-value-summary">
      {values.slice(0, 3).map((value) => (
        <code key={value}>{value}</code>
      ))}
      {values.length > 3 && (
        <Button type="link" size="small" onClick={onExpand}>
          + {values.length - 3} 项
        </Button>
      )}
    </div>
  );
}

export default function TrafficBatchResults({
  analysis,
  selectedRowIds,
  acceptedModificationIds,
  onSelect,
  onAccept,
  onCreateDesign,
  canDesign,
  creating,
}: Props) {
  const { token } = theme.useToken();
  const [filter, setFilter] = useState<TrafficAnalysisStatus | 'all'>('all');
  const [detailId, setDetailId] = useState<string>();
  const detail = analysis.rows.find((row) => row.rowId === detailId);
  const colors = {
    existing: token.colorSuccess,
    add: token.colorPrimary,
    modify: token.colorWarning,
    review: token.colorWarning,
  };
  const icons = {
    existing: <CheckCircleOutlined aria-hidden />,
    add: <FileAddOutlined aria-hidden />,
    modify: <EditOutlined aria-hidden />,
    review: <QuestionCircleOutlined aria-hidden />,
  };
  const selectionReason = (row: TrafficRowAnalysis) => {
    if (row.status === 'existing') return '已有配置覆盖，不重复生成变更';
    if (row.status === 'review') return '待核实需求不能进入设计';
    if (
      row.proposals.some(
        (proposal) =>
          proposal.requiresAcceptance &&
          !acceptedModificationIds.includes(proposal.id),
      )
    )
      return '请先打开差异并明确接受修改';
    if (!canDesign) return '当前账号没有策略设计权限';
    return undefined;
  };
  return (
    <section className="fw-traffic-results" aria-label="批量查询结果">
      <div className="fw-traffic-results-heading">
        <div>
          <Typography.Title level={5}>查询结果</Typography.Title>
          <span className="fw-caption">
            {analysis.summary.total} 条需求 · {analysis.summary.combinations}{' '}
            个访问组合
          </span>
        </div>
        <Tooltip title="当前按所选设备配置查询；路径、NAT等条件在详情中核对。">
          <Typography.Text type="secondary" className="fw-caption">
            设备配置匹配
          </Typography.Text>
        </Tooltip>
      </div>
      <Card
        variant="borderless"
        className="fw-traffic-result-card"
        styles={{ body: { padding: 0 } }}
      >
        <fieldset
          className="fw-traffic-status-grid"
          aria-label="按查询结论筛选"
        >
          {(['existing', 'add', 'modify', 'review'] as const).map((status) => (
            <button
              key={status}
              type="button"
              className={`fw-traffic-status-card ${filter === status ? 'is-selected' : ''}`}
              style={{
                borderColor: filter === status ? colors[status] : undefined,
              }}
              aria-label={`${trafficStatus[status].label} ${analysis.summary[status]} 条`}
              title={trafficStatus[status].hint}
              aria-pressed={filter === status}
              onClick={() => setFilter(filter === status ? 'all' : status)}
            >
              <span className="fw-traffic-status-label">
                <span style={{ color: colors[status] }}>{icons[status]}</span>
                {trafficStatus[status].label}
              </span>
              <strong>{analysis.summary[status]}</strong>
            </button>
          ))}
          <Button
            className="fw-traffic-filter-reset"
            type="text"
            size="small"
            disabled={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            全部
          </Button>
        </fieldset>
        <Table<TrafficRowAnalysis>
          rowKey="rowId"
          dataSource={analysis.rows.filter(
            (row) => filter === 'all' || row.status === filter,
          )}
          pagination={{
            pageSize: 10,
            hideOnSinglePage: true,
            showSizeChanger: false,
          }}
          scroll={{ x: 1090 }}
          tableLayout="fixed"
          size="middle"
          rowSelection={{
            selectedRowKeys: selectedRowIds,
            preserveSelectedRowKeys: true,
            onChange: (keys) => onSelect(keys.map(String)),
            getCheckboxProps: (row) => ({
              disabled: Boolean(selectionReason(row)) || creating,
              'aria-label': `选择第 ${analysis.rows.findIndex((item) => item.rowId === row.rowId) + 1} 行需求`,
            }),
            renderCell: (_checked, row, _index, node) => (
              <Tooltip title={selectionReason(row)}>{node}</Tooltip>
            ),
          }}
          columns={[
            {
              title: '#',
              width: 45,
              key: 'number',
              render: (_, row) =>
                analysis.rows.findIndex((item) => item.rowId === row.rowId) + 1,
            },
            {
              title: '源 IP',
              key: 'source',
              width: 188,
              render: (_, row) => (
                <ValueSummary
                  values={row.normalized?.sources ?? [row.input.source]}
                  onExpand={() => setDetailId(row.rowId)}
                />
              ),
            },
            {
              title: '目的 IP',
              key: 'destination',
              width: 188,
              render: (_, row) => (
                <ValueSummary
                  values={
                    row.normalized?.destinations ?? [row.input.destination]
                  }
                  onExpand={() => setDetailId(row.rowId)}
                />
              ),
            },
            {
              title: '服务',
              key: 'service',
              width: 175,
              render: (_, row) => (
                <ValueSummary
                  values={
                    row.normalized?.services ?? [
                      row.input.ports || row.input.protocol.toUpperCase(),
                    ]
                  }
                  onExpand={() => setDetailId(row.rowId)}
                />
              ),
            },
            {
              title: '查询结论',
              key: 'status',
              width: 320,
              render: (_, row) => (
                <div className="fw-traffic-result-conclusion">
                  <Tag color={trafficStatus[row.status].color}>
                    {trafficStatus[row.status].label}
                  </Tag>
                  <Typography.Text
                    type="secondary"
                    className="fw-traffic-result-hint"
                  >
                    {trafficStatus[row.status].hint}
                  </Typography.Text>
                </div>
              ),
            },
            {
              title: '操作',
              key: 'action',
              width: 110,
              render: (_, row) => (
                <Button
                  type="link"
                  size="small"
                  aria-label={`查看第 ${analysis.rows.findIndex((item) => item.rowId === row.rowId) + 1} 行${row.status === 'modify' || row.status === 'add' ? '差异' : '证据'}`}
                  onClick={() => setDetailId(row.rowId)}
                >
                  {row.proposals.length ? '查看差异' : '查看证据'}
                </Button>
              ),
            },
          ]}
        />
        <div className="fw-traffic-design-bar">
          <div>
            <Typography.Text strong>
              已选 {selectedRowIds.length} 条需求
            </Typography.Text>
            <div className="fw-caption">按需求独立提交与确认</div>
          </div>
          <Space wrap>
            {selectedRowIds.length > 0 && (
              <Button
                type="text"
                disabled={creating}
                onClick={() => onSelect([])}
              >
                取消选择
              </Button>
            )}
            <Tooltip
              title={
                !canDesign
                  ? '当前账号没有策略设计权限'
                  : selectedRowIds.length === 0
                    ? '选择建议新增，或核对差异并接受建议修改'
                    : undefined
              }
            >
              <Button
                type="primary"
                icon={<ArrowRightOutlined aria-hidden />}
                loading={creating}
                disabled={!canDesign || selectedRowIds.length === 0}
                onClick={onCreateDesign}
              >
                申请开通
              </Button>
            </Tooltip>
          </Space>
        </div>
      </Card>
      <TrafficResultDetail
        key={detailId ?? 'closed'}
        row={detail}
        rowNumber={
          detail
            ? analysis.rows.findIndex((row) => row.rowId === detail.rowId) + 1
            : undefined
        }
        acceptedModificationIds={acceptedModificationIds}
        onAccept={onAccept}
        onClose={() => setDetailId(undefined)}
        disabled={!canDesign || creating}
      />
    </section>
  );
}
