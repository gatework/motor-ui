import { CheckOutlined, CopyOutlined } from '@ant-design/icons';
import { App, Button, Input, Modal, Tooltip, Typography, theme } from 'antd';
import {
  type ComponentRef,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import './copy-actions.less';

type CopyActionProps = {
  text: string;
  label: string;
  tooltip?: ReactNode;
  size?: 'small' | 'middle';
  className?: string;
  disabled?: boolean;
  disabledReason?: string;
  showLabel?: boolean;
  buttonText?: string;
};

/** A user gesture copies one explicitly named payload; hover never writes. */
export default function CopyAction({
  text,
  label,
  tooltip,
  size = 'small',
  className = '',
  disabled = false,
  disabledReason,
  showLabel = false,
  buttonText,
}: CopyActionProps) {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const unavailable = disabled || !text;
  const reason = unavailable
    ? (disabledReason ?? '当前没有可复制的内容')
    : undefined;
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState<{ text: string; label: string }>();
  const manualInput = useRef<ComponentRef<typeof Input.TextArea>>(null);
  const alive = useRef(true);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    setCopied(false);
  }, [text]);

  const copy = async () => {
    if (unavailable || busy.current) return;
    busy.current = true;
    setPending(true);
    const payload = { text, label };
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(payload.text);
      if (!alive.current) return;
      setCopied(true);
      message.success({
        content: payload.label.replace(/^复制/u, '已复制'),
        duration: 1.8,
      });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (alive.current) setCopied(false);
      }, 1800);
    } catch {
      if (alive.current) setManual(payload);
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  };

  return (
    <>
      <Tooltip
        title={unavailable ? reason : copied ? '已复制' : (tooltip ?? label)}
        trigger={['hover', 'focus']}
      >
        <Button
          type="text"
          size={size}
          className={`fw-copy-action ${copied ? 'is-copied' : ''} ${className}`}
          aria-label={label}
          // Keep the single action focusable so keyboard users can read why it is unavailable.
          aria-disabled={unavailable}
          aria-description={reason}
          style={
            unavailable
              ? { color: token.colorTextDisabled, cursor: 'not-allowed' }
              : undefined
          }
          icon={copied ? <CheckOutlined /> : <CopyOutlined />}
          loading={pending}
          onClick={(event) => {
            event.stopPropagation();
            void copy();
          }}
        >
          {showLabel ? (buttonText ?? label) : undefined}
        </Button>
      </Tooltip>
      <Modal
        title="复制未完成"
        open={Boolean(manual)}
        onCancel={() => setManual(undefined)}
        footer={<Button onClick={() => setManual(undefined)}>关闭</Button>}
        afterOpenChange={(open) => {
          if (open) manualInput.current?.focus({ cursor: 'all' });
        }}
        destroyOnHidden
      >
        <Typography.Paragraph>
          浏览器未允许访问剪贴板。请选中下方内容，使用系统复制快捷键或长按复制。
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">
          {manual?.label}
        </Typography.Paragraph>
        <Input.TextArea
          ref={manualInput}
          readOnly
          value={manual?.text ?? ''}
          aria-label="待手动复制的完整内容"
          autoSize={{ minRows: 5, maxRows: 12 }}
          className="fw-copy-manual-text"
        />
      </Modal>
    </>
  );
}
