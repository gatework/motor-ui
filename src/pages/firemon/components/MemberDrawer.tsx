import { CloudServerOutlined, RightOutlined } from '@ant-design/icons';
import {
  Alert,
  Badge,
  Button,
  Drawer,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import { devices, memberRows } from '@/services/motor/firemon/live/catalogue';
import type { FirewallDevice } from '@/services/motor/firemon/types';
import { useFiremonVariables } from './FiremonPage';
import './inventory-experience.less';

export default function MemberDrawer({
  open,
  onClose,
  device,
  onOpenObjects,
}: {
  open: boolean;
  onClose: () => void;
  device?: FirewallDevice;
  onOpenObjects?: (instanceId: number) => void;
}) {
  const variables = useFiremonVariables();
  const rows = memberRows(
    devices.find((i) => i.instanceId === device?.instanceId),
  );
  return (
    <Drawer
      title="设备与 HA 成员"
      open={open}
      onClose={onClose}
      size={760}
      rootStyle={variables}
      styles={{ wrapper: { maxWidth: '100vw' } }}
      extra={<Tag>只读证据</Tag>}
      footer={
        <div className="fm-drawer-footer">
          <Typography.Text type="secondary">
            成员角色以本次采集时的观察为准
          </Typography.Text>
          <Space>
            <Button onClick={onClose}>返回当前工作区</Button>
            {device && onOpenObjects && (
              <Button
                type="primary"
                icon={<RightOutlined />}
                onClick={() => onOpenObjects(device.instanceId)}
              >
                查看对象
              </Button>
            )}
          </Space>
        </div>
      }
    >
      <div className="fm-detail-hero">
        <div className="fm-entity-heading">
          <span className="fm-entity-icon" aria-hidden="true">
            <CloudServerOutlined />
          </span>
          <div>
            <h2 className="fm-detail-hero-title">{device?.name}</h2>
            <div className="fm-detail-hero-subtitle">
              <span>
                {device?.vendor} · {device?.model}
              </span>
              <span>{device?.location}</span>
              <Tag color={device?.mode === '主备' ? 'blue' : 'default'}>
                {device?.mode}
              </Tag>
            </div>
          </div>
        </div>
        <div className="fm-detail-facts">
          <div className="fm-detail-fact">
            <span>策略上下文</span>
            <strong className="fw-code">{device?.context ?? '—'}</strong>
          </div>
          <div className="fm-detail-fact">
            <span>配置快照</span>
            <strong>
              {device?.snapshotId ? `#${device.snapshotId}` : '尚未采集'}
            </strong>
          </div>
          <div className="fm-detail-fact">
            <span>分析来源成员</span>
            <strong className="fw-code">
              {device?.snapshotId ? device.member : '等待配置证据'}
            </strong>
          </div>
          <div className="fm-detail-fact">
            <span>成员配置一致性</span>
            <strong>
              <Badge
                status={
                  device?.consistency === '一致'
                    ? 'success'
                    : device?.consistency === '未知' ||
                        device?.consistency === '有差异'
                      ? 'warning'
                      : 'default'
                }
                text={device?.consistency ?? '未知'}
              />
            </strong>
          </div>
        </div>
      </div>
      {device?.consistency === '未知' || device?.consistency === '有差异' ? (
        <Alert
          style={{ marginBottom: 24 }}
          type="warning"
          showIcon
          title={
            device.consistency === '未知'
              ? '成员证据不完整'
              : '成员配置存在差异'
          }
          description={
            device.consistency === '未知'
              ? '备用成员尚无有效采集证据，不能确认主备配置一致。对象查询仅使用下方标记的分析来源。'
              : '请核对成员配置与采集时间；对象查询仅使用标记的分析来源，成员差异应单独处理。'
          }
        />
      ) : null}
      <div className="fm-section-heading">
        <Space>
          <Typography.Text strong>物理成员</Typography.Text>
          <Tag>{device?.memberCount ?? 0}</Tag>
        </Space>
        <Typography.Text type="secondary">
          声明角色 / 运行观察分别记录
        </Typography.Text>
      </div>
      <Table
        rowKey="id"
        size="middle"
        pagination={false}
        scroll={{ x: 640 }}
        dataSource={rows}
        columns={[
          {
            title: '成员',
            dataIndex: 'name',
            render: (name, r) => (
              <Space orientation="vertical" size={4}>
                <strong>{name}</strong>
                {r.source && <Tag color="blue">本次分析来源</Tag>}
              </Space>
            ),
          },
          { title: '声明角色', dataIndex: 'declared' },
          {
            title: '运行观察',
            dataIndex: 'observed',
            render: (v) => (
              <Tag color={v === 'unknown' ? 'warning' : 'default'}>{v}</Tag>
            ),
          },
          {
            title: '采集',
            dataIndex: 'result',
            render: (value) => (
              <Badge
                status={
                  value === '已采集'
                    ? 'success'
                    : value === '采集失败'
                      ? 'warning'
                      : 'default'
                }
                text={value}
              />
            ),
          },
          { title: '观测时间', dataIndex: 'time' },
        ]}
      />
      <div className="fm-operator-note">
        HA
        按一个逻辑防火墙组织对象与策略，成员单独保留采集证据。运行观察不是实时状态，未知成员不计为健康；打开成员详情不会触发主备切换。
      </div>
    </Drawer>
  );
}
