import {
  ModalForm,
  ProFormDigit,
  type ProFormInstance,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Typography } from 'antd';
import { useEffect, useRef } from 'react';
import {
  createRole,
  getRole,
  type RoleInput,
  updateRole,
} from '@/services/motor/roles';

type Values = Omit<RoleInput, 'permissions'>;

interface Props {
  roleId?: number;
  canQuery: boolean;
  canSave: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export default function RoleFormModal({
  roleId,
  canQuery,
  canSave,
  onClose,
  onSaved,
}: Props) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const formRef = useRef<ProFormInstance<Values> | undefined>(undefined);
  const isEditing = roleId !== undefined;
  const roleQuery = useQuery({
    queryKey: ['motor', 'roles', roleId],
    queryFn: () => {
      if (roleId === undefined) throw new Error('缺少角色 ID');
      return getRole(roleId);
    },
    enabled: isEditing && canQuery,
    retry: false,
  });
  const role = roleQuery.data;
  const ready = !isEditing || (canQuery && !!role && !roleQuery.isError);
  const saveMutation = useMutation({
    mutationFn: async (values: Values) => {
      if (!canSave || !ready)
        throw new Error('当前无法确认完整角色信息，暂不能保存。');
      const input: RoleInput = {
        key: role?.builtin ? role.key : values.key.trim(),
        name: values.name.trim(),
        sort: values.sort,
        status: role?.builtin ? role.status : values.status,
        remark: values.remark ?? '',
        // Ordinary PUT replaces grants: preserve detail, never use a list row.
        permissions: role ? [...role.permissions] : [],
      };
      return roleId !== undefined
        ? updateRole(roleId, input)
        : createRole(input);
    },
    retry: false,
  });

  useEffect(() => {
    if (role && !formRef.current?.isFieldsTouched())
      formRef.current?.setFieldsValue({
        key: role.key,
        name: role.name,
        sort: role.sort,
        status: role.status,
        remark: role.remark,
      });
  }, [role]);

  return (
    <ModalForm<Values>
      title={isEditing ? '编辑角色' : '新建角色'}
      width={640}
      open
      formRef={formRef}
      grid
      rowProps={{ gutter: 20 }}
      initialValues={{
        name: '',
        key: '',
        sort: 50,
        status: 'active',
        remark: '',
      }}
      disabled={!ready || !canSave || saveMutation.isPending}
      autoFocusFirstInput={!isEditing}
      modalProps={{
        destroyOnHidden: true,
        mask: { closable: false },
        loading: isEditing && canQuery && roleQuery.isPending,
        closable: !saveMutation.isPending,
        keyboard: !saveMutation.isPending,
      }}
      submitter={{
        searchConfig: {
          submitText: isEditing ? '保存修改' : '创建角色',
          resetText: '取消',
        },
        submitButtonProps: {
          disabled: !ready || !canSave,
          loading: saveMutation.isPending,
        },
        resetButtonProps: { disabled: saveMutation.isPending },
      }}
      onOpenChange={(open) => {
        if (!open && !saveMutation.isPending) onClose();
      }}
      onFinish={async (values) => {
        let saved: Awaited<ReturnType<typeof createRole>>;
        try {
          saved = await saveMutation.mutateAsync(values);
        } catch (error) {
          message.error(
            error instanceof Error
              ? error.message
              : '保存结果尚未确认，请核对后再试。',
          );
          return false;
        }
        queryClient.setQueryData(['motor', 'roles', saved.id], saved);
        message.success(
          isEditing ? '角色信息已保存' : '角色已创建，可继续配置权限',
        );
        try {
          await queryClient.invalidateQueries({ queryKey: ['roles-options'] });
          onSaved();
        } catch {
          message.warning('角色已保存，关联信息暂未刷新，请手动刷新后查看。');
          onClose();
        }
        return true;
      }}
    >
      <div style={{ width: '100%', margin: '0 10px 24px' }}>
        {isEditing && (!canQuery || roleQuery.isError) ? (
          <Alert
            type="error"
            showIcon
            title="无法读取角色详情"
            description="完整授权尚未确认，请关闭后重试。"
          />
        ) : role?.builtin ? (
          <Alert
            type="info"
            showIcon
            title="内置角色"
            description="名称、排序和备注可以修改；角色标识、状态与权限由系统维护。"
          />
        ) : (
          <Typography.Text type="secondary">
            维护角色的基本信息，权限在角色授权中单独配置。
          </Typography.Text>
        )}
      </div>
      <ProFormText
        name="name"
        label="角色名称"
        colProps={{ span: 12 }}
        placeholder="如：网络运维管理员"
        rules={[
          { required: true, whitespace: true, message: '请输入角色名称' },
          { max: 64, message: '最多 64 个字符' },
        ]}
        fieldProps={{ maxLength: 64 }}
      />
      <ProFormText
        name="key"
        label="角色标识"
        colProps={{ span: 12 }}
        placeholder="如：operator"
        disabled={role?.builtin}
        rules={[
          { required: true, whitespace: true, message: '请输入角色标识' },
          { max: 64, message: '最多 64 个字符' },
        ]}
        fieldProps={{ maxLength: 64 }}
      />
      <ProFormSelect
        name="status"
        label="状态"
        colProps={{ span: 12 }}
        allowClear={false}
        disabled={role?.builtin}
        options={[
          { value: 'active', label: '启用' },
          { value: 'disabled', label: '停用' },
        ]}
        rules={[{ required: true }]}
      />
      <ProFormDigit
        name="sort"
        label="排序"
        colProps={{ span: 12 }}
        fieldProps={{ precision: 0 }}
        tooltip="数值越小，排列越靠前"
        rules={[{ required: true, message: '请输入排序值' }]}
      />
      <ProFormTextArea
        name="remark"
        label="备注"
        colProps={{ span: 24 }}
        placeholder="简要说明这个角色的职责和使用范围"
        fieldProps={{ rows: 3, maxLength: 500, showCount: true }}
        rules={[{ max: 500 }]}
      />
    </ModalForm>
  );
}
