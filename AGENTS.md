# visiongo.app（website）开发准则

本文件适用于 `visiongo.app/` 目录，是根目录 `AGENTS.md` 的补充，不得削弱或绕过根目录规则。

## 1. 定位

- website 是用户、组织、成员关系和桌面访问令牌的唯一签发方。VisionStudio、VisionEdge、VisionCloud 以及 VisionWeb 的桌面端 API 只验证它签发的令牌，不保存密码，不维护第二套用户体系。VisionWeb 网页端原有的本地登录随网页标注一起逐步下线；在此之前，它的用户只能通过关联 website 账号接入桌面端。
- 桌面登录与令牌接口的契约是 `SDK/schemas/identity.json`。website 是 TypeScript，不生成代码；改动必须通过 `SDK/tests/golden/identity/` 中样例的校验，契约变更按根目录第 3 节“SDK 先行”。

## 2. 两个版本

同一份源码（`worker/`、`src/`、`shared/`、`migrations/`）部署成两个独立的站点：

| | 国内版 | 国际版 |
|:---|:---|:---|
| 域名 | `https://visiongo.com.cn`（`www` 跳转到它） | `https://visiongo.app`、`www.visiongo.app` |
| 运行环境 | 主机 `ibm-rs240-lan202`，目录 `~/VISIONGO/visiongo.app`；独立的 Node 24（`runtime/bin/node`）通过 `deploy/server.mjs` 运行 Worker 构建产物，systemd 服务 `visiongo-website.service`，只监听 `127.0.0.1:8600`，经 FRP 与公网 nginx 对外 | 源码在 GitHub（`MingzhongShi/visiongo.app`），由 Cloudflare Workers 运行（`wrangler.jsonc`） |
| 数据库 | 本机 SQLite：`data/website.sqlite`，由 `deploy/database.mjs` 提供与 D1 兼容的接口 | Cloudflare D1（`visiongo_db`） |
| 密钥与配置 | 主机上的 `.env`（权限 0600） | `wrangler secret` |
| 定时任务 | `deploy/server.mjs` 内置的 5 分钟定时器 | `wrangler.jsonc` 的 cron |

规则：

- **数据各自独立**：国内版的数据只写本机 SQLite，国际版的数据只写 Cloudflare D1。两者之间不得同步、复制或互相覆盖；不得让一个版本读写另一个版本的数据库。用户需要跨版本迁移时，必须另行设计、经用户确认后用专门脚本执行。
- **代码保持一份**：业务逻辑只写在共享源码中，不得在某一个版本上直接修改代码。两个版本的差别只能出现在部署适配层（`deploy/`）、环境变量和 `wrangler.jsonc` 中。
- **只用两边都支持的能力**：Worker 代码访问数据库只能用 D1 接口中 `deploy/database.mjs` 也实现了的部分（`prepare`、`bind`、`first`、`all`、`run`、`batch`）。新增 Cloudflare 专有绑定（KV、R2、Analytics Engine、Queues 等）时，必须同时给国内版实现等价适配，或在缺少绑定时明确报错，不得静默丢数据。
- **站点地址不写死**：两个版本只用 `PUBLIC_ORIGIN` 区分（国际版在 `wrangler.jsonc` 的 `vars`，国内版在 `deploy/visiongo-website.service`）。Worker 生成链接、回调和邮件中的地址时使用请求的 origin，规范域名跳转读 `PUBLIC_ORIGIN`；构建时的 canonical、hreflang、sitemap、robots 由 `scripts/site-origin.mjs` 取值，`index.html` 与 `public/` 中的绝对地址写成 `__SITE_ORIGIN__`。不得把 `visiongo.app` 或 `visiongo.com.cn` 作为站点地址写进业务代码。
- **默认语言**：国内版在 `deploy/visiongo-website.service` 中设置 `DEFAULT_LOCALE=zh`，没有主动选择语言（Cookie `visiongo_locale`）的访问者从英文地址 302 到对应中文地址；国际版不设置，默认英文。
- **迁移只追加**：`migrations/` 中已发布的文件不得修改。国内版启动时按顺序执行未执行过的迁移并校验已执行文件的 sha256，改动旧文件会导致服务无法启动；国际版用 `wrangler d1 migrations apply visiongo_db --remote`。
- **令牌签名**：两个版本使用各自的签名私钥与声明：国内版 `iss=https://visiongo.com.cn`、`kid=website-desktop-1`（2026-10-28 起独立生产密钥），国际版 `iss=https://visiongo.app`、`kid=website-intl-1`（2026-10-31 起）。私钥只存在于各自的 `.env` 或 Cloudflare Secret，不得进入仓库或其他主机。各服务信任哪个版本、是否区分两个版本的签名，按 `docs/architecture/authentication.md` 执行。

## 3. 开发与测试

