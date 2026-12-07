import {
  DrawerForm,
  ProFormDependency,
  ProFormDigit,
  type ProFormInstance,
  ProFormRadio,
  ProFormText,
  ProFormTreeSelect,
} from '@ant-design/pro-components';
import { history } from '@umijs/max';
import { Alert, App, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import {
  createDepartment,
  type DepartmentInput,
  type DepartmentNode,
  toDepartmentInput,
  updateDepartment,
} from '@/services/motor/departments';
import styles from '../index.less';
import { departmentParentOptions } from '../service';

interface Props {
  department?: DepartmentNode;
  parentId: number | null;
  tree: DepartmentNode[];
  canSave: boolean;
  onClose: () => void;
  onSaved: (id: number, moved: boolean) => Promise<void>;
}

export default function DepartmentFormDrawer({
  department,
  parentId,
  tree,
  canSave,
  onClose,
  onSaved,
}: Props) {
  const { modal } = App.useApp();
  const formRef = useRef<ProFormInstance<DepartmentInput> | undefined>(
    undefined,
  );
  const dirty = useRef(false);
  const saving = useRef(false);
  const closePrompt = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const editing = !!department;
  const initial: DepartmentInput = department
    ? toDepartmentInput(department)
    : {
        parentId,
        name: '',
        sort: 10,
        leader: '',
        phone: '',
        email: '',
        status: 'active',
      };

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty.current && !saving.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    const unblock = history.block((transition) => {
      if (saving.current || closePrompt.current) return;
      if (!dirty.current) {
        unblock();
        transition.retry();
        return;
      }
      closePrompt.current = true;
      modal.confirm({
        title: '离开部门编辑？',
        content: '部门资料尚未保存，离开后将放弃本次修改。',
        okText: '放弃并离开',
        cancelText: '继续编辑',
        okButtonProps: { danger: true },
        onOk: () => {
          dirty.current = false;
          closePrompt.current = false;
          unblock();
          transition.retry();
        },
        onCancel: () => {
          closePrompt.current = false;
        },
      });
    });
    return () => {
      unblock();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [modal]);

  const requestClose = () => {
    if (saving.current || closePrompt.current) return;
    if (!dirty.current) {
      onClose();
      return;
    }
    closePrompt.current = true;
    modal.confirm({
      title: '放弃未保存的修改？',
      content: '关闭后，本次填写的部门资料将不会保存。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      okButtonProps: { danger: true },
      onOk: () => {
        dirty.current = false;
        closePrompt.current = false;
        onClose();
      },
      onCancel: () => {
        closePrompt.current = false;
      },
    });
  };

  return (
    <DrawerForm<DepartmentInput>
      open
      title={editing ? '编辑部门' : '新建部门'}
      width={640}
      formRef={formRef}
      grid
      rowProps={{ gutter: 20 }}
      initialValues={initial}
      disabled={pending || !canSave}
      autoFocusFirstInput={!editing}
      drawerProps={{
        destroyOnHidden: true,
        mask: { closable: false },
        closable: !pending,
        keyboard: !pending,
      }}
      submitter={{
        searchConfig: {
          submitText: editing ? '保存修改' : '创建部门',
          resetText: '取消',
        },
        submitButtonProps: { loading: pending, disabled: !canSave },
        resetButtonProps: { disabled: pending },
      }}
      onValuesChange={() => {
        dirty.current = true;
        setError(undefined);
      }}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
      onFinish={async (values) => {
        if (saving.current || !canSave) return false;
        saving.current = true;
        setPending(true);
        setError(undefined);
        const input = toDepartmentInput({
          ...values,
          parentId: values.parentId ?? null,
          name: values.name.trim(),
          leader: values.leader?.trim() ?? '',
          phone: values.phone?.trim() ?? '',
          email: values.email?.trim() ?? '',
        });
        let savedId: number;
        try {
          if (department) {
            await updateDepartment(department.id, input);
            savedId = department.id;
          } else {
            savedId = (await createDepartment(input)).id;
          }
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : '未能保存，请稍后重试。已保留填写内容。',
          );
          saving.current = false;
          setPending(false);
          return false;
        }
        // The command succeeded. A subsequent read failure must never replay it.
        dirty.current = false;
        await onSaved(
          savedId,
          !!department && department.parentId !== input.parentId,
        );
        saving.current = false;
        setPending(false);
        onClose();
        return true;
      }}
    >
      <div className={styles.formIntro}>
        <Typography.Paragraph type="secondary">
          {editing
            ? `更新「${department.name}」的组织归属与联系资料。`
            : '选择上级部门，填写组织名称与联系资料。'}
        </Typography.Paragraph>
        {error && (
          <Alert type="error" title="保存未完成" description={error} showIcon />
        )}
        <Typography.Title level={5}>组织信息</Typography.Title>
      </div>
      <ProFormTreeSelect
        name="parentId"
        label="上级部门"
        colProps={{ span: 24 }}
        placeholder="无上级部门（作为根部门）"
        fieldProps={{
          treeData: departmentParentOptions(tree, department?.id),
          treeDefaultExpandAll: true,
          treeNodeFilterProp: 'title',
          showSearch: true,
          allowClear: true,
        }}
        extra={
          editing
            ? '自身及下级部门不可选；清空后设为根部门。'
            : '可建立多级组织；不选择上级时创建根部门。'
        }
      />
      <ProFormDependency name={['parentId']}>
        {({ parentId: nextParent }) =>
          department && (nextParent ?? null) !== department.parentId ? (
            <div className={styles.formNotice}>
              <Alert
                type="info"
                showIcon
                title="将移动整个部门分支"
                description="下级部门随此部门一起移动，成员原有的部门归属保持不变。"
              />
            </div>
          ) : null
        }
      </ProFormDependency>
      <ProFormText
        name="name"
        label="部门名称"
        colProps={{ span: 16 }}
        placeholder="请输入部门名称"
        fieldProps={{ maxLength: 64, showCount: true }}
        rules={[
          { required: true, whitespace: true, message: '请输入部门名称' },
          { max: 64 },
        ]}
      />
      <ProFormDigit
        name="sort"
        label="显示排序"
        colProps={{ span: 8 }}
        fieldProps={{ precision: 0 }}
        rules={[
          { required: true, message: '请输入整数排序值' },
          { type: 'integer', message: '排序值需为整数' },
        ]}
        extra="同级按值从小到大排列"
      />
      <ProFormRadio.Group
        name="status"
        label="部门状态"
        colProps={{ span: 24 }}
        options={[
          { label: '启用', value: 'active' },
          { label: '停用', value: 'disabled' },
        ]}
        rules={[{ required: true, message: '请选择部门状态' }]}
      />
      <ProFormDependency name={['status']}>
        {({ status }) =>
          status === 'disabled' ? (
            <div className={styles.formNotice}>
              <Alert
                type="warning"
                title="停用仅修改部门状态"
                description="不会停用所属用户或下级部门，也不会撤销成员的角色权限。"
                showIcon
              />
            </div>
          ) : null
        }
      </ProFormDependency>
      <div className={styles.formSection}>
        <Typography.Title level={5}>联系资料</Typography.Title>
        <Typography.Paragraph type="secondary">
          以下信息为选填项，用于组织内部联系。
        </Typography.Paragraph>
      </div>
      <ProFormText
        name="leader"
        label="负责人"
        placeholder="请输入负责人姓名"
        colProps={{ span: 12 }}
        fieldProps={{ maxLength: 64 }}
        rules={[{ max: 64, message: '负责人最多 64 字' }]}
      />
      <ProFormText
        name="phone"
        label="联系电话"
        placeholder="可填写国际区号、座机或分机"
        colProps={{ span: 12 }}
        fieldProps={{ maxLength: 32 }}
        rules={[{ max: 32, message: '联系电话最多 32 字' }]}
      />
      <ProFormText
        name="email"
        label="联系邮箱"
        placeholder="例如 network@example.com"
        colProps={{ span: 24 }}
        fieldProps={{ maxLength: 128 }}
        rules={[
          { type: 'email', message: '请输入有效的邮箱地址' },
          { max: 128 },
        ]}
      />
    </DrawerForm>
  );
}
