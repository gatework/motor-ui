import { DownloadOutlined } from '@ant-design/icons';
import { useAccess } from '@umijs/max';
import { App, Button, Tooltip } from 'antd';
import { useRef } from 'react';
import {
  buildObjectCatalogExport,
  getObjectExportSelection,
  type ObjectExportQuery,
} from '@/services/motor/firemon/object-export';

/** One explicit gesture downloads all matches of the already submitted query. */
export default function ObjectExportButton({
  query,
}: {
  query: ObjectExportQuery;
}) {
  const access = useAccess();
  const { message } = App.useApp();
  const lastDownload = useRef<{ key: string; at: number } | undefined>(
    undefined,
  );
  const selection = getObjectExportSelection(query);
  if (!access.canFiremonList) return null;
  const unavailable = selection.status !== 'ready';
  const title =
    selection.status === 'ready'
      ? `导出当前筛选结果（${selection.objects.length}条）`
      : selection.reason;

  const download = () => {
    if (unavailable) return;
    const key = JSON.stringify(query);
    const now = Date.now();
    if (
      lastDownload.current?.key === key &&
      now - lastDownload.current.at < 1200
    ) {
      message.info({
        key: 'firemon-object-export',
        content: '已发起下载，请查看浏览器下载列表',
      });
      return;
    }
    let url: string | undefined;
    let link: HTMLAnchorElement | undefined;
    try {
      const result = buildObjectCatalogExport(query, {
        canRead: access.canFiremonList,
      });
      url = URL.createObjectURL(
        new Blob([result.text], { type: 'text/csv;charset=utf-8' }),
      );
      link = document.createElement('a');
      link.href = url;
      link.download = result.filename;
      link.hidden = true;
      document.body.append(link);
      link.click();
      lastDownload.current = { key, at: now };
      message.success({
        key: 'firemon-object-export',
        content: `已发起下载，共 ${result.count} 条`,
      });
    } catch (error) {
      message.error({
        key: 'firemon-object-export',
        content: error instanceof Error ? error.message : '导出未完成，请重试',
      });
    } finally {
      link?.remove();
      // Give the browser time to consume the Blob, including after route changes.
      if (url) {
        const pendingUrl = url;
        setTimeout(() => URL.revokeObjectURL(pendingUrl), 60_000);
      }
    }
  };

  return (
    <Tooltip title={title} trigger={['hover', 'focus']}>
      <span style={{ display: 'inline-flex', flexShrink: 0 }}>
        <Button
          type="text"
          icon={<DownloadOutlined />}
          aria-label="导出 CSV"
          disabled={unavailable}
          onClick={download}
        />
      </span>
    </Tooltip>
  );
}
