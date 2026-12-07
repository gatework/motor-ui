import { ProFormText } from '@ant-design/pro-components';
import { Typography } from 'antd';
import { passwordBytes, validPassword } from '@/services/motor/account';

/** Form-only validation. Confirmation is never sent to /me/password. */
export default function PasswordFields({
  passwordName = 'newPassword',
  passwordLabel = '新密码',
  size = 'large',
}: {
  passwordName?: string;
  passwordLabel?: string;
  size?: 'large' | 'medium' | 'middle';
}) {
  return (
    <>
      <ProFormText.Password
        name={passwordName}
        label={passwordLabel}
        placeholder={`请输入${passwordLabel}`}
        fieldProps={{
          autoComplete: 'new-password',
          size: size === 'middle' ? 'medium' : size,
        }}
        rules={[
          { required: true, message: `请输入${passwordLabel}` },
          {
            validator: async (_, value: string | undefined) => {
              if (!value || validPassword(value)) return;
              throw new Error(
                `密码需为 6–72 个 UTF-8 字节，当前为 ${passwordBytes(value)} 字节`,
              );
            },
          },
        ]}
        extra={
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            长度为 6–72 字节（汉字通常占 3
            字节）；建议组合使用字母、数字与符号。
          </Typography.Text>
        }
      />
      <ProFormText.Password
        name="confirmation"
        label={`确认${passwordLabel}`}
        placeholder={`请再次输入${passwordLabel}`}
        dependencies={[passwordName]}
        fieldProps={{
          autoComplete: 'new-password',
          size: size === 'middle' ? 'medium' : size,
        }}
        rules={[
          { required: true, message: `请再次输入${passwordLabel}` },
          ({ getFieldValue }) => ({
            validator: async (_, value: string | undefined) => {
              if (!value || value === getFieldValue(passwordName)) return;
              throw new Error('两次输入的密码不一致');
            },
          }),
        ]}
      />
    </>
  );
}