- 使用 Node 24 或更新版本（Worker 测试依赖 `node:sqlite`）。
- `npm test`：类型检查、构建、SEO 校验和 Worker 测试（内存 SQLite，以及 `scripts/deploy.test.mjs` 对 `deploy/database.mjs` 的测试）。默认按国际版地址构建。
- 国内版构建：`PUBLIC_ORIGIN=https://visiongo.com.cn VITE_ICP_RECORD=沪ICP备16001251号-3 npm test && npm run build:server`（`deploy/deploy-cn.sh` 已内置这两个值）。页脚的 ICP 备案号只由国内版构建传入，国际版不显示。
- 不提交 `.env`、`.dev.vars`、`data/`、`dist/`、`server-build/`、`runtime/`。

## 4. 部署

website 修改后两个版本都要部署，并在回复中分别说明结果；任一版本失败或被跳过都要如实说明。

- **国内版**（`ibm-rs240-lan202`）：
  1. 在干净且位于 `origin/main` 的检出里执行 `deploy/deploy-cn.sh`（否则脚本拒绝）：它在加密盘 `/srv/secure/build/website-cn-<时间>` 的 git 工作树里按国内版地址构建 `dist/` 和 `server-build/`（不用 `/tmp`；主机没有 npm，不在主机上构建），用完删除该工作树；
  2. 只把 `dist/`、`server-build/`、`deploy/`、`migrations/`、`package.json` 传到 `~/VISIONGO/visiongo.app`，**不传源码**；不得覆盖或删除主机上的 `.env`、`data/` 和 `runtime/`，除旧备份外不删除主机上的任何文件；
  3. 同一个 ssh 连接里先用 SQLite 在线备份 API 把 `data/website.sqlite` 备份到 `~/VISIONGO/visiongo.app-backups/`（保留最新 `KEEP_BACKUPS` 份，默认 10），再解包；
  4. 重启要 sudo，脚本只打印命令，由用户在主机上执行（`sudo systemctl restart visiongo-website`，并检查 `curl http://127.0.0.1:8600/api/health` 与 `journalctl -u visiongo-website`）。
- **国际版**（GitHub + Cloudflare）：
  1. 提交并推送到 GitHub（提交由用户执行时，等用户推送后再部署）；
  2. 带新迁移的 PR，合并前先把迁移应用到 D1（`wrangler d1 migrations apply visiongo_db --remote`，或经用户的 Cloudflare 连接执行）；GitHub Actions 的部署令牌没有 D1 权限，合入 `main` 后只执行 `wrangler deploy`；
  3. 访问 `https://visiongo.app/api/health` 确认正常。
- 不得把较旧的数据库备份恢复到较新的客户数据上。

## 5. 提交前检查

1. 改动是否只在共享源码中，部署差异是否只在 `deploy/`、环境变量和 `wrangler.jsonc` 中？
2. 新的数据库访问或平台能力在国内版的 Node + SQLite 环境下能否工作？
3. 迁移是否为新增文件，并能分别在 SQLite 与 D1 上执行？
4. 是否有写死的站点域名？
5. 令牌声明和接口是否仍符合 `identity.json` 与 golden 样例？
6. 两个版本是否都已部署并确认健康？

## 分支管理

- `main` 是主分支，禁止自动删除或作为临时分支清理。
- 大版本发布与长期维护分支统一以 `release_` 开头，例如 `release_v5`、`release_v6`、`release_v7`；所有 `release_` 分支均为非临时分支，禁止自动删除或作为临时分支清理。
- 非临时的客户分支统一以 `client_` 开头（例如 `client_BioLIHE`），不得在清理临时分支时删除。
- 临时分支代码合并到 `main` 分支后，即删掉临时分支；本地分支和 GitHub 远端分支必须一并删除。
- 删除临时分支前，确认改动已合入并推送到 GitHub 的 `main`；未合并的改动只有在用户明确授权丢弃时才能删除。
- 分支被工作树占用时，先保留工作树文件和未提交改动，再解除该工作树对分支的占用；不得为删除分支而强制删除工作树或其中的数据。

### 改动流程

所有改动按以下步骤进行，禁止直接推送到 `main`：

1. 从 GitHub 拉取最新的 `main`（`git fetch origin main`），以 `origin/main` 为起点。
2. 基于它创建临时分支，改动只提交到该临时分支。
3. 在该临时分支上完成测试。
4. 推送临时分支，开 PR 合入 `main`。Claude 对自己开的、已测试通过的 PR 直接合并，无需再询问用户。GitHub Actions 会运行：PR 上执行 `pnpm test` 和密钥扫描；合入 `main` 后会应用 D1 迁移并自动部署国际版。
5. 合并后删除临时分支，本地分支和 GitHub 远端分支一并删除。

## 源码安全规定（用户 2026-11-18 制定，所有项目、所有会话必须遵守）

目标：源码必须安全，哪怕开发电脑被偷走，源码也不能被读出。

1. 不得修改、关闭或绕过开发电脑的加密盘、开机解锁流程（向 Surface keygate 申请钥匙、用户在企业微信批准）和 Surface 上的钥匙服务。
2. 不得把源码或解密钥匙拷出加密盘，或放到其他机器、聊天、记忆、文档、提交中。
3. 不得新生成、借用或复制 SSH 密钥、令牌等凭据。
4. 任何涉及以上内容的改动，必须先问用户本人并得到亲手确认。
