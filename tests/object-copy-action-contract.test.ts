import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CopyAction from '../src/pages/firemon/components/CopyAction';
import ObjectCopyActions from '../src/pages/firemon/components/ObjectCopyActions';
import { getObjectNativeConfig } from './fixtures/streamlined/native-config';
import { objects } from './fixtures/streamlined/object-catalog';
import type { FirewallObject } from '../src/services/motor/firemon/types';

const scope = vi.hoisted(() => ({
  current: {
    device: { context: 'vsys1' },
    instanceId: 101,
    snapshotId: 7001,
    scopeValid: true,
  },
}));

vi.mock('../src/pages/firemon/components/ScopeBar', () => ({
  useFiremonScope: () => scope.current,
}));
vi.mock(
  '@/services/motor/firemon/native-config',
  async () => import('./fixtures/streamlined/native-config'),
);
vi.mock('../src/pages/firemon/components/CopyAction', () => ({
  default: vi.fn(() => null),
}));

function object(id: number) {
  const result = objects.find((entry) => entry.id === id);
  if (!result) throw new Error(`Missing isolated object ${id}`);
  return result;
}

function renderAction(target: FirewallObject, onViewConfig?: () => void) {
  vi.mocked(CopyAction).mockClear();
  renderToStaticMarkup(
    createElement(ObjectCopyActions, { object: target, onViewConfig }),
  );
  expect(CopyAction).toHaveBeenCalledTimes(1);
  return vi.mocked(CopyAction).mock.calls[0][0];
}

beforeEach(() => {
  scope.current = {
    device: { context: 'vsys1' },
    instanceId: 101,
    snapshotId: 7001,
    scopeValid: true,
  };
});

describe('one object action always means scoped native configuration', () => {
  it('binds one icon-only action to the full configuration instead of the name or display summary', () => {
    const target = object(2003);
    const action = renderAction(target);
    const document = getObjectNativeConfig(target.id, {
      instanceId: 101,
      snapshotId: 7001,
      context: 'vsys1',
    });
    expect(action).toMatchObject({
      label: '复制 OPS_SERVICE_SET 的配置片段',
      text: document?.text,
      disabled: false,
    });
    expect(action.showLabel).not.toBe(true);
    expect(action.text).toContain(
      'members [ OPS_SSH OPS_RDP OPS_HTTPS OPS_HTTPS_ALT OPS_VNC OPS_SNMP OPS_AGENT_PORTS ]',
    );
    expect(action.text).not.toBe(target.name);
    expect(action.text).not.toContain('…');
  });

  it('keeps built-in service configuration unavailable even when a name and definition value exist', () => {
    const target = object(2093);
    expect(target.values).toContain('application-default');
    const action = renderAction(target);
    expect(action).toMatchObject({ text: '', disabled: true });
    expect(action.disabledReason).toContain('不是可创建的自定义 service 对象');
    expect(action.tooltip).toBe(action.disabledReason);
  });

  it('rejects a stale object from a different snapshot before reading an otherwise available configuration', () => {
    const action = renderAction({ ...object(1001), snapshotId: 7002 });
    expect(action).toMatchObject({ text: '', disabled: true });
    expect(action.disabledReason).toContain('快照与对象不匹配');
  });

  it.each([
    { instanceId: 102, snapshotId: 7001, scopeValid: true, context: 'vsys1' },
    { instanceId: 101, snapshotId: 7001, scopeValid: false, context: 'vsys1' },
    { instanceId: 101, snapshotId: 7001, scopeValid: true, context: 'vsys2' },
  ])('never substitutes the default device or context for %j', (invalid) => {
    scope.current = { ...invalid, device: { context: invalid.context } };
    const action = renderAction(object(1001));
    expect(action).toMatchObject({ text: '', disabled: true });
    expect(action.disabledReason).toBeTruthy();
  });

  it('retains a compatible legacy detail callback without rendering or invoking an extra choice', () => {
    const onViewConfig = vi.fn();
    const action = renderAction(object(1001), onViewConfig);
    expect(action.disabled).toBe(false);
    expect(onViewConfig).not.toHaveBeenCalled();
  });
});
