# motor-ui

Motor 网络运维控制台，直接从 `motor-plan/motor-streamlined-v3-3/app` 建立。使用 Ant Design Pro v6、Umi Max、React 和 Ant Design 6。原版的 21 个页面入口、设备配置工作台、对象与策略台账、批量访问需求、变更审批、风险治理和系统管理均在 `src/pages`。

## 使用发布包

v0.3.0 与 Motor v0.3.0 配套。下载此仓库 GitHub Release 中的 `motor-ui-v0.3.0-dist.tar.gz` 和 `SHA256SUMS`，校验并解压后将 `dist/` 部署到静态服务器。将 `/api/` 与 `/uploads/` 代理到 Motor，浏览器页面路由回退到 `index.html`。`dist/version.json` 记录构建所用的标签和提交。

```sh
shasum -a 256 -c SHA256SUMS
tar -xzf motor-ui-v0.3.0-dist.tar.gz
```

## 本地运行

使用 Node.js 24。安装锁文件中的依赖后启动前端。

```sh
npm ci
MOTOR_API_ORIGIN=http://127.0.0.1:8000 PORT=8187 npm run dev
```

访问 `http://127.0.0.1:8187`，使用 Motor 账号登录。开发服务器把 `/api/` 和 `/uploads/` 代理到 `MOTOR_API_ORIGIN`。部署生产包时，将相同路径转给 Motor，其余浏览器路由回退到 `dist/index.html`。

## Motor

使用同工作区的 `motor`，配置 PostgreSQL、Redis 和身份凭据后依次执行以下命令。迁移使用 00027 至 00036 的控制台接口。已有数据库应按现有运维流程执行迁移。

```sh
go run ./cmd/motor migrate up
go run ./cmd/motor seed
go run ./cmd/motor serve --with-worker
```

从 Motor 读取当前用户和菜单。源配置、配置版本、对象引用和风险均绑定实例和快照。批量查询和新申请共享同一录入组件，每条选中需求生成独立工单。修改已有策略前需接受差异，工单需要另一位有权限的账号审批。启用真实下发遵从后端部署开关、变更窗口和设备连接设置。

邮件找回需要配置 `MOTOR_RECOVERY_PUBLIC_ORIGIN`、`MOTOR_RECOVERY_SMTP_ADDRESS` 和 `MOTOR_RECOVERY_SMTP_FROM`。TLS、认证和发件策略见 Motor 的 `.env.example` 和 `config.example.yml`。设备采集、导入、分析及邮件任务依赖 worker。

## 验证

```sh
npm run check
npm run lint
npm run antd:lint
npm test
npm run build
```

`npm run test:e2e` 在专用联调库运行 `e2e/live`，默认使用本机 Chrome。将 `MOTOR_E2E_URL` 设为前端地址，`MOTOR_E2E_TOKEN` 设为联调管理员令牌。将 `MOTOR_E2E_INSTANCE_ID` 和 `MOTOR_E2E_SNAPSHOT_ID` 指向用 Motor 的 `internal/netops/firemon/testdata/panos.set` 导入并发布快照的测试实例，并为实例设置区域网段和测试连接凭据。成单和审批用例另需 `MOTOR_E2E_REVIEW_TOKEN`，对应独立账号须有 `network:deploy:list`、`network:deploy:query` 和 `network:deploy:approve` 权限。该用例在审批后停止。原版的交互验收脚本和测试数据保留在 `e2e` 与 `tests/fixtures/streamlined`。
