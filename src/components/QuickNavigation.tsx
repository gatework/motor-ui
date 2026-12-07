import { ArrowRightOutlined, SearchOutlined } from '@ant-design/icons';
import { history, useAccess, useModel } from '@umijs/max';
import {
  Button,
  Empty,
  Input,
  type InputRef,
  Modal,
  Typography,
  theme,
} from 'antd';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getAvailableNavigation,
  workspaceNavigationPath,
} from '@/utils/navigation';
import styles from './quick-navigation.module.less';

export default function QuickNavigation() {
  const access = useAccess();
  const { token } = theme.useToken();
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const inputRef = useRef<InputRef>(null);
  const { initialState } = useModel('@@initialState');
  const entries = getAvailableNavigation(
    access,
    initialState?.navigation?.items ?? [],
  );
  const matches = useMemo(() => {
    const query = keyword.trim().toLocaleLowerCase();
    return entries.filter((entry) =>
      `${entry.name} ${entry.group} ${entry.keywords}`
        .toLocaleLowerCase()
        .includes(query),
    );
  }, [entries, keyword]);
  const navigate = (path: string) => {
    setOpen(false);
    setKeyword('');
    history.push(workspaceNavigationPath(path, history.location));
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        !event.isComposing &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <Button
        type="text"
        icon={<SearchOutlined />}
        aria-label="快速打开页面"
        onClick={() => setOpen(true)}
      >
        <span className={styles.triggerLabel}>快速打开</span>
      </Button>
      <Modal
        title="快速打开页面"
        open={open}
        onCancel={() => setOpen(false)}
        width={640}
        footer={null}
        afterOpenChange={(visible) => {
          if (visible) inputRef.current?.focus();
        }}
      >
        <Input
          ref={inputRef}
          size="large"
          prefix={<SearchOutlined />}
          aria-label="搜索页面或功能"
          placeholder="搜索页面或功能，例如：对象、端口、用户、日志"
          value={keyword}
          allowClear
          onChange={(event) => setKeyword(event.target.value)}
          onPressEnter={() => {
            if (matches[0]) navigate(matches[0].path);
          }}
        />
        <ul className={styles.results} aria-label="可访问页面">
          {matches.map((entry) => (
            <li key={entry.path}>
              <Button
                type="text"
                className={styles.entry}
                aria-label={`打开${entry.name}`}
                onClick={() => navigate(entry.path)}
              >
                <span className={styles.entryName}>{entry.name}</span>
                <span
                  className={styles.group}
                  style={{ color: token.colorTextSecondary }}
                >
                  {entry.group}
                </span>
                <ArrowRightOutlined aria-hidden />
              </Button>
            </li>
          ))}
          {matches.length === 0 && (
            <li>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="没有匹配的可访问页面"
              />
            </li>
          )}
        </ul>
        <Typography.Paragraph type="secondary" className={styles.footer}>
          Ctrl / ⌘ + K 打开 · Enter 打开第一项 · Esc 关闭
        </Typography.Paragraph>
      </Modal>
    </>
  );
}
