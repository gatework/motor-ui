import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Space,
  Steps,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { LifecycleJob } from '@/services/motor/firemon/governance-api';
import {
  type ExceptionState,
  exceptionLabels,
  type RiskException,
} from '@/services/motor/firemon/risk-governance';
import { useFiremonVariables } from '../components/FiremonPage';
import { clockLabel, exceptionColor, ValueLines } from './RiskPresentation';

export type CleanupCandidate = {
  id: string;
  target: string;
  type: string;
  reason: string;
  state: string;
  objectId?: number;
  ruleId?: number;
};

export function ExceptionDetails({
  currentException,
  state,
  policyName,
  onClose,
}: {
  currentException?: RiskException;
  state: ExceptionState;
  policyName?: string;
  onClose: () => void;
}) {
  const variables = useFiremonVariables();
  return (
    <Drawer
      title="例外详情"
      open={Boolean(currentException)}
      onClose={onClose}
      size={760}
      rootStyle={variables}
    >
      {currentException && (
        <>
          <Space wrap>
            <Tag>{currentException.id}</Tag>
            <Tag color={exceptionColor[state]}>{exceptionLabels[state]}</Tag>
            <Tag color="blue">冻结解析范围</Tag>
          </Space>
          <Typography.Title level={4}>
            {currentException.title}
          </Typography.Title>
          <Descriptions
            column={1}
            bordered
            size="small"
            items={[
              {
                key: 'control',
                label: '适用检查',
                children: `${currentException.controlId} · v${currentException.controlVersion}`,
              },
              {
                key: 'policy',
                label: '策略',
                children: policyName,
              },
              {
                key: 'owner',
                label: '责任人',
                children: currentException.owner,
              },
              {
                key: 'time',
                label: '有效期',
                children: `${clockLabel(currentException.startsAt)} 至 ${clockLabel(currentException.endsAt)}（北京时间）`,
              },
              {
                key: 'reason',
                label: '批准依据',
                children: currentException.reason,
              },
            ]}
          />
          <Card
            title="批准的访问范围"
            size="small"
            className="risk-evidence-card"
          >
            <div className="risk-scope-grid">
              <div>
                <div className="risk-scope-label">源地址</div>
                <ValueLines values={currentException.sourceNetworks} />
              </div>
              <div>
                <div className="risk-scope-label">目的地址</div>
                <ValueLines values={currentException.destinationNetworks} />
              </div>
              <div>
                <div className="risk-scope-label">服务</div>
                <ValueLines values={currentException.services} />
              </div>
            </div>
          </Card>
          <Alert
            style={{ marginTop: 20 }}
            showIcon
            type={state === 'active' ? 'info' : 'warning'}
            title={
              state === 'active'
                ? '只排除这项检查中的匹配流量'
                : '当前例外不参与风险排除'
            }
            description={
              state === 'review'
                ? '检查规则版本或策略语义已变化，需要重新复核批准范围。'
                : '例外不修改设备策略；生效前、到期后或撤销后，访问重新参与发现。'
            }
          />
        </>
      )}
    </Drawer>
  );
}

export function ConvergencePlanDrawer({
  open,
  busy,
  savedJob,
  candidates,
  snapshotId,
  onClose,
  onSave,
}: {
  open: boolean;
  busy: boolean;
  savedJob?: LifecycleJob;
  candidates: CleanupCandidate[];
  snapshotId: number;
  onClose: () => void;
  onSave: () => void;
}) {
  const variables = useFiremonVariables();
  return (
    <Drawer
      title="收敛计划"
      open={open}
      onClose={onClose}
      size={800}
      rootStyle={variables}
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>返回候选</Button>
          {!savedJob && (
            <Button type="primary" loading={busy} onClick={onSave}>
              保存待复核计划
            </Button>
          )}
        </Space>
      }
    >
      <Steps
        size="small"
        current={1}
        items={[
          { title: '选择候选' },
          { title: '范围复核' },
          { title: '等价验证' },
          { title: '变更审批' },
        ]}
      />
      <Typography.Title level={4} style={{ marginTop: 28 }}>
        明确选择的 {candidates.length} 项变更
      </Typography.Title>
      <Table<CleanupCandidate>
        rowKey="id"
        pagination={false}
        dataSource={candidates}
        columns={[
          { title: '目标', dataIndex: 'target' },
          { title: '操作', dataIndex: 'type' },
          { title: '依据', dataIndex: 'reason' },
        ]}
      />
      {savedJob && (
        <Alert
          style={{ marginTop: 16 }}
          showIcon
          type={
            savedJob.result?.verified
              ? 'success'
              : savedJob.status === 'failed' || savedJob.result?.blocked
                ? 'warning'
                : 'info'
          }
          title={
            savedJob.result?.verified
              ? '已完成离线等价验证'
              : savedJob.status === 'failed' || savedJob.result?.blocked
                ? '计划未通过验证'
                : '正在验证收敛计划'
          }
          description={savedJob.result?.verifyError || savedJob.errorCode}
        />
      )}
      {savedJob?.result?.verified && savedJob.result.script && (
        <Card
          title="已验证变更与回退"
          size="small"
          className="risk-evidence-card"
        >
          <Typography.Text>变更命令</Typography.Text>
          <pre>{savedJob.result.script.commands?.join('\n')}</pre>
          <Typography.Text>回退命令</Typography.Text>
          <pre>{savedJob.result.script.rollback?.join('\n')}</pre>
        </Card>
      )}
      <Card title="复核要求" size="small" className="risk-evidence-card">
        <Descriptions
          column={1}
          size="small"
          items={[
            {
              key: 'baseline',
              label: '证据基线',
              children: `快照 #${snapshotId}`,
            },
            {
              key: 'verify',
              label: '等价性',
              children:
                '核对清理前后允许 / 拒绝集合保持，确认对象全部用途与规则停用原因',
            },
            {
              key: 'change',
              label: '变更边界',
              children:
                '本计划只含明确选择的候选；高风险整改项不自动转成删除操作',
            },
            {
              key: 'approval',
              label: '后续步骤',
              children: '通过验证后进入独立审批、执行窗口与变更后复核',
            },
          ]}
        />
      </Card>
    </Drawer>
  );
}
