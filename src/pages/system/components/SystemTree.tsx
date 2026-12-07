import { DownOutlined, SearchOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  ConfigProvider,
  Input,
  Skeleton,
  Tree,
  type TreeProps,
  theme,
} from 'antd';
import type { CSSProperties, ReactNode } from 'react';
import styles from './system-tree.less';

/** Presentation only. Pages own keys, filtering, selection and grant semantics. */
export function SystemTree({ styles: treeStyles, ...props }: TreeProps) {
  const { token } = theme.useToken();
  return (
    <ConfigProvider
      theme={{
        components: {
          Tree: {
            titleHeight: 36,
            indentSize: 20,
            switcherSize: 24,
            nodeHoverBg: token.colorFillTertiary,
            nodeSelectedBg: token.colorPrimaryBg,
            nodeSelectedColor: token.colorPrimary,
          },
        },
      }}
    >
      <Tree
        blockNode
        showIcon
        switcherIcon={<DownOutlined />}
        {...props}
        styles={(info) => {
          const overrides =
            typeof treeStyles === 'function' ? treeStyles(info) : treeStyles;
          return {
            ...overrides,
            item: { marginBottom: 4, ...overrides?.item },
            itemTitle: {
              display: 'inline-flex',
              width: props.showIcon === false ? '100%' : 'calc(100% - 24px)',
              verticalAlign: 'top',
              ...overrides?.itemTitle,
            },
          };
        }}
      />
    </ConfigProvider>
  );
}

export function TreeNodeTitle({
  label,
  secondary,
  count,
  status,
}: {
  label: ReactNode;
  secondary?: ReactNode;
  count?: number;
  status?: ReactNode;
}) {
  const { token } = theme.useToken();
  return (
    <span className={styles.nodeTitle}>
      <span
        className={styles.nodeLabel}
        title={typeof label === 'string' ? label : undefined}
      >
        {label}
      </span>
      {secondary !== undefined && secondary !== null && (
        <span
          className={styles.nodeSecondary}
          title={typeof secondary === 'string' ? secondary : undefined}
          style={{ color: token.colorTextDescription }}
        >
          {secondary}
        </span>
      )}
      {status && <span className={styles.nodeStatus}>{status}</span>}
      {count !== undefined && (
        <span
          className={styles.nodeCount}
          style={{
            background: token.colorFillTertiary,
            color: token.colorTextSecondary,
          }}
        >
          {count}
        </span>
      )}
    </span>
  );
}

interface TreePanelProps {
  title: ReactNode;
  subtitle?: ReactNode;
  count?: number;
  extra?: ReactNode;
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    label?: string;
  };
  footer?: ReactNode;
  children: ReactNode;
  loading?: boolean;
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
}

export function TreePanel({
  title,
  subtitle,
  count,
  extra,
  search,
  footer,
  children,
  loading,
  onExpandAll,
  onCollapseAll,
}: TreePanelProps) {
  const { token } = theme.useToken();
  const variables = {
    '--tree-border': token.colorBorderSecondary,
    '--tree-subtle': token.colorTextSecondary,
    '--tree-surface': token.colorFillQuaternary,
  } as CSSProperties;
  return (
    <Card
      className={styles.panel}
      style={variables}
      styles={{ header: { paddingInline: 20 }, body: { padding: 0 } }}
      title={
        <span className={styles.panelTitle}>
          {title}
          {count !== undefined && (
            <span className={styles.panelCount}>{count}</span>
          )}
        </span>
      }
      extra={extra}
    >
      {loading ? (
        <div className={styles.loading}>
          <Skeleton active title={false} paragraph={{ rows: 6 }} />
        </div>
      ) : (
        <>
          {(subtitle || search || onExpandAll || onCollapseAll) && (
            <div className={styles.tools}>
              {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
              {search && (
                <Input
                  aria-label={search.label ?? search.placeholder}
                  placeholder={search.placeholder}
                  prefix={
                    <SearchOutlined
                      style={{ color: token.colorTextQuaternary }}
                    />
                  }
                  allowClear
                  value={search.value}
                  onChange={(event) => search.onChange(event.target.value)}
                />
              )}
              {(onExpandAll || onCollapseAll) && (
                <div className={styles.expandTools}>
                  {onExpandAll && (
                    <Button type="text" size="small" onClick={onExpandAll}>
                      展开全部
                    </Button>
                  )}
                  {onCollapseAll && (
                    <Button type="text" size="small" onClick={onCollapseAll}>
                      收起全部
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          <div className={styles.viewport}>{children}</div>
          {footer && <div className={styles.footer}>{footer}</div>}
        </>
      )}
    </Card>
  );
}
