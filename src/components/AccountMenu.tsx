import {
  LogoutOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { history, useAccess } from '@umijs/max';
import { App, Dropdown } from 'antd';
import type { ReactNode } from 'react';
import { clearTrafficDesignDrafts } from '@/services/motor/firemon/traffic-design-handoff';
import { signOut } from '@/services/motor/session';

interface Props {
  children: ReactNode;
  onSignedOut: () => Promise<unknown>;
}

export default function AccountMenu({ children, onSignedOut }: Props) {
  const queryClient = useQueryClient();
  const access = useAccess();
  const { message } = App.useApp();
  return (
    <Dropdown
      menu={{
        items: [
          { key: 'profile', label: '个人设置', icon: <UserOutlined /> },
          {
            key: 'security',
            label: '安全设置',
            icon: <SafetyCertificateOutlined />,
          },
          ...(access.canNavigationRead
            ? [
                {
                  key: 'navigation',
                  label: '菜单管理',
                  icon: <SettingOutlined />,
                },
              ]
            : []),
          { type: 'divider' },
          { key: 'logout', label: '退出登录', icon: <LogoutOutlined /> },
        ],
        onClick: async ({ key }) => {
          if (key !== 'logout') {
            history.push(
              key === 'navigation'
                ? '/system/menus'
                : key === 'security'
                  ? '/account/settings?tab=security'
                  : '/account/settings',
            );
            return;
          }
          clearTrafficDesignDrafts();
          try {
            await signOut();
          } catch {
            message.warning('已退出本页，服务端会话撤销未确认。');
          }
          await queryClient.cancelQueries();
          queryClient.clear();
          await onSignedOut();
          history.replace('/user/login');
        },
      }}
    >
      {children}
    </Dropdown>
  );
}
