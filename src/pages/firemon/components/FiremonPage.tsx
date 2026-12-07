import {
  PageContainer,
  type PageContainerProps,
} from '@ant-design/pro-components';
import { theme } from 'antd';
import type { CSSProperties } from 'react';
import '../style.less';

export function useFiremonVariables() {
  const { token } = theme.useToken();
  return {
    '--fw-primary': token.colorPrimary,
    '--fw-primary-bg': token.colorPrimaryBg,
    '--fw-surface': token.colorBgContainer,
    '--fw-fill': token.colorFillAlter,
    '--fw-text': token.colorText,
    '--fw-secondary': token.colorTextSecondary,
    '--fw-tertiary': token.colorTextTertiary,
    '--fw-border': token.colorBorderSecondary,
    '--fw-radius': `${token.borderRadiusLG}px`,
    '--fw-layout': token.colorBgLayout,
  } as CSSProperties;
}

export default function FiremonPage(props: PageContainerProps) {
  const variables = useFiremonVariables();
  const { subTitle, content, ...pageProps } = props;
  return (
    <div className="fw-module" style={variables}>
      <PageContainer {...pageProps} content={content ?? subTitle} />
    </div>
  );
}
