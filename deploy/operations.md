# 文档系统运维手册

## 运行边界

只运行一个应用实例，使用支持同目录原子重命名的本地文件系统。普通会话和限速状态保存在内存中。勾选「记住密码」时，设备凭证最多保留 30 天，重启后仍有效；更换管理账号、密码或管理入口会使旧凭证失效。文件目录不要共享给不受信任的用户或其他 Web 服务。生产环境必须启用 HTTPS；条件允许时对管理入口及其 API 再加 VPN 或来源白名单。

| 内容 | 宿主位置 | 容器位置 |
| --- | --- | --- |
| 已发布中英文 | `html/zh.md`、`html/en.md` | `/content/` |
| 设置及黑名单 | `.data/runtime/settings.json`、`rules.json` | `/data/` |
| 保持登录的设备指纹、身份绑定与到期时间 | `.data/runtime/devices.json`（可选） | `/data/` |
| 历史与记录 | `.data/runtime/history/`、`records.ndjson` | `/data/` |
| 更新状态及心跳 | `.data/runtime/update.json`、`.agent` | `/data/` |
| 更新备份 | `.data/backups/` | 不挂载 |
| 账号与运行配置 | `.env` | 按需注入环境变量 |

**撤销与恢复**：设备丢失时，停止文档服务，将 `devices.json` 移出运行目录后重新启动，即可撤销所有设备及普通会话。怀疑凭据泄露时同时更换管理密码。恢复历史备份时不要还原 `devices.json`，以免已注销但尚未过期的设备恢复访问。

**同源管理菜单验收**：先登录主站，从管理员菜单勾选「记住密码」登录文档后台，直接打开同一协议、主机、端口及管理路径，检查可以查看报表。退出后刷新两处都应要求登录。再反向从直链登录、打开菜单。主站身份存在时，设备绑定固定 `SUB2API_API_BASE` 验证的账号，主站 Token 正常刷新后同一账号可以继续使用。未配置该上游时只能匹配原 Token 指纹；没有主站身份时创建的独立直链授权不会自动转给后续主站账号。不要把服务内部端口当作主站同源地址。

## 后台更新

1. 在部署机器上使用完整的 Git 克隆，`origin` 必须是 `https://github.com/w7500890-world/wendang-xitong.git`，分支 `main`。公开仓库支持匿名拉取，不需要 GitHub 账号或 Token。以运行代理的系统账号先执行 `git ls-remote origin refs/heads/main`、`docker compose ps`，确认可无交互读取。保护主分支，严格审核可以发布 Web 和服务端代码的账号。
2. 在项目根目录前台运行 `npm run updater`。代理每 10 秒通过 Compose 在本地领取任务。Linux 可按实际部署账号、工作目录和 Node 路径调整 [systemd 示例](docs-updater.service)，安装到 `/etc/systemd/system/docs-updater.service` 后运行 `systemctl daemon-reload` 及 `systemctl enable --now docs-updater`。Windows 可在项目目录终端运行 `node scripts/updater.js`。同一项目只运行一个代理。代理需要 Docker 权限，等价于高权限宿主操作；不要把 Docker socket 或主机凭据挂进应用。
3. 后台点击「检查更新」。查看完整目标提交，确认变更后 15 分钟内点击「安装更新」并再次输入管理密码。任务只接受已检查的 SHA，重新拉取发现分支前移会拒绝安装。远端不得倒退或改写当前版本的提交历史。
4. 代理从目标提交导出代码，独立构建镜像，运行 npm 高危审计、Vue 生产构建和服务端测试，保存当前镜像标签与数据备份，随后短暂重建 docs 服务。备份和切换阶段暂停管理写操作；建议避开流量高峰。健康检查或版本检查失败时尝试回到旧镜像。刷新后台重新登录，检查当前提交、两份正文和访问记录。
5. 更新不会切换宿主 Git 工作区，也不覆盖运行目录的正文、历史、日志、规则或 `.env`。安装后不要从旧工作区直接执行 `--build`。`Dockerfile`、`.dockerignore`、`.gitattributes`、Compose 或宿主代理发生变化时需人工审核和更新。代理日志只输出任务 ID、阶段和版本，不要向外提供含密钥的环境配置。

