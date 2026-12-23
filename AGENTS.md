<!-- RDFZ lesson integration -->
# 兴趣卡工坊接入说明

## 子域名服务与构建

本应用运行在独立子域名根路径，使用现有 package.json 的 build 脚本构建 Vite 前端与独立 Node 服务。前端产物为 dist，服务入口为 dist-server/server.mjs。入口由 Node 自行提供静态资源与业务 API，不引入 rdfz-runtime/server.cjs，不加载仓库旧 SDK，不使用 bridge。Vite 保持 base: './'，业务 API 固定同源 /api/，不拼接旧挂载前缀。

部署配方、capabilities 与 learningDefinition 只保存在平台 Opus 目录。仓库已有 lesson.application.json 属历史配置，不作为当前子域名部署依据，不应把平台新配方写回该文件。

匿名 GET / 返回页面，GET /api/health 返回无身份健康检查，GET /api/session 始终可以读取当前会话。首页引用的资源由同一服务提供；不存在的资源返回 404，不回退为 HTML。

## 教师后台入口

平台普通页 /lesson/<id> 不注入旧式 context.teacher。教师查看结果应使用平台 /lesson/<id>/results 入口；子域名服务根据可信逐请求头 x-rdfz-user-role 判断权限，teacher 或 author 自动获得已有巡场看板及当前班级或共享空间数据的查看权限。前端会话 role 为 teacher 时展示 TeacherDashboard。所有 /api/teacher/* 请求仍由业务处理器再次验证教师身份，学生和访客不可访问。

## 学生登录和身份边界

平台请求头是唯一线上身份来源：x-rdfz-user-role、x-rdfz-mode，以及登录后的 x-rdfz-user-id、x-rdfz-user-name、x-rdfz-user-kind、x-rdfz-student-number、x-rdfz-user-group、x-rdfz-school-id、x-rdfz-class-id、x-rdfz-class-name。姓名与班名经过 decodeURIComponent 解码；无法解码时保留原值。guest 保留 kind: guest，不合并到普通学生身份。身份存储键由用户类型与平台 ID 的 SHA-256 摘要生成，避免文件名清洗导致不同身份碰撞。

server/server.mjs 每次请求重新读取上述头并映射为业务处理器所需的 context.student/context.teacher；不接受前端 userId、旧 JWT、邮箱或学号白名单。平台入口必须清除客户端伪造的 x-rdfz-* 头后注入可信值，应用服务只应经平台入口访问。没有 x-rdfz-user-role 时按契约回退本地开发身份 local_player；线上未登录请求必须明确传 anonymous，不能省略该头。

业务处理器原有 hosted 分支同时控制作者所有权检查。独立入口设置内部兼容标记 RDFZ_APPLICATION_TOKEN 以启用这些既有检查；该值不是登录凭据，身份始终来自本次请求头，且入口不调用旧 startServer。无请求头的本地开发会话向前端报告 hosted: false。

匿名启动和关闭登录框都保持页面稳定，不自动弹窗。学生登录及切换按钮仅在点击时执行 window.parent.postMessage({ type: 'rdfz:lesson-identity' }, '*')。父窗口发送 rdfz:lesson-identity-changed 后，前端不信任消息中的身份内容，而是重新读取服务端会话；跨域父窗口通过 event.source 校验。匿名业务请求返回 401，不能写入或查看班级作品；健康检查、首页和会话探活除外。

匿名草稿独立保存在本机 interest-card-studio:anonymous-draft，不自动上传或认领。已登录工作台本机缓存按班级、模式、角色、访客类型和用户隔离；输入中的草稿仅本机保存，成功作品与迭代历史按原有同步流程保存服务端。切换身份会卸载旧工作台并中止旧请求。旧本地开发 local_player 数据不会自动分配给任意平台学生。

## 存储与并发

所有业务数据统一位于 process.env.DATA_DIR || './data' 下的 interest-cards 子目录，保留原有学生目录、版本 HTML、展厅索引、互动数据与课堂摘要格式。平台 DATA_DIR 已按班隔离，不再从客户端传入班级或存储目录。shared 使用平台分配的共享存储空间。恢复历史文件时仍需保留其原始作用域，不能把旧匿名文件认领为学生记录。

复用 server/app.cjs 的短暂文件写锁与原子写入。锁只包裹本地文件读写；禁止在 withStoreWriteLock、withFileLock 或其他写锁内调用模型、lookupStudent 或耗时网络操作。现有生成请求在调用时固定 storageRoot 和 viewerKey，单人并发保护按作用域与所有者区分。后续若增加异步任务，应在创建时固定这些值，读取结果时重新验证当前请求身份。

## 模型封装

子域名模式不使用旧运行时模型 SDK。server/subdomain-model.mjs 导出 chatCompletion({ messages, maxTokens, timeoutMs, signal }) 和 chatCompletionStream，供服务端未来复用；非流式返回 { content }，流式逐段返回文本。server/server.mjs 将其传给原业务处理器，既有生成调用在当前请求内完成，保留取消与超时信号，不在写锁中调用。

代理地址依次读取 OPENAI_BASE_URL、DEEPSEEK_BASE_URL、AI_BASE_URL，最后保留原 DeepSeek 地址兜底。密钥依次读取 OPENAI_API_KEY、DEEPSEEK_API_KEY、AI_API_KEY；模型配置支持 OPENAI_MODEL、DEEPSEEK_MODEL、AI_MODEL 并保留原默认值。凭据仅在服务端环境设置，不进入浏览器。本次请求仅启用 studentLogin，不能假定平台已经开启 AI；有平台 AI 时由平台注入 OpenAI 兼容代理变量，未配置模型凭据时返回可重试的服务不可用提示，不提供伪造模型结果。

当前为自定义作品后端与教师巡场看板，不使用 Tier 2 托管字段接口，也不输出 learningDefinition。

## 验证记录

在只读环境中调用现有业务处理器验证了匿名健康检查与会话返回 200、匿名工作台访问返回 401、学生访问教师接口返回 403，以及 teacher 角色和 guest 类型映射。环境未安装 node_modules，未执行完整构建或产物冷启动；平台应进一步验证 build、首页与引用资源、匿名会话、学生隔离、访客隔离、教师看板和流式生成取消。
