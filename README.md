# AI 兴趣卡工坊（Interest Card Studio）

面向初中生的零代码单文件 HTML 互动创作工坊：学生无需懂代码、无需部署，只需选定预设或自己上传的离线素材、勾选互动积木（排行榜/投票/倒计时/3D 翻卡），或导入之前的期末报告思路，与 AI 对话即可在右侧实时试玩，支持一键发布到全班展厅并下载离线单文件 `.html`。

## 构建与启动

```bash
pnpm install --frozen-lockfile
pnpm run build
```

- **前端静态产物目录**：`dist/`（包含 `index.html`，支持 `NEXT_PUBLIC_BASE_PATH` 子目录部署）
- **独立后台产物目录与启动入口**：`dist-server/server.mjs`（零原生依赖，脱离源码树后可直接 `node dist-server/server.mjs` 启动）
- **健康检查接口**：`GET /api/health`（匿名返回 `200`）

## 环境变量说明（仅服务端读取，浏览器不存密钥）

| 环境变量 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `PORT` | 服务端监听端口 | `5178` |
| `HOSTNAME` | 服务端监听地址 | `0.0.0.0` |
| `DATA_DIR` | JSON 文件存储目录（全班展厅、排行榜、投票、思路库） | `./data` |
| `DEEPSEEK_API_KEY` | 模型服务密钥（可选；未配置时自动降级为内置本地演示模式） | 空 |
| `DEEPSEEK_BASE_URL` | 模型服务地址（可选） | `https://api.deepseek.com/v1` |
| `DEEPSEEK_MODEL` | 模型名称（可选） | `deepseek-chat` |

## 后端 API 路由（支持子目录相对路径 `./api/...`）

- `GET ./api/health` — 健康检查
- `POST ./api/ai/generate` — 服务端代理大模型生成单文件 HTML 兴趣卡
- `GET/POST ./api/gallery`、`POST ./api/gallery/:id/like`、`POST ./api/gallery/:id/play` — 全班展厅读写与点赞统计
- `GET ./api/cards/:id/db`、`POST ./api/cards/:id/scores`、`POST ./api/cards/:id/votes` — 单张兴趣卡的排行榜与投票存储
- `GET/POST ./api/notes` — 思路参考库读写

## 本地开发

```bash
# 仅体验前端与内置演示模式
pnpm dev

# 完整构建并启动前后端一体化服务
pnpm run build && pnpm start
```
