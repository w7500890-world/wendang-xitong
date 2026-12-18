# 文档系统运维手册

## 运行边界

只运行一个应用实例，使用支持同目录原子重命名的本地文件系统。普通会话和限速状态保存在内存中。勾选「记住密码」时，设备凭证最多保留 30 天，重启后仍有效；更换管理账号、密码或管理入口会使旧凭证失效。文件目录不要共享给不受信任的用户或其他 Web 服务。生产环境必须启用 HTTPS；条件允许时对管理入口及其 API 再加 VPN 或来源白名单。

| 内容 | 宿主位置 | 容器位置 |
| --- | --- | --- |
| 已发布中英文 | `html/zh.md`、`html/en.md` | `/content/` |
| 历史 Markdown | `.data/runtime/history/` | `/data/history/` |
| 设置及黑名单 | `docs-pg` 卷 | `docs_settings`、`docs_rules` |
| 管理 JWT 指纹、授权范围与到期时间 | `docs-pg` 卷 | `docs_devices` |
| 访问、操作审计及统计来源 | `docs-pg` 卷 | `docs_records` |
| 更新状态及心跳 | `docs-pg` 卷 | `docs_update` |
| 更新备份 | `.data/backups/` | 不挂载 |
| 账号与运行配置 | `.env` | 按需注入环境变量 |

`docs-postgres` 只在专用内部网络运行，不发布端口，不连接主站或工单数据库。PostgreSQL 18 数据目录的父目录 `/var/lib/postgresql` 挂载 `docs-pg`。`docs_app` 可以管理业务表，不能建库、创建角色或执行超级用户操作。管理员凭据和入口仍只来自环境配置。

**撤销与恢复**：设备丢失时，停代理及文档应用，执行 `docker compose exec -T docs-postgres psql -U docs_app -d docs -c 'DELETE FROM docs_devices'` 后再启动应用，即可撤销所有设备及普通会话。怀疑凭据泄露时同时更换管理密码。

## 从旧版迁移

1. 在维护窗口停宿主更新代理、`docs` 和外部编辑。备份旧镜像、编排、`.env`、`html/`、`.data/runtime/`。切勿用源码中的示例文档覆盖线上正文。
2. 审核新版编排、`deploy/init-postgres.sql` 和更新代理。保留原账号密码，在 `.env` 补齐 `DOCS_ADMIN_PATH=admin-<随机串>`、`DOCS_PG_ROOT_PASSWORD`、`DOCS_PG_PASSWORD`。入口用 `openssl rand -hex 12`，两个密码分别用 `openssl rand -hex 32` 生成。执行 `docker compose config --quiet`，核对卷名与目录权限。
3. `docker compose up -d --build --wait`。仅在空管理库首次初始化时，从原 `/data` 读取 `settings.json`、`rules.json` 与 `records.ndjson`，事务内核对数量。不转入旧入口、语言选择、设备或更新任务。坏行会中止并报告行号，先核对备份再重试，不要跳过数据。启动后执行日志保留策略。Markdown 正文和历史不入库。
4. 核对 `sha256sum html/*.md`、历史版本、设置、规则、报表和新登录。更新 Sub2API 管理员菜单、受信任 Git 基线和宿主代理，再恢复流量。旧文件留在受保护的离线备份内。跨回旧版须恢复与旧应用一致的文件快照和原编排，先处理升级后产生的增量数据。

**同源管理菜单验收**：从管理员菜单勾选「记住密码」登录文档后台，直接打开同一协议、主机、端口及管理路径，检查可以查看报表。再反向从直链登录、打开菜单。切换或退出主站账号后，文档后台仍应可用；主动退出文档后台后，两处均应要求登录。文档管理 JWT 的签名密钥由管理密码、账号和入口独立派生，和工单、主站不通用。旧版设备升级后需重新登录一次。仅受限阅读需要配置 `SUB2API_API_BASE`。共享电脑不要勾选保持登录，离开时单独退出各后台。

## 后台更新

