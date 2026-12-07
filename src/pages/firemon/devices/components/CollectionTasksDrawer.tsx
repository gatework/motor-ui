import { DownOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Drawer,
  Empty,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  type CollectionBatchResult,
  collectionStatusColors,
  collectionStatusLabels,
  type DeviceCollectionTask,
  type DeviceConfigActor,
  listDeviceCollectionTasks,
  retryDeviceCollection,
} from '@/services/motor/firemon/device-config';
import { useFiremonVariables } from '../../components/FiremonPage';
import { configTime } from './config-ui';

export default function CollectionTasksDrawer({
  actor,
  open,
  batch,
  instanceId,
  canManage,
  onClose,
  onOpenRevision,
}: {
  actor: DeviceConfigActor;
  open: boolean;
  batch?: CollectionBatchResult;
  instanceId?: number;
  canManage: boolean;
  onClose: () => void;
  onOpenRevision: (instanceId: number, revisionId: string) => void;
}) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const variables = useFiremonVariables();
  const { data = [], error } = useQuery({
    queryKey: ['device-config', 'tasks', actor.id],
    queryFn: async () => listDeviceCollectionTasks(actor),
    enabled: open,
    refetchInterval: (q) =>
      q.state.data?.some((t) =>
        ['queued', 'collecting', 'parsing'].includes(t.status),
      )
        ? 2000
        : false,
  });
  const rows = data.filter(
    (task) =>
      (!batch || task.batchId === batch.batchId) &&
      (instanceId === undefined || task.instanceId === instanceId),
  );
  const failures = batch?.items.filter((item) => item.error) ?? [];
  const retry = async (task: DeviceCollectionTask) => {
    try {
      await retryDeviceCollection(actor, task.id, task.instanceId);
      void queryClient.invalidateQueries({ queryKey: ['device-config'] });
      message.success(`仅重试 ${task.deviceName}，其他设备任务保持独立`);
    } catch (caught) {
      message.error(caught instanceof Error ? caught.message : '重试未创建');
    }
  };
  return (
    <Drawer
      title="配置采集任务"
      open={open}
      onClose={onClose}
      size={1040}
      styles={{ wrapper: { maxWidth: '100vw' } }}
      rootStyle={variables}
      footer={
        <div className="dc-modal-footer">
          <Typography.Text type="secondary">
            逐成员采集后解析，解析通过才建立新版本
          </Typography.Text>
          <Button onClick={onClose}>返回设备清单</Button>
        </div>
      }
    >
      <div className="dc-task-summary">
        <strong>
          {batch ? `${batch.items.length} 台逻辑防火墙` : '设备采集记录'}
        </strong>
        <Space wrap>
          <Tag color="processing">
            进行中{' '}
            {
              rows.filter((row) =>
                ['queued', 'collecting', 'parsing'].includes(row.status),
              ).length
            }
          </Tag>
          <Tag color="success">
            完成 {rows.filter((row) => row.status === 'succeeded').length}
          </Tag>
          <Tag color="warning">
            需处理{' '}
            {rows.filter((row) => ['failed', 'partial'].includes(row.status))
              .length + failures.length}
          </Tag>
        </Space>
      </div>
      {failures.length > 0 && (
        <Alert
          type="warning"
          showIcon
          title="部分设备未创建任务"
          description={failures
            .map((item) => `${item.deviceName}：${item.error}`)
            .join('；')}
          className="dc-block-gap"
        />
      )}
      {error && (
        <Alert
          type="error"
          title={error instanceof Error ? error.message : '任务载入失败'}
        />
      )}
      <Table<DeviceCollectionTask>
        rowKey={(task) => `${task.id}/${task.instanceId}`}
        dataSource={rows}
        size="middle"
        pagination={{ pageSize: 8, hideOnSinglePage: true }}
        scroll={{ x: 820 }}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无采集任务，可从设备清单发起"
            />
          ),
        }}
        expandable={{
          expandIcon: ({ expanded, onExpand, record }) => (
            <Button
              type="text"
              size="small"
              icon={expanded ? <DownOutlined /> : <RightOutlined />}
              aria-label={`${expanded ? '收起' : '展开'} ${record.deviceName} 第 ${record.attempt} 次成员结果`}
              aria-expanded={expanded}
              onClick={(event) => onExpand(record, event)}
            />
          ),
          rowExpandable: () => true,
          expandRowByClick: false,
          expandedRowRender: (task) => (
            <div className="dc-task-members">
              <Typography.Paragraph type="secondary">
                任务 {task.id} · 尝试 {task.attempt} · 发起人{' '}
                {task.requesterName}
                {task.previousTaskId ? ' · 保留前次失败记录' : ''}
              </Typography.Paragraph>
              <Table
                rowKey="id"
                size="small"
                pagination={false}
                dataSource={task.members}
                columns={[
                  { title: '物理成员', dataIndex: 'name' },
                  { title: '声明角色', dataIndex: 'declared' },
                  {
                    title: '采集 / 解析',
                    render: (_, member) => (
                      <Tag
                        color={
                          member.status === 'parsed'
                            ? 'success'
                            : member.status === 'failed'
                              ? 'error'
                              : 'processing'
                        }
                      >
                        {
                          {
                            queued: '排队',
                            collecting: '采集中',
                            collected: '配置已取得 · 待解析',
                            parsed: '解析完成',
                            failed: '失败',
                          }[member.status]
                        }
                      </Tag>
                    ),
                  },
                  {
                    title: '证据与结果',
                    render: (_, member) =>
                      member.error ? (
                        <Typography.Text type="danger">
                          {member.error}
                        </Typography.Text>
                      ) : member.report ? (
                        `${member.report.recognized} 行已识别 · ${member.report.unsupported} 行未支持`
                      ) : (
                        '尚未形成解析结果'
                      ),
                  },
                  {
                    title: '实际采集时间',
                    render: (_, member) => configTime(member.observedAt),
                  },
                ]}
              />
            </div>
          ),
        }}
        columns={[
          {
            title: '逻辑防火墙',
            width: 240,
            render: (_, task) => (
              <>
                <strong>{task.deviceName}</strong>
                <div className="dc-secondary">
                  {task.members.length} 个成员 · 尝试 {task.attempt}
                </div>
              </>
            ),
          },
          {
            title: '阶段 / 结果',
            width: 150,
            render: (_, task) => (
              <Tag color={collectionStatusColors[task.status]}>
                {collectionStatusLabels[task.status]}
              </Tag>
            ),
          },
          {
            title: '创建时间',
            dataIndex: 'createdAt',
            width: 168,
            render: (value: string) => configTime(value),
          },
          {
            title: '结果说明',
            render: (_, task) =>
              task.error ? (
                <Typography.Text type="danger">{task.error}</Typography.Text>
              ) : task.revisionId ? (
                '新配置版本已建立；对象台账尚未重建'
              ) : (
                '当前配置基线保持不变'
              ),
          },
          {
            title: '操作',
            width: 130,
            render: (_, task) => (
              <Space orientation="vertical" size={4}>
                {task.revisionId && (
                  <Button
                    type="link"
                    size="small"
                    aria-label={`查看 ${task.deviceName} 采集版本`}
                    onClick={() =>
                      onOpenRevision(task.instanceId, task.revisionId as string)
                    }
                  >
                    查看版本
                  </Button>
                )}
                {['failed', 'partial'].includes(task.status) && canManage && (
                  <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    aria-label={`重试 ${task.deviceName} 采集`}
                    disabled={data.some(
                      (entry) =>
                        entry.instanceId === task.instanceId &&
                        ['queued', 'collecting', 'parsing'].includes(
                          entry.status,
                        ),
                    )}
                    onClick={() => retry(task)}
                  >
                    重试
                  </Button>
                )}
                {!task.revisionId &&
                  !['failed', 'partial'].includes(task.status) &&
                  '—'}
              </Space>
            ),
          },
        ]}
      />
    </Drawer>
  );
}
