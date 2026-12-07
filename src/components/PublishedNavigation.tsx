import {
  ApartmentOutlined,
  AppstoreOutlined,
  AuditOutlined,
  FileTextOutlined,
  FolderOutlined,
  LoginOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import type { MenuDataItem } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { useModel } from '@umijs/max';
import { Alert, Button } from 'antd';
import { useEffect } from 'react';
import {
  getPublishedNavigation,
  type NavigationNode,
} from '@/services/motor/navigation';
import { hasPermission } from '@/utils/permission';
import { routeManifest } from '../../config/routeManifest';

const icons: Record<string, React.ReactNode> = {
  setting: <SettingOutlined />,
  user: <UserOutlined />,
  team: <TeamOutlined />,
  apartment: <ApartmentOutlined />,
  safety: <SafetyCertificateOutlined />,
  appstore: <AppstoreOutlined />,
  audit: <AuditOutlined />,
  file: <FileTextOutlined />,
  login: <LoginOutlined />,
  folder: <FolderOutlined />,
};

export function publishedMenuData(
  menu: MenuDataItem[],
  nodes: NavigationNode[],
  permissions: string[],
) {
  const fixed = menu.filter(
    (item) => item.path !== '/system' && item.path !== '/audit',
  );
  const children = (parentKey: string | null): MenuDataItem[] =>
    nodes
      .filter((node) => !node.hidden && node.parentKey === parentKey)
      .sort((a, b) => a.sort - b.sort || a.key.localeCompare(b.key))
      .flatMap((node): MenuDataItem[] => {
        if (node.kind === 'group') {
          const items = children(node.key);
          return items.length
            ? [
                {
                  key: `motor-group-${node.key}`,
                  name: node.title,
                  icon: icons[node.icon || 'folder'],
                  children: items,
                },
              ]
            : [];
        }
        const route = routeManifest.find(
          (entry) => entry.routeId === node.routeId,
        );
        if (
          !route?.requiredPermissions.every((key) =>
            hasPermission(permissions, key),
          )
        )
          return [];
        return [
          {
            key: route.path,
            path: route.path,
            name: node.title,
            icon: icons[node.icon || 'file'],
          },
        ];
      });
  return [...fixed, ...children(null)];
}

// Subscribe inside Umi's existing QueryClient; one identity snapshot drives the
// sidebar and shortcuts, including a newly published intentionally empty menu.
export default function PublishedNavigationSync({
  children,
}: {
  children: React.ReactNode;
}) {
  const { initialState, setInitialState } = useModel('@@initialState');
  const user = initialState?.currentUser;
  const query = useQuery({
    queryKey: ['navigation-runtime', user?.id, user?.permissions],
    queryFn: ({ signal }) => getPublishedNavigation(signal),
    enabled: !!user,
    staleTime: 30_000,
  });
  useEffect(() => {
    if (!user || !query.data) return;
    const data = query.data;
    void setInitialState((previous) =>
      previous?.currentUser === user && previous.navigation !== data
        ? { ...previous, navigation: data }
        : previous,
    );
  }, [user, query.data, setInitialState]);
  return (
    <>
      {query.isError && (
        <Alert
          type="error"
          showIcon
          title="导航结构加载失败"
          description={query.error.message}
          action={
            <Button onClick={() => void query.refetch()}>重新加载</Button>
          }
        />
      )}
      {children}
    </>
  );
}
