# 文档系统

供 Sub2API 自定义菜单嵌入的中英文文档站。阅读端、管理端都是 Vue 3；后台采用 Element Plus。一个 Node.js 应用提供两个页面和 API。正文与版本历史仍是 Markdown；设置、黑名单、访问与审计记录、设备授权及更新任务由独立 PostgreSQL 18 容器持久化。

**1.11 升级提示**：旧版需先停写备份，再按[迁移指南](deploy/operations.md#从旧版迁移)人工更新编排、环境变量和宿主代理。不要让旧代理直接跨版本安装。

| 入口 | 默认地址 | 用途 |
| --- | --- | --- |
| 阅读 | `http://127.0.0.1:8088/docs/` | 同源嵌入或独立阅读 |
| 后台 | `/docs/<DOCS_ADMIN_PATH>/` | 独立管理账号登录，入口仅由部署环境设置 |
| 健康检查 | `http://127.0.0.1:8088/docs/healthz` | 验证正文和管理数据库均可读取 |

## 部署

准备 Git、Docker Engine 或 Docker Desktop、Docker Compose v2（支持 `--wait`）、Node.js 24.12 或更新版本。仓库已公开，克隆和后台拉取更新均不需要 GitHub 凭据。不要把凭据放在克隆地址、镜像或配置示例中。

```sh
git clone https://github.com/w7500890-world/wendang-xitong.git docs
cd docs
npm run setup
# 首次启动前按下方 Linux 权限说明检查目录属主，并配置 .env
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
curl -fsS http://127.0.0.1:8088/docs/healthz
```

`setup` 只依赖 Node.js 自带模块，生成 `.env` 随机管理账号和密码、记录初始提交，并创建 `.data/runtime/`。不会覆盖现有 `.env`。请在服务器本地查看 `DOCS_ADMIN` 和 `DOCS_PASSWORD`，不要把文件发到群聊或 GitHub。默认只在本机回环端口监听。首次构建需能访问 npm 和 Docker 注册表。

**Linux 权限**：默认以 UID/GID 1000 运行。部署账号不是 1000 时，在 `.env` 中填入该非 root 账号的 `DOCS_UID`、`DOCS_GID`（用 `id -u`、`id -g` 查看）。确保容器用户能读写 `html/` 和 `.data/runtime/` 两个目录及其中的文件，部署账号可以读取 `.env`。不要使用 `chmod 777`，不要单独绑定挂载 Markdown 文件，原子保存需要在同目录重命名。Windows 使用 Docker Desktop 的 Linux 容器及项目目录共享。

**原静态站迁移**：先在站点根目录以外备份原文件及配置。使用一个新目录部署；将原 `md.md` 的内容放到 `html/zh.md`，准备对应的 `html/en.md`。两份文件均使用 UTF-8，不得为空。先在不同端口验证，然后切换原代理。不要让旧 Nginx 的 `root` 或 `alias` 继续直接暴露 Markdown、备份或管理数据。

### 配置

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

## Sub2API 同域接入

1. 在主站 HTTPS `server` 内引入 [Nginx 片段](deploy/nginx.conf)，按实际情况调整端口。先备份主站配置，执行 `nginx -t`，验证无误后 `nginx -s reload`。不能把整个仓库设置为静态站点目录。示例保留 `/docs/` 前缀，应用也兼容剥离前缀的反代。
2. 若 Nginx 在容器内，`127.0.0.1` 指向 Nginx 自身。让它与 docs 加入同一受控网络，将上游地址替换为 `http://docs:8080`，并在容器变更 IP 后刷新解析。反向代理应保留外部 Host 和端口、覆盖客户端 IP、只传文档会话 Cookie。检查上层 CDN、负载均衡和日志系统，避免记录含 Token 的查询参数。
3. 通过主站检查 `/docs/healthz` 返回 `{"ok":true}`，再打开 `/docs/` 和 `/docs/<DOCS_ADMIN_PATH>/`。在 Sub2API 自定义菜单填写完整同源地址，如 `https://你的域名/docs/`，不用手动拼接 Token 或显示参数。协议、主机和端口必须全部一致，不要用 `8088` 嵌入其他端口的主站。保留 `SAMEORIGIN` 与 `frame-ancestors 'self'`。
4. 默认允许匿名阅读。需要限制时，先配置 `SUB2API_API_BASE` 并重建容器，再在后台开启「仅限 Sub2API 登录用户」。读取正文时服务端用 Bearer Token 请求固定上游的 `/auth/me`，不信任 URL 的 `user_id`、`src_host`。未登录或失效返回 401，黑名单返回 403，停用或验证服务故障返回 503。上游应为 HTTPS 或隔离内网地址。独立阅读页的主站登录及控制台链接需要同域 Sub2API。
5. 检查「访问记录」中的来源 IP。使用代理时 `TRUSTED_PROXY` 应为应用实际看到的代理地址（Docker 映射后可能是网关）。只有该地址能提供 `X-Docs-Client-IP`。代理必须覆盖这个头并禁止绕过代理直连。未正确配置前不要封禁共用代理地址。

使用工单系统的完整编排时，先启动主站。新版 `deploy/stack.conf` 已预留 `/docs/`，网关容器按需解析 `docs:8080`。旧网关需先更新该文件，验证 `nginx -t` 后再重载。在文档 `.env` 中按实际部署设置以下值，执行 `docker compose up -d --build --wait docs`。不要加入数据库网络。

```dotenv
DOCS_NETWORK=tickets-live_internal
DOCS_NETWORK_EXTERNAL=true
TRUSTED_PROXY=172.30.211.30
SUB2API_API_BASE=http://sub2api:8080/api/v1
```

**阅读方式**：同源直链和新窗口优先使用 Sub2API 保存的 `sub2api_locale` 和 `theme`，其次使用链接携带的 `lang`、`theme`。都没有时与主站一致：中文浏览器显示中文，其他语言显示英文，配色跟随系统。跨标签页切换、页面恢复或重新获得焦点时同步偏好。文档不会改写主站设置。实际 iframe 跟随菜单参数及父页变化，隐藏页头且不保留空白；新窗口即使带 `ui_mode=embedded` 也保留独立页头。手机导航抽屉覆盖整个可视高度。后台「独立文档页名称」只控制该页头和文档标签页标题，不修改主站菜单、正文或语言。

独立页的「回到后台」使用同源 Sub2API `/api/v1/auth/me` 校验结果，管理员返回 `/admin/dashboard`，其他已登录用户返回 `/dashboard`。未登录时显示「登录」，通过主站登录后返回 `/docs/`。这与文档管理端的独立账号无关。

## 日常运营

- **内容**：`html/zh.md`、`html/en.md` 是唯一正文。一级标题分组、二级标题分页。每页目录优先提取三级及以下的小标题；没有小标题时提取段落或列表开头的加粗标题（例如 FAQ），再无条目则使用本页标题。宽屏右侧常驻，窄屏点击目录图标展开。可使用普通 Markdown、代码块、脚注、任务清单和 `[TOC]`。禁用原始 HTML。阅读端支持侧栏搜索、上一页/下一页、复制代码和移动导航。
- **发布**：中文和英文分别编辑、导入、预览、下载。每份最多 1 MiB；按 SHA-256 校验版本，通过同目录临时文件原子替换。若冲突，请下载草稿并刷新合并。保存与恢复前自动归档旧版，每种语言保留最近 30 份。外部编辑绕过历史及审计，请勿并行修改。
- **数据管理**：查看大小、更新时间、摘要、版本预览和恢复。恢复校验当前文件版本。登录失败限速，密码与 Token 不写入访问记录。
- **管理登录**：文档后台独立签发 JWT，使用 HttpOnly、SameSite=Strict Cookie，普通会话 8 小时。仅在个人设备勾选「记住密码」，有效期固定 30 天，不自动续期。管理库保存设备令牌指纹和到期时间，退出撤销当前凭证。旧版设备升级后需重新登录一次。保存、恢复和更新无需重复输入管理密码，服务端仍验证会话与来源并记录审计。
- **管理菜单与直链**：可在 Sub2API 添加仅管理员可见的同源管理菜单，例如 `https://example.com/docs/<DOCS_ADMIN_PATH>/`。同一浏览器内，菜单、新窗口和直链共用该设备授权。后台无需 `SUB2API_API_BASE`，不读取主站令牌。切换或退出主站不会注销后台，离开设备前请主动退出。工单和文档后台需分别登录。
- **报表与日志**：北京时间统计今天、近 7 或 30 天的成功读取量、独立 IP、语言分布和拒绝/失败。一次正文 GET 算一次读取，浏览器内切换章节不重复计数，IP 不等于账号数。记录支持搜索、日期范围、状态、语言筛选及 CSV 导出。操作日志单独查询。日志按设置保留 1 至 90 天，访问和操作合计约 5 万条，达到上限将清理最早记录。导出文件包含来源地址，请限制访问。
- **黑名单**：支持 IPv4、IPv6、CIDR、经验证的 Sub2API 用户 ID，可设截止时间及内部原因。启用用户限制前必须开启登录验证；先清除生效的用户规则才能重新开放匿名阅读。限制仅针对正文，不会锁死独立后台。

## 更新、备份与恢复

详见 [运维手册](deploy/operations.md)。后台「系统更新」依赖宿主机运行 `npm run updater`。代理离线时仍可正常阅读和编辑。应用容器内没有 Git 凭据或 Docker 控制权限。**切勿直接在运行目录 `git pull` 覆盖已修改的两份正文。**

## 开发与验证

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run test:ui
npm audit
```

UI 测试默认使用已安装的 Chrome，可通过 `BROWSER_CHANNEL` 指定兼容通道；截图在被忽略的 `.data/`。默认测试使用 PGlite，也可设置 `TEST_POSTGRES_URL` 指向专用空测试库，严禁使用生产库。非容器启动请另外配置 `PGHOST`、`PGPORT`、`PGDATABASE=docs`、`PGUSER`、`PGPASSWORD`，确保应用角色可在 public 中创建表，再运行 `npm run build` 和 `node --env-file=.env server/main.js`。不要与容器并行写同一目录。
