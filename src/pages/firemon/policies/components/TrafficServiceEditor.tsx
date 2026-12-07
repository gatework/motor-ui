import { CloseOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Input, Select, Tooltip } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { trafficServiceInput } from '@/services/motor/firemon/traffic-batch-input';
import {
  TRAFFIC_LIMITS,
  type TrafficProtocol,
} from '@/services/motor/firemon/traffic-batch-types';
import {
  decodeServiceGroups,
  encodeServiceGroups,
  type TrafficServiceGroup,
  type TrafficServiceValue,
} from '@/services/motor/firemon/traffic-service-editor';
import CopyAction from '../../components/CopyAction';

type EditorGroup = TrafficServiceGroup & { key: number };
type Props = {
  value: TrafficServiceValue;
  onChange: (value: TrafficServiceValue) => void;
  rowNumber: number;
  disabled?: boolean;
  invalid?: boolean;
  errorId?: string;
};

export default function TrafficServiceEditor({
  value,
  onChange,
  rowNumber,
  disabled,
  invalid,
  errorId,
}: Props) {
  const sequence = useRef(0);
  const toGroups = (next: TrafficServiceValue) =>
    decodeServiceGroups(next).map((group) => ({
      ...group,
      key: ++sequence.current,
    }));
  const [groups, setGroups] = useState<EditorGroup[]>(() => toGroups(value));
  const emitted = useRef<TrafficServiceValue>(value);
  const previousPorts = useRef(new Map<number, string>());
  useEffect(() => {
    if (
      emitted.current.protocol === value.protocol &&
      emitted.current.ports === value.ports
    )
      return;
    emitted.current = value;
    setGroups(
      decodeServiceGroups(value).map((group) => ({
        ...group,
        key: ++sequence.current,
      })),
    );
  }, [value.protocol, value.ports]);
  const update = (next: EditorGroup[]) => {
    setGroups(next);
    const encoded = encodeServiceGroups(next);
    emitted.current = encoded;
    onChange(encoded);
  };
  const canAdd =
    groups.length < 2 && groups.every((group) => group.protocol !== 'ip');
  return (
    <fieldset
      className="fw-traffic-service-editor"
      aria-label={`第 ${rowNumber} 行服务`}
    >
      {groups.map((group, index) => {
        const prefix =
          index === 0
            ? `第 ${rowNumber} 行`
            : `第 ${rowNumber} 行第 ${index + 1} 组`;
        return (
          <div className="fw-traffic-service-group" key={group.key}>
            <Select<TrafficProtocol>
              aria-label={`${prefix}服务协议`}
              value={group.protocol}
              disabled={disabled}
              popupMatchSelectWidth={112}
              options={(['tcp', 'udp', 'ip'] as const).map((protocol) => ({
                value: protocol,
                label: protocol.toUpperCase(),
                disabled:
                  protocol === 'ip'
                    ? groups.length > 1
                    : groups.some(
                        (other) =>
                          other.key !== group.key &&
                          other.protocol === protocol,
                      ),
              }))}
              onChange={(protocol) => {
                if (protocol === 'ip')
                  previousPorts.current.set(group.key, group.ports);
                update(
                  groups.map((item) =>
                    item.key === group.key
                      ? {
                          ...item,
                          protocol,
                          ports:
                            protocol === 'ip'
                              ? ''
                              : item.protocol === 'ip'
                                ? (previousPorts.current.get(item.key) ?? '')
                                : item.ports,
                        }
                      : item,
                  ),
                );
              }}
            />
            {group.protocol === 'ip' && !group.ports ? (
              <span className="fw-traffic-ip-value">全部 IP 协议</span>
            ) : (
              <Input.TextArea
                aria-label={`${prefix}服务端口`}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? errorId : undefined}
                value={group.ports}
                disabled={disabled}
                status={invalid ? 'error' : undefined}
                autoSize={{ minRows: 1, maxRows: 4 }}
                maxLength={TRAFFIC_LIMITS.fieldCharacters}
                placeholder={
                  group.protocol === 'udp'
                    ? '53, 123'
                    : group.protocol === 'ip'
                      ? 'IP 不使用端口，请清空'
                      : '443, 8443 或 8000-8010'
                }
                onChange={(event) =>
                  update(
                    groups.map((item) =>
                      item.key === group.key
                        ? { ...item, ports: event.target.value }
                        : item,
                    ),
                  )
                }
                onPaste={(event) => {
                  const pasted = event.clipboardData.getData('text');
                  if (!/(?:TCP|UDP)\//iu.test(pasted)) return;
                  event.preventDefault();
                  const input = event.currentTarget;
                  const nextText = `${group.ports.slice(0, input.selectionStart)}${pasted}${group.ports.slice(input.selectionEnd)}`;
                  const next = groups.map((item) =>
                    item.key === group.key
                      ? { ...item, ports: nextText }
                      : item,
                  );
                  const encoded = encodeServiceGroups(next);
                  const decoded = decodeServiceGroups(encoded);
                  update(
                    decoded.map((item) => ({
                      ...item,
                      key: ++sequence.current,
                    })),
                  );
                }}
              />
            )}
            {groups.length > 1 ? (
              <Tooltip title="移除此服务" trigger={['hover', 'focus']}>
                <Button
                  type="text"
                  size="small"
                  icon={<CloseOutlined aria-hidden />}
                  aria-label={`移除第 ${rowNumber} 行第 ${index + 1} 组服务`}
                  disabled={disabled}
                  onClick={() =>
                    update(groups.filter((item) => item.key !== group.key))
                  }
                />
              </Tooltip>
            ) : (
              <span />
            )}
          </div>
        );
      })}
      <div className="fw-traffic-service-foot">
        {canAdd ? (
          <Button
            className="fw-traffic-add-service"
            type="link"
            size="small"
            icon={<PlusOutlined aria-hidden />}
            aria-label={`添加第 ${rowNumber} 行服务`}
            disabled={disabled}
            onClick={() =>
              update([
                ...groups,
                {
                  key: ++sequence.current,
                  protocol: groups[0].protocol === 'tcp' ? 'udp' : 'tcp',
                  ports: '',
                },
              ])
            }
          >
            添加服务
          </Button>
        ) : (
          <span />
        )}
        <CopyAction
          text={trafficServiceInput(value)}
          label={`复制第 ${rowNumber} 行服务端口`}
          tooltip="复制服务"
          disabled={
            disabled || (!value.ports.trim() && value.protocol !== 'ip')
          }
        />
      </div>
    </fieldset>
  );
}
