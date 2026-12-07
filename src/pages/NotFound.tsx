import { history } from '@umijs/max';
import { Button, Result } from 'antd';
export default function NotFound() {
  return (
    <Result
      status="404"
      title="页面不存在"
      subTitle="请检查地址或返回工作台。"
      extra={
        <Button type="primary" onClick={() => history.push('/workbench')}>
          返回工作台
        </Button>
      }
    />
  );
}
