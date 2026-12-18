# 文档系统 · Sub2API

供 Sub2API 自定义菜单嵌入的中英文文档站。阅读端、管理端都是 Vue 3；后台采用 Element Plus。一个 Node.js 应用提供两个页面和 API。正文与版本历史仍是 Markdown；设置、黑名单、访问与审计记录、设备授权及更新任务由独立 PostgreSQL 18 容器持久化。

**首次安装**：[容器编排部署](#容器编排部署) · [配置表](#配置表) · [同域接入](#同域接入) · [首次登录与验收](#首次登录与验收)

**日常维护**：[更新与回滚](#更新与回滚) · [备份与恢复演练](deploy/operations.md#独立备份) · [常见问题](#常见问题) · [配套工单系统](https://github.com/w7500890-world/gongdan-xitong)

> 从 1.11 之前的文件版升级，请先停写并备份，再按[迁移指南](deploy/operations.md#从旧版迁移)迁移管理数据。请勿用仓库内的示例文档覆盖线上正文。

| 入口 | 默认地址 | 用途 |
| --- | --- | --- |
| 阅读 | `http://127.0.0.1:8088/docs/` | 同源嵌入或独立阅读 |
| 后台 | `/docs/<DOCS_ADMIN_PATH>/` | 独立管理账号登录，入口仅由部署环境设置 |
| 健康检查 | `http://127.0.0.1:8088/docs/healthz` | 验证正文和管理数据库均可读取 |

## 容器编排部署

默认使用 [docker-compose.yml](docker-compose.yml)，只需要启动一个 Compose 项目。主站已有 Sub2API 时无需重复安装主站，文档服务也能独立提供公开阅读。

| 服务 | 用途 | 端口和持久化 |
| --- | --- | --- |
| `docs` | 阅读页面、独立管理后台和 API | `127.0.0.1:8088` 转发至容器 `8080`；正文挂载 `html/`，历史及运行文件挂载 `.data/runtime/` |
| `docs-postgres` | 设置、黑名单、报表来源、审计、登录设备和更新状态 | 只在内部网络监听，数据存放在 `docs-pg` 卷，不与主站和工单共用 |

### 1. 获取代码

以下按 Linux Bash、宿主机 Nginx 或宝塔、域名 `api.example.com` 举例。请替换域名，使用有权运行 Docker 的部署账号，把仓库放在**网站根目录以外**。需要 Git、Docker、带 `--wait` 的 Compose、curl、Node.js 24.12+ 和 npm。宿主机只用 Node 生成配置和运行可选更新代理，前后端依赖由 Docker 安装。首次构建需能访问 GitHub、Docker 镜像仓库和 npm。

```bash
docker version
docker compose version
docker compose up --help | grep -- --wait
node -v
git clone https://github.com/w7500890-world/wendang-xitong.git docs
cd docs
chmod 644 deploy/init-postgres.sql
umask 077
npm run setup
chmod 600 .env
```

`setup` 检查 `html/zh.md` 和 `html/en.md`，创建 `.data/runtime/`，在 `.env` 生成随机后台路径、独立账号、密码、两组数据库口令及 Git 提交号。不会覆盖已有 `.env`。将配置加密备份到其他机器，切勿上传 GitHub 或发到公开日志。

### 2. 核对权限和配置

应用默认用 `1000:1000` 读写文件。以下只针对**新安装**，选择与你的账号对应的一种做法：

| 部署账号 | 做法 |
| --- | --- |
| 普通 Linux 用户 | 执行 `id -u` 和 `id -g`，在 `.env` 中按结果填写 `DOCS_UID` 和 `DOCS_GID`，并确认本用户拥有 `html/` 和 `.data/runtime/`。 |
| root 或宝塔终端 | 确认 UID/GID 1000 属于可信应用账号后执行 `chown -R 1000:1000 html .data/runtime`。也可以选择另一组非 root UID/GID 并同步填写 `.env`。不要改整个仓库或 `.env` 的属主。 |
| Windows Docker Desktop | 使用 Linux 容器并允许共享该目录。跳过 Linux 的 `chmod`、`chown`、`umask`，启动后同样检查容器写权限。 |

用 `vi .env` 编辑生成的文件，不要整份替换。**公开阅读**可保留默认值；**仅限主站登录用户**需填写 `SUB2API_API_BASE=https://api.example.com/api/v1`，启动并验证后再在后台打开限制。端口冲突可修改 `DOCS_PORT`，同时更改反代上游和下文检查地址。使用工单完整编排的内层网关时，请先看[共享网关](#共享网关)。

### 3. 启动并验收容器

```bash
docker compose config --quiet
docker compose up -d --build --wait --wait-timeout 180
docker compose ps
curl -fsS http://127.0.0.1:8088/docs/healthz
docker compose exec -T docs sh -ec 'test -s /content/zh.md && test -s /content/en.md && test -w /content && test -w /data/history && echo writable'
```

预期两个服务均为 `healthy`、探针返回 `{"ok":true}`、最后一条命令输出 `writable`。如果能读不能保存，确认目录和已有文件可由应用账号访问。保存时在**同一目录**创建临时文件后原子替换，不可只挂载两个单独的 Markdown 文件，也不要使用 `chmod 777`。

**原静态站迁移**：先在站点根目录以外备份原文件及配置。使用一个新目录部署；将原 `md.md` 的内容放到 `html/zh.md`，准备对应的 `html/en.md`。两份文件均使用 UTF-8，不得为空。先在不同端口验证，然后切换原代理。不要让旧 Nginx 的 `root` 或 `alias` 继续直接暴露 Markdown、备份或管理数据。

## 配置表

| `.env` 变量 | 说明 |
| --- | --- |
| `DOCS_ADMIN` | 独立管理账号，2 至 64 位，允许字母、数字、`_ . @ -` |
| `DOCS_PASSWORD` | 至少 16 位，建议使用随机生成值；不得复用主站密码 |
| `DOCS_ADMIN_PATH` | 管理入口单段，初始化随机生成 `admin-` 加 24 位十六进制字符，不含 `/` |
| `DOCS_PG_ROOT_PASSWORD`、`DOCS_PG_PASSWORD` | 初始化时分别生成的数据库管理员及应用角色密码，独立于主站和工单；已有卷改密须同步变更 PostgreSQL 角色 |
| `DOCS_PORT` | 本机监听端口，默认 `8088` |
| `DOCS_NETWORK` / `DOCS_NETWORK_EXTERNAL` | 默认由 Compose 创建独立网络。接入已有 Docker 网关时，分别填共享应用网络的名称和 `true` |
| `DOCS_REVISION` | 构建时写入的完整 Git 提交号，初始化时自动生成 |
| `SUB2API_API_BASE` | 可选，容器能访问的可信 API 根地址，例如 `https://example.com/api/v1`，不含 `/auth/me` |
| `TRUSTED_PROXY` | 可选，直连应用的可信代理单个 IP；留空忽略用户传来的 IP 头 |
| `DOCS_UID` / `DOCS_GID` | 可选，文件属主的 UID / GID |

更换管理密码或修改 `.env` 的 `DOCS_ADMIN_PATH` 后执行 `docker compose up -d --no-build --force-recreate --wait docs`，并同步修改 Sub2API 仅管理员可见的菜单。旧入口及旧设备授权失效。普通会话重启时失效。不要发布完整 `docker compose config` 输出。独立页标题为「文档 - 设置名称」或「Documentation - 设置名称」，管理端标题固定为「文档系统」。

## 同域接入

已有主站使用宿主机 Nginx 时，先备份站点配置，再执行：

```bash
sudo install -D -m 644 deploy/nginx.conf /etc/nginx/snippets/sub2api-docs.conf
```

在主站现有 HTTPS `server {}` 内加入：

```nginx
include /etc/nginx/snippets/sub2api-docs.conf;
```

使用宝塔时也可在网站的 Nginx 配置中直接粘贴[完整片段](deploy/nginx.conf)，两种方式不要同时使用。原来已有 `location /docs/` 时先合并或替换，不能重复定义。片段只去除入口 HTML 请求的查询参数，保留后台报表和记录筛选参数。不要把仓库目录作为静态站点直接开放。

```bash
sudo nginx -t && sudo nginx -s reload
curl -fsS https://api.example.com/docs/healthz
```

如果 Nginx 在容器内，`127.0.0.1` 指向 Nginx 自身。让它与 docs 加入同一受控应用网络，将上游地址替换为 `http://docs:8080`，并在容器变更 IP 后刷新解析。反代应保留原始 Host 和端口、覆盖客户端 IP、只传文档会话 Cookie。检查 CDN、负载均衡和日志，禁止记录含 Token 的完整 URL。

### 共享网关

使用[工单完整编排](https://github.com/w7500890-world/gongdan-xitong#全新安装)时，先启动主站。工单仓库的 [deploy/stack.conf](https://github.com/w7500890-world/gongdan-xitong/blob/main/deploy/stack.conf) 已预留 `/docs/`，网关按需解析 `docs:8080`，无需重复添加上面的 Nginx 片段。旧网关需先核对配置，验证 `nginx -t` 后再重载。将以下变量写入文档项目 `.env`，按实际 Compose 项目名和网关地址调整。不要加入主站数据库网络。

```dotenv
DOCS_NETWORK=tickets-live_internal
DOCS_NETWORK_EXTERNAL=true
TRUSTED_PROXY=172.30.211.30
SUB2API_API_BASE=http://sub2api:8080/api/v1
```

在文档目录按第 3 步启动，或对已部署的应用执行 `docker compose up -d --no-build --force-recreate --wait docs`。在服务器上执行 `curl -fsS http://127.0.0.1:8787/docs/healthz` 验证共享网关，再验证主站 HTTPS 地址。`8787` 是工单完整编排的默认 `SITE_PORT`，与文档自身的 `8088` 不同。

## 首次登录与验收

1. 用受控编辑器查看 `.env` 内的 `DOCS_ADMIN_PATH`、`DOCS_ADMIN` 和 `DOCS_PASSWORD`。例如入口值是 `admin-abc123`，后台就是 `https://api.example.com/docs/admin-abc123/`。示例不是固定入口。使用文档独立账号登录，不是主站或工单账号。
2. 在「中文文档」「英文文档」中预览并分别保存正文；在「数据管理」中核对版本。独立阅读页打开 `/docs/`，确认正文、导航、搜索和主题切换正常。
3. 在 Sub2API 创建自定义菜单，选择站内嵌入，填写 `https://api.example.com/docs/`。协议、域名、端口必须与主站完全一致，不手动拼接 Token 或显示参数。保留 `SAMEORIGIN` 与 `frame-ancestors 'self'`。
4. 默认允许匿名阅读。使用受限模式时，在「系统设置」开启「仅限 Sub2API 登录用户」。正文请求会通过固定上游 `/auth/me` 核验登录凭据，不信任 URL 的 `user_id` 或 `src_host`。分别用登录用户和隐私窗口检查，未登录读取正文应返回 401。
5. 在「访问记录」复核客户端 IP。`TRUSTED_PROXY` 应填应用实际看到的直连代理 IP（可能为 Docker 网关）。代理必须覆盖 `X-Docs-Client-IP` 并禁止绕过代理直连。核对前不要封禁共用代理地址。

**阅读方式**：同源直链和新窗口优先使用 Sub2API 保存的 `sub2api_locale` 和 `theme`，其次使用链接携带的 `lang`、`theme`。都没有时与主站一致：中文浏览器显示中文，其他语言显示英文，配色跟随系统。跨标签页切换、页面恢复或重新获得焦点时同步偏好。文档不会改写主站设置。实际 iframe 跟随菜单参数及父页变化，隐藏页头且不保留空白；新窗口即使带 `ui_mode=embedded` 也保留独立页头。手机导航抽屉覆盖整个可视高度。后台「独立文档页名称」只控制该页头和文档标签页标题，不修改主站菜单、正文或语言。

独立页的「回到后台」使用同源 Sub2API `/api/v1/auth/me` 校验结果，管理员返回 `/admin/dashboard`，其他已登录用户返回 `/dashboard`。未登录时显示「登录」，通过主站登录后返回 `/docs/`。这与文档管理端的独立账号无关。

## 日常运营

- **内容**：`html/zh.md`、`html/en.md` 是唯一正文。一级标题分组、二级标题分页。每页目录优先提取三级及以下的小标题；没有小标题时提取段落或列表开头的加粗标题（例如 FAQ），再无条目则使用本页标题。宽屏右侧常驻，窄屏点击目录图标展开。可使用普通 Markdown、代码块、脚注、任务清单和 `[TOC]`。禁用原始 HTML。阅读端支持侧栏搜索、上一页/下一页、复制代码和移动导航。
- **发布**：中文和英文分别编辑、导入、预览、下载。每份最多 1 MiB；按 SHA-256 校验版本，通过同目录临时文件原子替换。若冲突，请下载草稿并刷新合并。保存与恢复前自动归档旧版，每种语言保留最近 30 份。外部编辑绕过历史及审计，请勿并行修改。
- **数据管理**：查看大小、更新时间、摘要、版本预览和恢复。恢复校验当前文件版本。登录失败限速，密码与 Token 不写入访问记录。
- **管理登录**：文档后台独立签发 JWT，使用 HttpOnly、SameSite=Strict Cookie，普通会话 8 小时。仅在个人设备勾选「记住密码」，有效期固定 30 天，不自动续期。管理库保存设备令牌指纹和到期时间，退出撤销当前凭证。旧版设备升级后需重新登录一次。保存、恢复和更新无需重复输入管理密码，服务端仍验证会话与来源并记录审计。
- **管理菜单与直链**：可在 Sub2API 添加仅管理员可见的同源管理菜单，例如 `https://example.com/docs/<DOCS_ADMIN_PATH>/`。同一浏览器内，菜单、新窗口和直链共用该设备授权。后台无需 `SUB2API_API_BASE`，不读取主站令牌。切换或退出主站不会注销后台，离开设备前请主动退出。工单和文档后台需分别登录。
- **数据报表**：选择「自定义」「今天」「近 7 天」「近 30 天」查看访问量、独立 IP、语言分布及拒绝/失败。自定义按北京时间计算，含首尾两天，最晚到今天，最多 366 天。刷新保留当前筛选。超过日志保留期的日期显示「—」，不计入汇总；保留期内无访问显示 0。汇总独立 IP 按整个区间去重，不是每天相加。
- **访问记录与操作日志**：一次正文 GET 算一次读取，浏览器内切换章节不重复计数，IP 不等于账号数。支持搜索、日期范围、状态筛选及 CSV 导出，访问记录另可筛选语言。日志按设置保留 1 至 90 天，访问和操作合计约 5 万条，达到上限时清理最早记录。报表只能统计尚存日志。导出文件包含来源地址，请限制访问。
- **黑名单**：支持 IPv4、IPv6、CIDR、经验证的 Sub2API 用户 ID，可设截止时间及内部原因。启用用户限制前必须开启登录验证；先清除生效的用户规则才能重新开放匿名阅读。限制仅针对正文，不会锁死独立后台。

## 更新与回滚

**只运行 Compose 不会启动更新代理。** 代理在宿主机上运行，使用完整 Git 克隆和部署账号的 Docker 权限。公开仓库无需 GitHub Token，不向应用容器挂载 Docker socket。代理离线时仍可阅读和编辑。

在项目根目录执行下面三条命令。第一条应返回远端主分支，第二条默认输出 `sub2api-docs-docs`，第三条启动前台代理：

```bash
git ls-remote origin refs/heads/main
node scripts/updater.js --check-image
npm run updater
```

长期运行时先停止前台代理。按实际环境修改 [systemd 模板](deploy/docs-updater.service) 的 `User`、`WorkingDirectory`、`ExecStart`，确认该用户能读写部署目录并访问 Docker 后执行：

```bash
sudo install -m 644 deploy/docs-updater.service /etc/systemd/system/docs-updater.service
sudo systemctl daemon-reload
sudo systemctl enable --now docs-updater.service
sudo systemctl status docs-updater.service --no-pager
```

进入「系统更新 → 检查更新」，核对目标提交，再点击「立即更新」并确认。代理检查 `main`、构建测试、备份后只切换 `docs` 应用。完成后核对版本、提交、`/docs/healthz`、两种语言的正文和后台登录。应用更新不会修改宿主机 Git 工作树，**切勿从旧工作树重新构建或直接在运行目录 `git pull` 覆盖正文**。

| 场景 | 操作 |
| --- | --- |
| 定期备份 | 按[离线备份步骤](deploy/operations.md#独立备份)保存 `html/`、`.data/runtime/history/` 和管理库。另存 `.env`、反代配置和镜像标识。禁止执行 `docker compose down -v`。 |
| 单篇文档误改 | 在「数据管理」中选择语言，预览历史版本，核对后恢复。无需回滚整个应用。 |
| 新版本异常 | 查看代理日志和健康状态。先备份现状，再按[手动升级与回滚](deploy/operations.md#手动升级与回滚)选取对应任务 ID 的旧镜像。回滚应用不会自动还原正文或数据库。 |
| 换机恢复 | 在独立环境使用同一时间点的 `.tgz`、`.dump` 和对应配置，先做[恢复演练](deploy/operations.md#恢复演练)。不要在在线数据库上直接覆盖。 |

## 常见问题

| 现象 | 优先检查 |
| --- | --- |
| 容器未启动 | `docker compose ps`，再查 `docker compose logs --tail=80 docs docs-postgres`。确认端口可用、两份正文不为空、初始化 SQL 可读。 |
| 本机正常，域名 404 或 502 | 核对 Nginx 片段所在的站点、上游端口和网络。网关本身在容器内时不能用它的 `127.0.0.1` 访问宿主应用。 |
| 正文 401、403 或 503 | 依次核对登录状态、黑名单、文档开关及主站接口。管理后台使用独立账号，主站登录不能代替后台登录。 |
| 能读不能保存 | 重新执行第 3 步的写权限检查，确认容器 UID/GID 和两个挂载目录的属主一致。 |
| 后台提示代理未连接 | 在同一工作目录、同一 Docker 上下文检查 `--check-image`，并查看 `sudo journalctl -u docs-updater -n 50 --no-pager`。 |

更多信息见[运维手册](deploy/operations.md)。请勿公开 `.env`、登录链接参数、凭据或未脱敏的配置输出。

## 开发与验证

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run test:ui
npm audit
```

UI 测试默认使用已安装的 Chrome，可通过 `BROWSER_CHANNEL` 指定兼容通道；截图在被忽略的 `.data/`。默认测试使用 PGlite，也可设置 `TEST_POSTGRES_URL` 指向专用空测试库，严禁使用生产库。非容器启动请另外配置 `PGHOST`、`PGPORT`、`PGDATABASE=docs`、`PGUSER`、`PGPASSWORD`，确保应用角色可在 public 中创建表，再运行 `npm run build` 和 `node --env-file=.env server/main.js`。不要与容器并行写同一目录。
