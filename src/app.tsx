import type { RunTimeLayoutConfig } from '@umijs/max';
import { history, Link } from '@umijs/max';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import AccountMenu from '@/components/AccountMenu';
import BrandMark from '@/components/BrandMark';
import PreviewHelp from '@/components/PreviewHelp';
import PublishedNavigationSync, {
  publishedMenuData,
} from '@/components/PublishedNavigation';
import QuickNavigation from '@/components/QuickNavigation';
import FiremonDataProvider from '@/services/motor/firemon/live/provider';
import type { PublishedNavigation } from '@/services/motor/navigation';
import type { CurrentUser } from '@/services/motor/session';
import { getCurrentUser } from '@/services/motor/session';
import { workspaceNavigationPath } from '@/utils/navigation';
import settings from '../config/defaultSettings';

dayjs.extend(utc);

if (typeof window !== 'undefined') {
  window.addEventListener('motor:session-expired', () => {
    if (window.location.pathname.startsWith('/user/')) return;
    const target =
      window.location.pathname + window.location.search + window.location.hash;
    window.location.replace(
      `/user/login?redirect=${encodeURIComponent(target)}`,
    );
  });
}

export async function getInitialState(): Promise<{
  currentUser?: CurrentUser;
  navigation?: PublishedNavigation;
}> {
  if (history.location.pathname.startsWith('/user/')) return {};
  try {
    return { currentUser: await getCurrentUser() };
  } catch {
    const { pathname, search, hash } = history.location;
    history.replace(
      `/user/login?redirect=${encodeURIComponent(pathname + search + hash)}`,
    );
    return {};
  }
}

export const reactQuery = {
  queryClient: {
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  },
};

export const layout: RunTimeLayoutConfig = ({
  initialState,
  setInitialState,
}) => ({
  ...settings,
  logo: <BrandMark />,
  menu: { defaultOpenAll: true },
  menuDataRender: (menu) =>
    publishedMenuData(
      menu,
      initialState?.navigation?.items ?? [],
      initialState?.currentUser?.permissions ?? [],
    ),
  childrenRender: (children) => (
    <PublishedNavigationSync>
      <FiremonDataProvider>{children}</FiremonDataProvider>
    </PublishedNavigationSync>
  ),
  menuItemRender: (item, dom) =>
    item.path ? (
      <Link to={workspaceNavigationPath(item.path, history.location)}>
        {dom}
      </Link>
    ) : (
      dom
    ),
  actionsRender: () => [
    <QuickNavigation key="quick-navigation" />,
    <PreviewHelp key="help" />,
  ],
  avatarProps: {
    title: initialState?.currentUser?.name || '用户',
    style: { backgroundColor: '#e6f4ff', color: '#1677ff' },
    children: initialState?.currentUser?.name?.slice(-1) || '用',
    render: (_, dom) => (
      <AccountMenu onSignedOut={() => setInitialState({})}>{dom}</AccountMenu>
    ),
  },
  footerRender: () => (
    <footer className="motor-footer">Motor 网络运维管理平台</footer>
  ),
  onPageChange: () => {
    if (
      !initialState?.currentUser &&
      !history.location.pathname.startsWith('/user/')
    )
      history.replace('/user/login');
  },
});
