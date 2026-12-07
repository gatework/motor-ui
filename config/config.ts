import { defineConfig } from '@umijs/max';
import settings from './defaultSettings';
import routes from './routes';

const config: ReturnType<typeof defineConfig> = defineConfig({
  outputPath: process.env.NODE_ENV === 'development' ? '.umi-dev-dist' : 'dist',
  title: 'Motor · 网络运维管理',
  hash: true,
  publicPath: '/',
  cacheDirectoryPath: '.cache/umi',
  routes,
  fastRefresh: true,
  model: {},
  initialState: {},
  layout: { locale: false, ...settings },
  locale: { default: 'zh-CN', antd: true, baseNavigator: false },
  antd: {
    appConfig: {},
    configProvider: {
      variant: 'outlined',
      theme: {
        token: {
          colorPrimary: '#1677ff',
          colorBgLayout: '#f5f7fa',
          borderRadius: 6,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
        },
      },
    },
  },
  request: {},
  reactQuery: {},
  access: {},
  utoopack: {},
  mock: false,
  proxy: {
    '/api/': {
      target: process.env.MOTOR_API_ORIGIN || 'http://127.0.0.1:8000',
      changeOrigin: true,
    },
    '/uploads/': {
      target: process.env.MOTOR_API_ORIGIN || 'http://127.0.0.1:8000',
      changeOrigin: true,
    },
  },
  favicons: ['/favicon.svg'],
});

export default config;