1. 在部署机器上使用完整的 Git 克隆，`origin` 必须是 `https://github.com/w7500890-world/wendang-xitong.git`，分支 `main`。公开仓库支持匿名拉取，不需要 GitHub 账号或 Token。以运行代理的系统账号先执行 `git ls-remote origin refs/heads/main`、`docker compose ps`，确认可无交互读取。保护主分支，严格审核可以发布 Web 和服务端代码的账号。
2. 在项目根目录前台运行 `npm run updater`。代理每 10 秒通过 Compose 在本地领取任务。Linux 可按实际部署账号、工作目录和 Node 路径调整 [systemd 示例](docs-updater.service)，安装到 `/etc/systemd/system/docs-updater.service` 后运行 `systemctl daemon-reload` 及 `systemctl enable --now docs-updater`。Windows 可在项目目录终端运行 `node scripts/updater.js`。同一项目只运行一个代理。代理需要 Docker 权限，等价于高权限宿主操作；不要把 Docker socket 或主机凭据挂进应用。
3. 后台点击「检查更新」。查看完整目标提交，确认变更后 15 分钟内点击安装并确认，无需重复输入密码。任务只接受已检查的 SHA，重新拉取发现分支前移会拒绝安装。远端不得倒退或改写当前版本的提交历史。初始化 SQL 和宿主部署文件变更需人工审核。
4. 代理从目标提交导出代码，独立构建镜像，运行 npm 高危审计、Vue 生产构建和服务端测试，保存当前镜像标签与数据备份，随后短暂重建 docs 服务。备份和切换阶段暂停管理写操作；建议避开流量高峰。健康检查或版本检查失败时尝试回到旧镜像。刷新后台重新登录，检查当前提交、两份正文和访问记录。
5. 更新不会切换宿主 Git 工作区，也不覆盖运行目录的正文、历史、日志、规则或 `.env`。安装后不要从旧工作区直接执行 `--build`。`Dockerfile`、`.dockerignore`、`.gitattributes`、Compose 或宿主代理发生变化时需人工审核和更新。代理日志只输出任务 ID、阶段和版本，不要向外提供含密钥的环境配置。

**公开仓库不等于代理在线。** 只有源码压缩包或只运行应用容器时，没有宿主机进程领取任务。先核对 Git 历史包含当前运行提交，再从同一部署目录运行代理。接入现有部署前请保留原镜像和编排备份。

**镜像自检**：执行 `node scripts/updater.js --check-image`。只读检查，不领取任务、不切换容器。成功时只输出 `<项目名>-docs`。Compose 同时列出 PostgreSQL 等依赖镜像是正常现象。检查失败时核对 `docker compose -f docker-compose.yml ps -q docs` 只有一个运行实例、项目与服务标签正确，且使用未指定版本标签的默认应用镜像。宿主机代理回归测试：`node --test scripts/updater.test.js`。

旧代理若在「检查运行镜像」失败，请人工核对宿主机受保护文件的差异，更新到已审核的代理提交并只重启代理进程。应用容器不会自行更新宿主机脚本。旧脚本不识别 `--check-image`，会直接开始轮询，务必在替换后再自检。通过后从后台重新检查并确认安装。

## 独立备份

启用后台更新之前也要定期做离线备份，将副本加密保存在不同故障域。下面为 Linux 示例，从项目根目录运行，备份期间暂停更新代理和人工编辑。

```sh
set -eu
umask 077
mkdir -p .data/backups
docker compose stop docs
base=".data/backups/manual-$(date +%Y%m%d-%H%M%S)"
tar -czf "$base.tgz" html/zh.md html/en.md .data/runtime/history
tar -tzf "$base.tgz" >/dev/null
docker compose exec -T docs-postgres pg_dump -Fc -U docs_app -d docs > "$base.dump.partial"
docker compose exec -T docs-postgres pg_restore --file=/dev/null < "$base.dump.partial"
mv "$base.dump.partial" "$base.dump"
sha256sum "$base.tgz" "$base.dump" > "$base.sha256"
docker compose up -d --no-build --wait docs
```

另行安全备份 `.env`、Nginx 配置、当前提交和镜像标识。后台更新自动生成同一任务 ID 的 `.tgz`（`content/zh.md`、`content/en.md`、`data/history/`）和 `.dump`（管理数据库），两份都校验后才切换。不含 `.env`。不要将 `.partial` 当成完整备份。备份命令失败时先排障，注意恢复维护窗口中停止的应用。

### 恢复演练

