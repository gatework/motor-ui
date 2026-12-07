import { QuestionCircleOutlined } from '@ant-design/icons';
import { history, useAccess, useModel } from '@umijs/max';
import { Button, Modal, Space, Tabs, Typography } from 'antd';
import { useState } from 'react';

import {
  getAvailableNavigation,
  workspaceNavigationPath,
} from '@/utils/navigation';

const sections = [
  {
    key: 'firemon',
    label: '防火墙工作区',
    pages: [
      ['工作台与我的待办', '/workbench'],
      ['防火墙设备与 HA', '/firemon/devices'],
      ['完整对象目录', '/firemon/objects'],
      ['区域与网段', '/firemon/zone-bindings'],
      ['策略台账', '/firemon/policies'],
      ['申请策略开通', '/firemon/policies/design'],
      ['审批确认', '/firemon/approvals'],
      ['下发队列', '/firemon/deployments'],
      ['按地址查策略', '/firemon/policies?tab=addresses'],
      ['按服务查策略', '/firemon/policies?tab=services'],
      ['风险与收敛', '/firemon/governance'],
    ],
  },
  {
    key: 'account',
    label: '登录与个人设置',
    pages: [
      ['账户登录', '/user/login'],
      ['找回密码', '/user/forgot-password'],
      ['个人资料', '/account/settings'],
      ['安全设置', '/account/settings?tab=security'],
    ],
  },
  {
    key: 'system',
    label: '组织与权限',
    pages: [
      ['用户管理', '/system/users'],
      ['部门管理', '/system/departments'],
      ['角色管理', '/system/roles'],
      ['权限目录', '/system/permissions'],
      ['菜单管理', '/system/menus'],
    ],
  },
  {
    key: 'audit',
    label: '审计记录',
    pages: [
      ['操作日志', '/audit/operations'],
      ['登录日志', '/audit/logins'],
      ['清理历史日志', '/audit/operations?panel=cleanup'],
    ],
  },
];
export default function PreviewHelp() {
  const access = useAccess();
  const { initialState } = useModel('@@initialState');
  const available = new Set(
    getAvailableNavigation(access, initialState?.navigation?.items ?? []).map(
      (entry) => entry.path,
    ),
  );
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="text"
        icon={<QuestionCircleOutlined />}
        aria-label="使用帮助与页面导航"
        onClick={() => setOpen(true)}
      />
      <Modal
        title="Motor · 页面导航"
        open={open}
        width={680}
        footer={null}
        onCancel={() => setOpen(false)}
      >
        <Typography.Paragraph type="secondary" style={{ marginTop: 16 }}>
          选择当前账号可访问的页面。
        </Typography.Paragraph>
        <Tabs
          items={sections.map((section) => ({
            key: section.key,
            label: section.label,
            children: (
              <Space wrap size={[8, 12]} style={{ padding: '8px 0 24px' }}>
                {section.pages
                  .filter(
                    ([, path]) =>
                      available.has(path.split('?')[0]) &&
                      (path !== '/audit/operations?panel=cleanup' ||
                        access.canAuditRemove),
                  )
                  .map(([label, path]) => (
                    <Button
                      key={path}
                      onClick={() => {
                        setOpen(false);
                        history.push(
                          workspaceNavigationPath(path, history.location),
                        );
                      }}
                    >
                      {label}
                    </Button>
                  ))}
              </Space>
            ),
          }))}
        />
      </Modal>
    </>
  );
}