**公开仓库不等于代理在线。** 只有源码压缩包或只运行应用容器时，没有宿主机进程领取任务。先核对 Git 历史包含当前运行提交，再从同一部署目录运行代理。用 `docker compose -f docker-compose.yml config --images docs` 确认输出为 `<项目名>-docs`，不能带固定版本标签。接入现有部署前请保留原镜像和编排备份。

## 独立备份

启用后台更新之前也要定期做离线备份，将副本加密保存在不同故障域。下面为 Linux 示例，从项目根目录运行，备份期间暂停更新代理和人工编辑。

```sh
umask 077
mkdir -p .data/backups
docker compose stop docs
tar -czf ".data/backups/manual-$(date +%Y%m%d-%H%M%S).tgz" html/zh.md html/en.md .data/runtime
docker compose up -d --no-build --wait docs
```

单独安全备份 `.env`、主站 Nginx 配置、当前提交和镜像标识。自动备份为 `.data/backups/<任务ID>.tgz`，包含 `content/zh.md`、`content/en.md` 和 `data/`，不含 `.env`。保留策略由部署方负责；检查剩余磁盘空间和备份可读性，不要将 `.partial` 当成完整备份。

## 手动升级与回滚

1. 记录 `docker compose exec -T docs node -p process.env.DOCS_REVISION`，停止更新代理，完成离线备份，旧目录保留不动。使用 `git clone` 在相邻新目录获取要部署的版本，核对仓库、提交、构建脚本和 Compose 差异。不要将私有文档再次提交到 Git。
2. 在新目录先运行 `docker build --build-arg VERIFY_UPDATE=1 --build-arg DOCS_REVISION=$(git rev-parse HEAD) -t docs-reviewed:local .` 验证版本。确认后停旧服务，将旧 `.env`、`html/zh.md`、`html/en.md` 和 `.data/runtime/` 复制到新目录，检查权限并将新 `.env` 中 `DOCS_REVISION` 改为实际目标提交。不要复用过时的心跳与任务锁。
3. 在新目录运行 `docker compose up -d --build --wait`。核对首页、英文页、管理登录、`/docs/healthz` 和容器提交号，确认后再将代理切换到新目录。严禁新旧实例同时写入同一数据路径。
4. 后台更新已为旧镜像保留 `<项目名>-docs:rollback-<任务ID>` 标签。若须手工退回，先备份最新文件，停止代理和服务，核实 `docker compose config --images docs` 结果。默认项目可用 `docker tag sub2api-docs-docs:rollback-<任务ID> sub2api-docs-docs:latest`，然后 `docker compose up -d --no-build --pull never --force-recreate --wait docs`。手工升级时也可以切回原目录和已核验的旧镜像。回滚镜像不会自动倒退数据。
5. 需要恢复文件时，先用 `tar -tzf` 核对可信备份内容，解到空目录，不要直接覆盖在线目录。自动包的 `content/` 对应 `html/`，`data/` 对应 `.data/runtime/`；手动包使用原目录结构。单份文档误改优先从后台「数据管理」恢复。整站恢复时先停服务并保留现状副本，再复制所需正文和业务数据，重启前确认权限及 `.env`，不要还原正在执行的任务状态。

## 排查

- 启动失败：检查 `docker compose logs --tail 60 docs`、两个非空文档、管理凭据、目录写权限和端口占用。不要公开完整日志或环境变量。
- 登录后仍回到登录页：检查外部 HTTPS、`Host`（含端口）、`X-Forwarded-Proto`、`Authorization`、`docs_desk` Cookie、`Set-Cookie` 和浏览器同源策略。不要记录这些凭证。确认主站账号仍有效、容器能访问 `/auth/me`。入口改址会注销所有会话；容器重建会注销未勾选保持登录的会话。
- 全部读者显示一个 IP：核对反代地址、Docker 网关和 `TRUSTED_PROXY`，勿直接信任来自公网的转发头。受限文档一直 401 或 503 时检查主站登录与可信 API 地址，不要通过 URL 传管理员密码。
- 更新显示离线：确认代理正在运行、与应用处于同一项目目录及 Docker 上下文。异常掉电后若仍有 `update.json.lock`，先确认没有任务运行，停代理与应用并备份数据，单独移走过期锁再启动。健康检查未恢复时从宿主机检查镜像与备份，不依赖不可用的后台页面。
