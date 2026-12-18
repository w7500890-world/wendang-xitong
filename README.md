# 文档系统

供 Sub2API 自定义菜单嵌入的中英文文档站。阅读端、管理端都是 Vue 3；后台采用 Element Plus。一个 Node.js 服务同时提供页面、鉴权和文件操作，无数据库。不需要为两个页面分别启动容器。

| 入口 | 默认地址 | 用途 |
| --- | --- | --- |
| 阅读 | `http://127.0.0.1:8088/docs/` | 同源嵌入或独立阅读 |
| 后台 | `http://127.0.0.1:8088/docs/admin/` | 独立管理账号登录，入口可改 |
| 健康检查 | `http://127.0.0.1:8088/docs/healthz` | 验证两个正文文件均可读取 |

## 部署

准备 Git、Docker Engine 或 Docker Desktop、Docker Compose v2（支持 `--wait`）、Node.js 24.12 或更新版本。仓库已公开，克隆和后台拉取更新均不需要 GitHub 凭据。不要把凭据放在克隆地址、镜像或配置示例中。

```sh
git clone https://github.com/w7500890-world/wendang-xitong.git docs
cd docs
npm run setup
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
| `DOCS_PORT` | 本机监听端口，默认 `8088` |
| `DOCS_NETWORK` / `DOCS_NETWORK_EXTERNAL` | 默认由 Compose 创建独立网络。接入已有 Docker 网关时，分别填共享应用网络的名称和 `true` |
| `DOCS_REVISION` | 构建时写入的完整 Git 提交号，初始化时自动生成 |
| `SUB2API_API_BASE` | 可选，容器能访问的可信 API 根地址，例如 `https://example.com/api/v1`，不含 `/auth/me` |
| `TRUSTED_PROXY` | 可选，直连应用的可信代理单个 IP；留空忽略用户传来的 IP 头 |
| `DOCS_UID` / `DOCS_GID` | 可选，文件属主的 UID / GID |

更换密码或调整运行变量后执行 `docker compose up -d --no-build --force-recreate --wait docs`。普通会话在重启时失效；保持登录的设备可跨重启使用，更换管理账号或密码后原凭证失效。不要把 `docker compose config` 的完整输出发到公开渠道。管理地址在后台「系统设置」修改，改址后旧入口失效、所有管理员需重新登录；忘记地址可在 `.data/runtime/settings.json` 查看 `slug`。没有此文件时使用 `admin`。

## Sub2API 同域接入

1. 在主站 HTTPS `server` 内引入 [Nginx 片段](deploy/nginx.conf)，按实际情况调整端口。先备份主站配置，执行 `nginx -t`，验证无误后 `nginx -s reload`。不能把整个仓库设置为静态站点目录。示例保留 `/docs/` 前缀，应用也兼容剥离前缀的反代。
2. 若 Nginx 在容器内，`127.0.0.1` 指向 Nginx 自身。让它与 docs 加入同一受控网络，将上游地址替换为 `http://docs:8080`，并在容器变更 IP 后刷新解析。反向代理应保留外部 Host 和端口、覆盖客户端 IP、只传文档会话 Cookie。检查上层 CDN、负载均衡和日志系统，避免记录含 Token 的查询参数。
3. 通过主站检查 `/docs/healthz` 返回 `{"ok":true}`，再打开 `/docs/` 和 `/docs/admin/`。在 Sub2API 自定义菜单填写完整同源地址，如 `https://你的域名/docs/`，不用手动拼接 Token 或显示参数。协议、主机和端口必须全部一致，不要用 `8088` 嵌入其他端口的主站。保留 `SAMEORIGIN` 与 `frame-ancestors 'self'`。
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
- **发布**：中文和英文分别编辑、导入、预览、下载。每份最多 1 MiB；保存先复核管理密码，再按 SHA-256 校验版本，写入临时文件后替换。若提示冲突，请下载草稿并刷新合并。后台保存与恢复前自动归档旧版，每种语言保留最近 30 份。外部直接写文件绕过历史及审计，发布时不要并行修改同一个文件。
- **数据管理**：查看大小、更新时间、摘要、版本预览和恢复。恢复也需要密码和当前文件版本。登录及敏感操作校验连续失败会限速。账号、密码、Token 不写入访问日志。
- **管理登录**：默认使用 8 小时会话。仅在个人设备勾选「记住密码」，本次登录有效期固定为 30 天，不自动续期。浏览器仅保存随机 HttpOnly 设备 Cookie，服务端存储凭证指纹、身份绑定和到期时间。退出会撤销当前凭证；敏感操作仍须重新验证密码。
- **管理菜单与直链**：配置 `SUB2API_API_BASE` 后，可在 Sub2API 添加仅管理员可见的同源管理菜单，例如 `https://example.com/docs/admin/`。先登录主站，再从任一入口登录文档后台并勾选「记住密码」。同一浏览器内，菜单、新窗口和直链共用该设备授权；更换主站账号不能沿用授权。主站管理员身份本身不授予文档管理权。工单和文档后台需分别登录。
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

UI 测试默认使用已安装的 Chrome，可通过 `BROWSER_CHANNEL` 指定兼容通道；测试使用临时目录和独立浏览器，截图在被忽略的 `.data/`。本地不使用容器时，先运行 `npm run setup` 和 `npm run build`，再执行 `node --env-file=.env server/main.js`，默认监听 `127.0.0.1:8088`。不要与容器并行写同一目录。
