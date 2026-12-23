# AI 兴趣卡工坊

学生用文字描述玩法，服务端向 AI 请求完整的单文件网页。新版本通过基础检查和隔离试运行后进入创作记录。每件作品保留最近 5 个成功版本和对应对话。当前选中的版本如果更早，会额外保留到切换版本为止。星标不延长保留时间。可以下载 HTML，或主动发布到展厅让其他人试玩、复制和下载。

## 开发和验证

使用 Node 24 和 pnpm 10.33。安装后运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
node --test tests/studio.test.mjs
pnpm build
test -s dist-server/server.mjs
PORT=5189 pnpm start
```

启动后在另一个终端执行 `curl -fsS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5189/`，应返回 200。前端产物通过 `./assets/` 加载。启动时需要部署完整的 `dist` 和 `dist-server` 目录。

未设置 PORT 时本机默认访问 http://127.0.0.1:5178 。本地独立服务只用于开发，未启用平台身份校验。通过服务进程环境设置 DEEPSEEK_API_KEY，可选 DEEPSEEK_BASE_URL 和 DEEPSEEK_MODEL。凭据不进入客户端或仓库。没有模型时明确报错，无模板回退。仅启动 Vite 不提供模型服务。

## rdfz.ai

- 同步 lesson.application.json、sdk/server.cjs、server、scripts 及前端全部变动。构建生成 dist 和 dist-server，服务入口为 dist-server/server.mjs。不要提交构建目录、数据或本地配置。
- 需要课件启用学校数据、平台桥接和模型访问权限。模型调用使用当前请求的 runtimeServices.chatCompletion。服务端只依据平台身份和数据目录授权。会话未登录时点击「学生登录」。登录后才允许生成和发布。
- API 沿用当前课件挂载前缀。GET api/session 获取会话，POST api/ai/generate 接受 idea 及可选的 base（id、html），服务端生成提示词，返回 title、summary、html。发布探活使用静态首页 /，避免在没有请求上下文时走 SDK 业务接口。带上下文的 GET api/health 只检查服务存活。
- 工作台按身份隔离。浏览器缓存草稿、近期目录、前两个作品的当前网页和未确认的新网页。保存失败可手动重试。旧工坊的无身份草稿不会自动认领。清理浏览器数据前下载作品。导出的 HTML 可独立试玩，离线分数和投票仅在本次打开时保留。发布只提交当前作品及公开资料，不上传对话和历史。
- 前后端须同时部署。每次保存通过一次 POST api/workspace 提交 baseUpdatedAt、作品目录和未确认的新网页。服务端先写网页，再更新目录，成功后只清理原目录中已被淘汰的网页。早期版本的编号不会重复使用，教师看板按累计版数统计。发布到展厅的网页独立保留。旧版客户端请刷新后再使用。
- 同一学生的写入队列和班级看板缓存位于服务进程内，部署时请确保同一班级请求由同一进程处理。
- 班级模式由宿主按班级隔离，shared 模式使用共享展厅。课堂需要班级内展示时应选班级模式。正式使用前用学生入口验证一次真实生成、从同一版分别改出关卡编辑器和参数实验室、刷新、下载重开、第二台设备访问展厅。
