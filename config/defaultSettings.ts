import type { ProLayoutProps } from '@ant-design/pro-components';

/** Ant Design Pro upstream values; keep component defaults unless justified. */
const settings: ProLayoutProps = {
  title: 'Motor',
  navTheme: 'light',
  colorPrimary: '#1677ff',
  layout: 'mix',
  contentWidth: 'Fluid',
  fixedHeader: true,
  fixSiderbar: true,
  colorWeak: false,
  siderWidth: 224,
  token: {
    header: { colorBgHeader: '#ffffff' },
    sider: {
      colorMenuBackground: '#ffffff',
      colorBgMenuItemSelected: '#e6f4ff',
      colorTextMenuSelected: '#1677ff',
    },
    pageContainer: {
      paddingInlinePageContainerContent: 24,
      paddingBlockPageContainerContent: 24,
    },
  },
};
export default settings;
