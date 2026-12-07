import {
  DrawerForm,
  ProFormGroup,
  ProFormRadio,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { history, useAccess } from '@umijs/max';
import { Alert, App, Drawer, Result, Space, Tag, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import PasswordFields from '@/components/PasswordFields';
import { getRoleLabel, getRoleStatus } from '@/services/motor/roles';
import type { NewUser, UserInput } from '@/services/motor/users';
import {
  createUser,
  getUser,
  toUserInput,
  updateUser,
} from '@/services/motor/users';

import { useUserOptions } from '../options';

interface Props {
  open: boolean;
  id?: number;
  actorId: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}
type Values = UserInput & {
  username?: string;
  password?: string;
  confirmation?: string;
};

export default function UserEditor({
  open,
  id,
  actorId,
  onClose,
  onSaved,
}: Props) {
  const { message, modal } = App.useApp();
  const dirty = useRef(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    dirty.current = false;
  }, [open, id]);
  const close = () => {
    if (saving) return;
    if (!dirty.current) {
      onClose();
      return;
    }
    modal.confirm({
      title: '放弃本次用户修改？',
      content: '尚未保存的输入将被丢弃。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      onOk: () => {
        dirty.current = false;
        onClose();
      },
    });
  };
  useEffect(() => {
    if (!open) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    const unblock = history.block((transition) => {
      if (!dirty.current) {
        unblock();
        transition.retry();
        return;
      }
      modal.confirm({
        title: '离开用户编辑？',
        content: '尚未保存的输入将被丢弃。',
        okText: '放弃并离开',
        cancelText: '继续编辑',
        onOk: () => {
          dirty.current = false;
          unblock();
          onClose();
          transition.retry();
        },
      });
    });
    return () => {
      unblock();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [open, onClose, modal]);
  const detail = useQuery({
    queryKey: ['user-detail', id],
    queryFn: () => getUser(id as number),
    enabled: open && id !== undefined,
    staleTime: 0,
  });
  const access = useAccess();
  const {
    roles: roleOptions,
    roleOptions: allRoles,
    departments,
    departmentOptions,
    posts,
    postOptions,
  } = useUserOptions(open);
  if (!open) return null;
  if (id !== undefined && !detail.data)
    return (
      <Drawer
        open
        size={640}
        title="编辑用户"
        onClose={onClose}
        loading={detail.isPending}
      >
        {detail.isError && (
          <Result
            status="error"
            title="无法加载用户详情"
            subTitle="请稍后重试，尚未修改任何表单数据。"
          />
        )}
      </Drawer>
    );
  const data = detail.data;
  const options = allRoles
    .filter(
      (role) => role.status === 'active' || data?.roleIds.includes(role.value),
    )
    .map((role) => ({
      ...role,
      disabled:
        role.status === 'disabled' && !data?.roleIds.includes(role.value),
    }));
  for (const roleId of data?.roleIds || [])
    if (!options.some((o) => o.value === roleId))
      options.push({
        value: roleId,
        label: `${getRoleLabel(roleId, allRoles)}${getRoleStatus(roleId, allRoles) === 'disabled' ? '（已停用）' : ''}`,
        status: 'disabled',
        disabled: false,
      });
  const protectedUser =
    data && (data.username === 'admin' || data.id === actorId);
  return (
    <DrawerForm<Values>
      key={id ?? 'new'}
      name={id ? `motor-user-edit-${id}` : 'motor-user-create'}
      title={id ? '编辑用户' : '新建用户'}
      width={640}
      open={open}
      onOpenChange={(v) => {
        if (!v) close();
      }}
      drawerProps={{
        destroyOnHidden: true,
        mask: { closable: false },
        closable: !saving,
        keyboard: !saving,
      }}
      onValuesChange={() => {
        dirty.current = true;
      }}
      initialValues={
        data || {
          status: 'active',
          roleIds: [],
          departmentId: null,
          postId: null,
        }
      }
      submitter={{
        searchConfig: { submitText: '保存', resetText: '取消' },
        submitButtonProps: {
          'aria-label': '保存',
          disabled: roleOptions.isPending || roleOptions.isError,
        },
        resetButtonProps: { 'aria-label': '取消', disabled: saving },
      }}
      onFinish={async (values) => {
        if (saving) return false;
        setSaving(true);
        try {
          if (data) await updateUser(data.id, toUserInput(data, values));
          else
            await createUser({
              status: values.status,
              username: values.username || '',
              password: values.password || '',
              name: values.name || '',
              email: values.email || '',
              phone: values.phone || '',
              remark: values.remark || '',
              departmentId: values.departmentId ?? null,
              postId: values.postId ?? null,
              roleIds: values.roleIds || [],
            } as NewUser);
        } catch (error) {
          message.error(
            error instanceof Error ? error.message : '保存失败，请检查后重试',
          );
          setSaving(false);
          return false;
        }
        dirty.current = false;
        message.success(id ? '用户信息已更新' : '用户已创建');
        try {
          await onSaved();
        } catch {
          message.warning('用户已保存，列表暂未刷新，请点击列表刷新查看。');
        }
        setSaving(false);
        return true;
      }}
    >
      <div style={{ marginBottom: 24 }}>
        <Space>
          <Typography.Text strong>
            {data?.name || '创建新的运维账号'}
          </Typography.Text>
          {data && <Tag variant="filled">ID {data.id}</Tag>}
        </Space>
        <div className="motor-secondary" style={{ marginTop: 6 }}>
          {data
            ? '维护基础信息与访问设置。用户名创建后不可修改。'
            : '填写账号信息，并分配所需的访问角色。'}
        </div>
      </div>
      <h3 className="motor-section-title">基本信息</h3>
      <ProFormGroup>
        <ProFormText
          name="username"
          label="用户名"
          width={276}
          disabled={Boolean(id)}
          rules={[{ required: !id, min: 2, max: 64 }]}
          placeholder="设置登录用户名"
        />
        <ProFormText
          name="name"
          label="姓名"
          width={276}
          fieldProps={{ maxLength: 64 }}
          placeholder="请输入姓名"
        />
      </ProFormGroup>
      {!id && (
        <PasswordFields
          passwordName="password"
          passwordLabel="初始密码"
          size="medium"
        />
      )}
      <ProFormGroup>
        <ProFormText
          name="email"
          disabled={Boolean(id) && !access.canUserReset}
          label="邮箱"
          width={276}
          rules={[{ type: 'email', message: '请输入有效邮箱' }]}
          fieldProps={{ maxLength: 128 }}
          placeholder="name@example.com"
        />
        <ProFormText
          name="phone"
          label="联系电话"
          width={276}
          fieldProps={{ maxLength: 32 }}
          placeholder="请输入联系电话"
        />
      </ProFormGroup>
      <ProFormGroup>
        <ProFormSelect
          name="departmentId"
          label="所属部门"
          width={276}
          options={departmentOptions}
          disabled={!access.canDepartmentRead || !departments.isSuccess}
          placeholder="请选择部门"
          fieldProps={{ allowClear: false }}
        />
        <ProFormSelect
          name="postId"
          label="岗位"
          width={276}
          options={postOptions}
          disabled={!access.canPostRead || !posts.isSuccess}
          placeholder="请选择岗位"
          fieldProps={{ allowClear: false }}
        />
      </ProFormGroup>
      <h3 className="motor-section-title" style={{ marginTop: 8 }}>
        访问设置
      </h3>
      {roleOptions.isError && (
        <Alert
          type="error"
          showIcon
          title="角色选项加载失败"
          description="已保留原角色绑定。请重新打开后再保存。"
          style={{ marginBottom: 16 }}
        />
      )}
      <ProFormSelect
        name="roleIds"
        label="访问角色"
        mode="multiple"
        options={options}
        fieldProps={{
          loading: roleOptions.isPending,
          optionFilterProp: 'label',
        }}
        extra={
          data?.roleIds.some(
            (roleId) => getRoleStatus(roleId, allRoles) === 'disabled',
          )
            ? '已停用角色的现有绑定将保留；可主动移除。'
            : undefined
        }
        placeholder="请选择访问角色"
      />
      <ProFormRadio.Group
        name="status"
        label="账号状态"
        disabled={Boolean(protectedUser)}
        options={[
          { label: '启用', value: 'active' },
          { label: '停用', value: 'disabled' },
        ]}
        extra={
          protectedUser
            ? '当前账号和内置管理员不可停用。'
            : '停用后，该账号将无法继续访问平台。'
        }
      />
      <ProFormTextArea
        name="remark"
        label="备注"
        placeholder="补充账号用途或维护说明"
        fieldProps={{
          maxLength: 500,
          showCount: true,
          autoSize: { minRows: 2, maxRows: 4 },
        }}
      />
    </DrawerForm>
  );
}