在隔离主机使用新项目名和空 `docs-pg` 卷，先核对可信归档，将文件解至空目录，按下文映射恢复正文和历史。`base` 指向同一时间点的备份前缀。仅启动数据库，以下操作**只对恢复副本执行**：

```sh
set -eu
docker compose up -d --wait docs-postgres
docker compose exec -T docs-postgres pg_restore --exit-on-error --single-transaction --no-owner -U docs_app -d docs < "$base.dump"
docker compose exec -T docs-postgres psql -U docs_app -d docs -v ON_ERROR_STOP=1 <<'SQL'
SELECT kind,count(*) FROM docs_records GROUP BY kind;
DELETE FROM docs_devices;
UPDATE docs_update SET heartbeat=0,task='{"phase":"idle","at":0,"latest":""}'::jsonb;
SQL
```

核对后启动隔离应用，复核历史、报表、黑名单、登录和存储权限，再决定是否切换。禁止在线覆盖原库、删除原卷或将已撤销的设备恢复为有效状态。

## 手动升级与回滚

1. 记录 `docker compose exec -T docs node -p process.env.DOCS_REVISION`，停止更新代理，完成离线备份，旧目录保留不动。使用 `git clone` 在相邻新目录获取要部署的版本，核对仓库、提交、构建脚本和 Compose 差异。不要将私有文档再次提交到 Git。
2. 在新目录先运行 `docker build --build-arg VERIFY_UPDATE=1 --build-arg DOCS_REVISION=$(git rev-parse HEAD) -t docs-reviewed:local .` 验证版本。确认后停旧服务，将旧 `.env`、`html/zh.md`、`html/en.md` 和 `.data/runtime/` 复制到新目录，检查权限并将新 `.env` 中 `DOCS_REVISION` 改为实际目标提交。不要复用过时的心跳与任务锁。
3. 在新目录运行 `docker compose up -d --build --wait`。核对首页、英文页、管理登录、`/docs/healthz` 和容器提交号，确认后再将代理切换到新目录。严禁新旧实例同时写入同一数据路径。
4. 后台更新已为旧镜像保留 `<项目名>-docs:rollback-<任务ID>` 标签。若须手工退回，先备份最新文件并停止代理。服务仍在运行时用 `docker inspect --type container --format '{{.Config.Image}}' "$(docker compose ps -q docs)"` 核实唯一文档镜像；不要把 `config --images` 列出的依赖镜像作为回滚目标。停止文档服务后，默认项目可用 `docker tag sub2api-docs-docs:rollback-<任务ID> sub2api-docs-docs:latest`，然后 `docker compose up -d --no-build --pull never --force-recreate --wait docs`。手工升级时也可以切回原目录和已核验的旧镜像。回滚镜像不会自动倒退数据。
5. 需要恢复文件时，先用 `tar -tzf` 核对可信备份内容，解到空目录，不要直接覆盖在线目录。自动包的 `content/` 对应 `html/`，`data/` 对应 `.data/runtime/`；手动包使用原目录结构。单份文档误改优先从后台「数据管理」恢复。整站恢复时先停服务并保留现状副本，再复制所需正文和业务数据，重启前确认权限及 `.env`，不要还原正在执行的任务状态。

## 排查

- 启动失败：检查 `docker compose logs --tail 60 docs`、两个非空文档、管理凭据、目录写权限和端口占用。不要公开完整日志或环境变量。
- 后台登录后仍回到登录页：检查外部 HTTPS、`Host`（含端口）、`X-Forwarded-Proto`、`docs_desk` Cookie、`Set-Cookie`、服务器时钟和浏览器同源策略。不要记录这些凭证。入口改址会注销所有会话；容器重建会注销未勾选保持登录的会话。后台不请求 `/auth/me`。
- 全部读者显示一个 IP：核对反代地址、Docker 网关和 `TRUSTED_PROXY`，勿直接信任来自公网的转发头。受限文档一直 401 或 503 时检查主站登录与可信 API 地址，不要通过 URL 传管理员密码。
- 更新显示离线：确认代理正在运行、与应用处于同一项目目录及 Docker 上下文，检查数据库健康及 `docs_update` 心跳。健康检查未恢复时从宿主机检查镜像与备份，不依赖不可用的后台页面。
