import { CodeOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Empty, Space, Tag, Typography } from 'antd';
import { useState } from 'react';
import type { NativeConfigDocument } from '@/services/motor/firemon/native-config';

export default function NativeConfigPanel({
  document,
  onOpenObject,
}: {
  document?: NativeConfigDocument;
  onOpenObject?: (id: number) => void;
}) {
  const [wrap, setWrap] = useState(false);
  if (!document)
    return <Empty description="当前设备与快照中没有该对象的配置" />;
  return (
    <section className="fw-native-panel">
      <div className="fw-native-heading">
        <Space wrap>
          <CodeOutlined />
          <Typography.Text strong>{document.platform} 配置片段</Typography.Text>
          <Tag>{document.scopeLabel}</Tag>
          {document.rulePosition !== undefined && (
            <Tag>原生顺序 #{document.rulePosition}</Tag>
          )}
        </Space>
        <Typography.Text type="secondary">
          {document.sourceLabel} · 快照 #{document.snapshotId}
        </Typography.Text>
      </div>
      {document.notes.length > 0 && (
        <Alert
          type={document.copyable ? 'info' : 'warning'}
          showIcon
          title={document.copyable ? '复制范围' : '原生配置不可用'}
          description={
            <ul className="fw-native-notes">
              {document.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          }
        />
      )}
      {document.copyable && (
        <>
          <div className="fw-native-toolbar">
            <Typography.Text type="secondary">
              {document.text.trimEnd().split('\n').length} 行 · 仅当前对象
            </Typography.Text>
            <Checkbox
              checked={wrap}
              onChange={(event) => setWrap(event.target.checked)}
            >
              自动换行
            </Checkbox>
          </div>
          <section
            className={`fw-native-code ${wrap ? 'is-wrapped' : ''}`}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: A scrollable code region needs keyboard scrolling and selection.
            tabIndex={0}
            aria-label={`${document.name} 的原生配置片段`}
          >
            <pre>
              <code>{document.text}</code>
            </pre>
          </section>
        </>
      )}
      {document.dependencies.length > 0 && (
        <div className="fw-native-dependencies">
          <Typography.Text strong>引用的对象与系统项</Typography.Text>
          <Typography.Paragraph type="secondary">
            这些定义不会混入当前对象的复制内容，可逐项核对。
          </Typography.Paragraph>
          <div className="fw-native-dependency-list">
            {document.dependencies.map((dependency, index) => (
              <div
                className="fw-native-dependency"
                key={`${dependency.name}-${dependency.relation ?? index}`}
              >
                <span className="fw-code">
                  {dependency.objectId !== undefined && onOpenObject ? (
                    <Button
                      type="link"
                      size="small"
                      className="fw-native-dependency-link"
                      onClick={() =>
                        onOpenObject(dependency.objectId as number)
                      }
                    >
                      {dependency.name}
                    </Button>
                  ) : (
                    dependency.name
                  )}
                </span>
                <Typography.Text type="secondary">
                  {dependency.relation ?? dependency.scopeLabel ?? ''}
                </Typography.Text>
                <Tag
                  color={dependency.status === 'missing' ? 'gold' : undefined}
                >
                  {dependency.status === 'builtin'
                    ? '系统内置'
                    : dependency.status === 'missing'
                      ? '定义缺失'
                      : '已关联'}
                </Tag>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
