import { getObjectNativeConfig } from '@/services/motor/firemon/native-config';
import type { FirewallObject } from '@/services/motor/firemon/types';
import CopyAction from './CopyAction';
import { useFiremonScope } from './ScopeBar';

/** A single object-level gesture always copies this object's native configuration. */
export default function ObjectCopyActions({
  object,
  alwaysVisible = false,
}: {
  object: FirewallObject;
  /** @deprecated Open configuration through the existing object detail tabs. */
  onViewConfig?: () => void;
  alwaysVisible?: boolean;
}) {
  const { device, instanceId, snapshotId, scopeValid } = useFiremonScope();
  const matchesScope = scopeValid && object.snapshotId === snapshotId;
  const document = matchesScope
    ? getObjectNativeConfig(object.id, {
        instanceId,
        snapshotId,
        context: device?.context,
      })
    : undefined;
  const copyable = Boolean(document?.copyable && document.text);
  const unavailableReason = !matchesScope
    ? '当前设备或快照与对象不匹配，无法复制配置'
    : !document
      ? '当前设备与快照中没有该对象的原生配置'
      : document.notes.slice(1).join(' ') || '当前对象没有可复制的原生配置';
  const nativeLabel = `复制 ${object.name} 的配置片段`;
  return (
    <span className="fw-object-copy-actions">
      <CopyAction
        text={document?.text ?? ''}
        label={nativeLabel}
        tooltip={copyable ? '复制配置片段' : unavailableReason}
        disabled={!copyable}
        disabledReason={copyable ? undefined : unavailableReason}
        className={alwaysVisible ? 'fw-copy-always' : ''}
      />
    </span>
  );
}
