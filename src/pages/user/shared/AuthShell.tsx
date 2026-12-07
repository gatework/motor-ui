import { Typography } from 'antd';
import { createStyles } from 'antd-style';
import type { PropsWithChildren, ReactNode } from 'react';
import BrandMark from '@/components/BrandMark';

const useStyles = createStyles(({ token }) => ({
  shell: {
    minHeight: '100svh',
    display: 'grid',
    placeItems: 'center',
    padding: '48px 24px',
    background: token.colorBgLayout,
    '@media (max-width: 520px)': { padding: '32px 20px' },
  },
  main: { width: '100%', maxWidth: 440, minWidth: 0 },
  brand: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    marginBottom: 28,
    color: token.colorText,
    fontSize: 24,
    lineHeight: 1.4,
    fontWeight: 600,
  },
  panel: {
    minWidth: 0,
    padding: '32px 36px 24px',
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadiusLG,
    background: token.colorBgContainer,
    boxShadow: token.boxShadowTertiary,
    '@media (max-width: 520px)': { padding: '28px 24px 20px' },
  },
}));

export function AuthHeading({
  title,
  description,
  extra,
}: {
  title: string;
  description?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Typography.Title
          level={2}
          style={{ margin: 0, fontSize: 24, lineHeight: 1.4, flex: 1 }}
        >
          {title}
        </Typography.Title>
        {extra}
      </div>
      {description && (
        <Typography.Paragraph
          type="secondary"
          style={{ margin: '10px 0 0', fontSize: 14, lineHeight: 1.7 }}
        >
          {description}
        </Typography.Paragraph>
      )}
    </div>
  );
}

export default function AuthShell({ children }: PropsWithChildren) {
  const { styles } = useStyles();
  return (
    <div className={styles.shell}>
      <main className={styles.main}>
        <header className={styles.brand}>
          <BrandMark size={32} />
          <span>Motor</span>
        </header>
        <section className={styles.panel} aria-label="账户访问">
          {children}
        </section>
      </main>
    </div>
  );
}
