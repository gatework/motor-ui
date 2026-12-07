import './policy-values.less';
import { Button, Tag, Tooltip } from 'antd';
import {
  deduplicateValues,
  type PolicyValue,
  summarizeValues,
} from '@/services/motor/firemon/policy-ledger';
import '../policies/policy-ledger.less';
import CopyAction from './CopyAction';

export type PolicyValueMode = 'resolved' | 'objects';
export const resolutionLabels = {
  exact: '已展开',
  fqdn: 'FQDN',
  dynamic: '动态',
  any: 'ANY',
  unresolved: '待确定',
};

export function displayPolicyValue(value: PolicyValue) {
  return value.kind === 'address' &&
    value.resolution === 'exact' &&
    !value.value.includes(':')
    ? value.value.replace(/\/32$/u, '')
    : value.value;
}

/** Compact, constant-density cell; expanding never changes the entire row height. */
export default function PolicyValueCell({
  values,
  label,
  mode = 'resolved',
  onExpand,
}: {
  values: readonly PolicyValue[];
  label: string;
  mode?: PolicyValueMode;
  onExpand: () => void;
}) {
  const summary = summarizeValues(values);
  const names = [
    ...new Set(
      deduplicateValues(values).flatMap((value) =>
        value.origins.length
          ? value.origins.map((origin) => origin.path[0] ?? origin.objectName)
          : [value.value],
      ),
    ),
  ];
  const total = mode === 'resolved' ? summary.total : names.length;
  return (
    <div className="fw-policy-value-cell">
      {mode === 'resolved'
        ? summary.visible.map((value) => (
            <div className="fw-policy-value-line fw-copy-host" key={value.key}>
              <Tooltip
                title={
                  value.origins
                    .map((origin) => origin.path.join(' → '))
                    .join('；') || '规则内联范围'
                }
              >
                <span className="fw-code fw-policy-value-text">
                  {displayPolicyValue(value)}
                </span>
              </Tooltip>
              {value.resolution !== 'exact' && value.resolution !== 'any' && (
                <Tag color={value.resolution === 'fqdn' ? 'blue' : 'gold'}>
                  {resolutionLabels[value.resolution]}
                </Tag>
              )}
              <CopyAction
                text={displayPolicyValue(value)}
                label={`复制${label} ${displayPolicyValue(value)}`}
                tooltip={
                  value.resolution === 'exact'
                    ? '复制此项实际值'
                    : '复制此项配置条件'
                }
              />
            </div>
          ))
        : names.slice(0, 3).map((name) => (
            <div className="fw-policy-value-line fw-copy-host" key={name}>
              <span className="fw-code fw-policy-value-text">{name}</span>
              <CopyAction
                text={name}
                label={`复制${label}对象 ${name}`}
                tooltip="复制规则中使用的对象名称"
              />
            </div>
          ))}
      <Button
        type="link"
        size="small"
        className="fw-policy-value-more"
        aria-label={`展开${label}，共${total}项`}
        onClick={onExpand}
      >
        {total > 3 ? `展开全部 ${total} 项` : '查看来源'}
        {total > 3 && (
          <span className="fw-policy-more-count">+{total - 3}</span>
        )}
      </Button>
    </div>
  );
}
