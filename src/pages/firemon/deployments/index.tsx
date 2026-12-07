import {
  ArrowLeftOutlined,
  FileProtectOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { history, useAccess, useLocation } from '@umijs/max';
import { Alert, Button, Card, Result, Space, Tag } from 'antd';
import {
  type ChangeOrder,
  statusColors,
  statusLabels,
} from '@/services/motor/firemon/change-workflow';
import FiremonPage from '../components/FiremonPage';
import { useChangeWorkspace } from '../components/useChangeWorkspace';
import DeploymentDetails from './components/DeploymentDetails';
import DeploymentQueue, {
  type QueueFilter,
} from './components/DeploymentQueue';
import './style.less';

export default function FiremonDeployments() {
  const workspace = useChangeWorkspace();
  const access = useAccess();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const orderId = params.get('orderId');
  const selected = orderId
    ? workspace.orders.find((order) => order.id === orderId)
    : undefined;
  const rawFilter = params.get('status') ?? 'all';
  const filter: QueueFilter = [
    'all',
    'queued',
    'running',
    'attention',
    'finished',
  ].includes(rawFilter)
    ? (rawFilter as QueueFilter)
    : 'all';
  const keyword = params.get('keyword') ?? '';
  const canViewAll = workspace.actor?.changeOrderScope === 'all';
  const onlyMine = !canViewAll || params.get('requester') === 'mine';
  const isReadOnly = Boolean(
    selected && selected.requester.id !== workspace.actor?.id,
  );
  const updateParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    history.push(`/firemon/deployments${next.size ? `?${next}` : ''}`);
  };
  const open = (order: ChangeOrder) => updateParams({ orderId: order.id });
  const back = () => updateParams({ orderId: null });
  const create = () => history.push('/firemon/policies/design');
  const openApproval = (id: string) =>
    history.push(`/firemon/approvals?${new URLSearchParams({ orderId: id })}`);
  const queueOrders = workspace.orders.filter(
    (order) =>
      Boolean(order.approval) &&
      (!onlyMine || order.requester.id === workspace.actor?.id),
  );
  return (
    <FiremonPage
      title={selected ? `工单执行 · ${selected.number}` : '下发队列'}
      subTitle={
        selected
          ? selected.title
          : '按工单组织执行任务，分别跟踪下发进度与验证结果'
      }
      breadcrumb={{
        items: [
          { title: '网络安全' },
          {
            title: selected ? (
              <Button type="link" style={{ padding: 0 }} onClick={back}>
                下发队列
              </Button>
            ) : (
              '下发队列'
            ),
          },
          ...(selected ? [{ title: selected.number }] : []),
        ],
      }}
      extra={
        orderId ? (
          <Space>
            {isReadOnly && <Tag>他人工单 · 只读</Tag>}
            {selected && (
              <Tag color={statusColors[selected.status]}>
                {statusLabels[selected.status]}
              </Tag>
            )}
            <Button icon={<ArrowLeftOutlined />} onClick={back}>
              返回下发队列
            </Button>
          </Space>
        ) : (
          <Space>
            <Button
              icon={<FileProtectOutlined />}
              onClick={() => history.push('/firemon/approvals')}
            >
              查看审批工单
            </Button>
            {access.canFiremonSubmit && (
              <Button type="primary" icon={<PlusOutlined />} onClick={create}>
                申请策略开通
              </Button>
            )}
          </Space>
        )
      }
    >
      <div className="firemon-deployments">
        {workspace.notice && (
          <Alert
            showIcon
            type="warning"
            title={workspace.notice}
            style={{ marginBottom: 16 }}
          />
        )}
        {workspace.isLoading ? (
          <Card loading variant="borderless" />
        ) : workspace.error ? (
          <Result
            status="error"
            title="工单加载失败"
            subTitle={workspace.error.message}
          />
        ) : orderId && !selected ? (
          <Result
            status="404"
            title="未找到此工单"
            subTitle="请检查工单链接，或返回当前用户的下发队列。"
            extra={
              <Button type="primary" onClick={back}>
                返回下发队列
              </Button>
            }
          />
        ) : selected && !selected.approval ? (
          <Result
            status="info"
            title="工单尚未进入下发队列"
            subTitle="当前申请需要确认后才能创建下发任务。"
            extra={
              <Button type="primary" onClick={() => openApproval(selected.id)}>
                查看本工单审批
              </Button>
            }
          />
        ) : selected ? (
          <DeploymentDetails
            key={`${workspace.actor?.id ?? 0}-${selected.id}`}
            order={selected}
            workspace={workspace}
            onApproval={() => openApproval(selected.id)}
            onOpen={open}
          />
        ) : (
          <DeploymentQueue
            orders={queueOrders}
            filter={filter}
            keyword={keyword}
            canViewAll={canViewAll}
            onlyMine={onlyMine}
            actorId={workspace.actor?.id}
            onOnlyMineChange={(checked) =>
              updateParams({ requester: checked ? 'mine' : null })
            }
            onFilter={(value) =>
              updateParams({ status: value === 'all' ? null : value })
            }
            onSearch={(value) =>
              updateParams({ keyword: value.trim() || null })
            }
            onOpen={open}
            onCreate={access.canFiremonSubmit ? create : undefined}
          />
        )}
      </div>
    </FiremonPage>
  );
}
