# 演示备忘 · 3 分钟主线

> 面试官现场看、或你录屏讲，都用这一页。目标不是"把页面翻一遍"，而是让他 3 分钟内看到
> **不可靠的模型输出 → 可校验、可降级、可重试的确定性渲染** 这条链路。

线上入口：<https://ybm666666.github.io/smart-city-fullstack/#/ai>

---

## 0. 开始前 60 秒（自己先做，不要当着面试官做）

- [ ] 打开 `/#/ai`，**先看顶部有没有「演示模式」横幅**
  - 没有 → 真模型就绪，直接开讲；
  - 有 → 见第 3 节「翻车点 2」。
- [ ] 若看到「正在唤醒 AI 服务（首次访问约需 30–60 秒）…」——正常，**别刷新**，见第 3 节「翻车点 1」。
- [ ] **可选兜底：演示前 5 分钟在 GitHub → Actions → `Keep Render backend awake` → `Run workflow` 手动跑一次。**
  本项目实际落在外部探活 **FastCron**（时区 `Asia/Shanghai` + cron `*/5 8-23 * * *`，北京时间
  08:00–23:59 每 5 分钟一次 `GET /api/chat/status`，详见 README「定时预热」段），已实测生效：三次采样
  `uptime` 678 → 704 → 1004 秒，增量等于采样时间差，越过 15 分钟休眠线也没归零。所以**自检给 `[PASS]`
  就不用跑**；只有自检给 `[WAIT]`（`uptime` 很小）时，才手动 Run 一下兜底。
  - 仓库里的 `.github/workflows/keep-render-awake.yml` 只当兜底、**不可依赖**：GitHub 对 `schedule`
    的调度在低活跃仓库上会被大幅降级（本仓库实测 `*/10` 应约 96 次/16h，实际只跑了 3 次：手动 Run 后
    隔 **6 小时 36 分** 才有第一次定时 run，两次定时 run 相隔 **11 小时 40 分**；其中一次探活后 20 分钟
    再查 `/api/health`，`uptime` 只剩 6 秒 —— 只是被叫醒了一下又睡了），仓库 60 天无提交后还会被自动停用。
  - 想彻底不用记这件事：**外部探活**（本项目用 [FastCron](https://www.fastcron.com)，cron-job.org
    同类也可以），或**升级 Render 付费实例**（$7/mo）关掉休眠。验证方式：`/api/health` 的 `uptime`
    应是几百秒并持续递增。
- [ ] 演示前先确认「版本对 + 它是醒着的」：
  ```bash
  curl -s https://nl2chart-api.onrender.com/api/health
  # 期望: "commit":"<最新提交>", "uptime": <一个较大的数>
  # uptime 只有几秒~几十秒 = 这个实例刚被你的请求叫醒，演示时还得等冷启动
  curl -s https://nl2chart-api.onrender.com/api/chat/status
  # 期望: {"code":0,"msg":"success","data":{"available":true,"model":"deepseek-chat"}}
  ```
  **只看 `commit` 不够**：它只说明线上版本没问题；要再确认 `uptime` 是较大的数，才说明进程已连续活着。
- [ ] 不想当场敲命令：双击仓库根目录的 **`演示前自检.bat`**（Windows）。它跑同一组请求，并按
  「`uptime` ≥ 60 秒 且 `commit` = 最后一次后端改动」直接打印 `PASS` / `WAIT` / `CHECK` 结论。

> 免费实例 15 分钟无流量会休眠，仓库里有个定时 workflow 想每 10 分钟探一次
> `/api/chat/status`（北京时间 08:00–24:00）把实例焐热 —— 但如上，它不可依赖。
> 撞上休眠也只是首屏多等几十秒，大屏三页的数据是本地 Mock，
> 所以**页面本身不会白屏**（AI 出图那块会先显示「正在唤醒」）。

---

## 1. 主线时间轴

| 时刻 | 你做什么 | 你讲什么（一句就够，不要背稿） |
| --- | --- | --- |
| 0:00 | 停在 `/#/ai`，先不输入 | 「这是 NL2Chart：一句话 → 配置 JSON → schema 校验 → 降级兜底 → ECharts 渲染。大屏只是它的验证台。」 |
| 0:20 | 点示例 **「用柱状图对比各区县数据」**（或自己输入「用柱状图对比重庆各区县 GDP」） | 「LLM 走 function calling 返回 `render_chart` 的结构化参数，不是让它写代码。」 |
| 0:40 | 右侧出图 + 左侧流式文字 | 「左边是模型给我的口径说明（数据来源、指标定义），右边不是截图，是配置渲染出来的图。」 |
| 1:10 | 点 **「查看配置 JSON」** | 「这就是模型返回的配置，可以对照上面这张图；`type/title/xAxis/series` 都是 schema 约束过的。」 |
| 1:30 | 改 **标题** → 图跟着变 | 「本地微调，改标题只重渲染不再请求模型 —— 说明渲染层和模型是解耦的。」 |
| 1:50 | 换 **图表类型**（柱状 → 折线），再删/加一条数据 | 「同一份配置改 `type` 就换图，这是所有页面共用一套渲染层的原因。」 |
| 2:10 | **新建会话** → 输入「用折线图看近半年 GDP 趋势」→ 来回切会话 | 「会话互不串味；会话落 localStorage，反序列化时逐字段校验 —— localStorage 属于不可信来源，不能直接 `JSON.parse` 就用。」 |
| 2:40 | 收尾（不要多讲） | 「这套链路有 106 条前端单测、44 条服务端测试、6 条 Playwright E2E，其中两条用例抓出过真实 bug。」 |

**讲完就停**，等对方提问 —— 他问什么你再展开第 4 节。

---

## 2. 三张底牌（被问数字时直接报）

| 项 | 数值 | 出处 |
| --- | --- | --- |
| 首屏关键 JS | **约 69–71 KB (gzip) / 预算 75 KB**（随构建 hash 小幅抖动，本次 69.36）；最大分块 165.49 / 预算 170 KB | `npm run analyze`（CI 里超预算直接 `exit 1`） |
| 测试 | 前端 **106**（11 文件）· 服务端 **44** · E2E **6** | CI 五个 job：verify-web / verify-server / e2e / build(analyze) / deploy |
| 错误分类 | `LLM_NOT_CONFIGURED`、`LLM_UNAUTHORIZED`、`LLM_RATE_LIMIT`、`LLM_TIMEOUT`、`LLM_UPSTREAM` | 后端返回 `errorCode`，前端 `describeLlmError()` 映射成「可重试 / 不可重试」 |

代码量级参考：`AiChatView.vue` 92 行（装配层），逻辑拆到 `AiSessionSidebar` / `AiChatThread` / `AiChartPreview`。

---

## 3. 翻车点 · 应急话术

### 翻车点 1：一直「正在唤醒 AI 服务」（冷启动）

- **现象**：页面正常显示骨架屏 + 「正在唤醒 AI 服务（首次访问约需 30–60 秒）…」，没有「演示模式」。
- **怎么讲**：「Render 免费实例刚被回收，首次请求要拉起来，30–60 秒。前端没有把它判成失败：
  单次请求超时放宽到 70 秒，探测总预算 75 秒、每 1.5 秒重试一次 —— 连不上算「还在唤醒」，
  实例重启时反代立刻回的 502/503 也算，只有预算耗尽才落回 Mock。」
- **怎么做**：等；或先切 `/#/` 讲大屏（本地数据，秒开），回头再切回 `/#/ai`。
- **60 秒还转圈**：新开标签页访问 <https://nl2chart-api.onrender.com/api/chat/status> 主动唤醒，
  等它返回 `available:true` 再回来点「发送」。
- **真的等满 75 秒**：页面会落回「演示模式」并写明原因 —— 那是最后一道保底，不是卡死；点横幅上的「重新连接」会重新探一次。

### 翻车点 2：出现「演示模式」横幅

- **现象**：输入框上方出现提示，页面仍然能出图（内置关键词规则）。
- **怎么讲**：分两种文案，不要混：
  - 「AI 服务暂时没有响应（免费实例可能刚休眠）」→ 后端没应答；
  - 「未检测到有效 API Key」→ 服务端没配 `LLM_API_KEY`。
  两者都走同一套降级，**降级路径有单测和 E2E 覆盖**，不是"但愿别挂"。
- **怎么做**：点横幅上的「重新连接」—— 它会带 `retry: true` 重新探测 `/api/chat/status`，后端醒来即切回真模型。

### 翻车点 3：报错限流（`LLM_RATE_LIMIT`，HTTP 429）

- **怎么讲**：「本服务做了 60 秒 30 次的限流，回来的是 `errorCode` 不是文案；
  前端按 errorCode 归到「可重试」，所以按钮还在，等几秒点重试即可。」
- 等 10 秒 → 点「重试」。

### 翻车点 4：模型吐的不是合法 JSON / 字段缺失

- **怎么讲**（这是本项目立项的原因，答得好加分）：
  「`extractJson` 从带 ```json 包裹、前言后语的脏文本里抠 JSON → `validateChartConfig` 按图表类型深度校验
  → 不通过就 `fallbackChartConfig` 降级。**模型怎么写都不把页面打崩**。」

### 翻车点 5：页面像旧版 / 按钮没反应

- Pages 缓存：`Ctrl + F5` 硬刷；或开无痕窗口。

### 翻车点 6：面试官说「我点开是 Mock 数据」

- **照实说**（README 里写明了，不要回避）：大屏 / 地图 / 图库三页的数据是构建期内置 Mock ——
  静态 Pages 没有 Node 进程，放本地能保证秒开、不因后端冷启白屏；
  **只有「AI 出图」这条链路指向公网后端**（`nl2chart-api.onrender.com`），Key 只在服务端。

---

## 4. 被追问时的展开点（按提问挑一个，别主动全讲）

1. **「为什么不用 SSE / WebSocket？」** → 流式说明用 `/api/chat/stream`，出图那一步是
   function calling 一次拿配置，分开是为了「图先出来、解释慢慢流」。
2. **「校验在校验什么？」** → 按 `type` 分支校验必填字段、轴长度、series 与数据长度一致、
   数值合法性；不通过不会抛异常，走 `fallbackChartConfig`。
3. **「后端为什么存明细表？」** → 存的是 `gdp_record` / `traffic_record` 明细行，
   `/api/dashboard/overview` 用 `GROUP BY / SUM / AVG` 现算 —— 回答得出"为什么这张表该删"。
4. **「Key 会不会泄漏？」** → 只在 Render 环境变量；前端打包产物里 grep 不到 `LLM_API_KEY`，
   旧的 `VITE_LLM_*` 已全部移除（`VITE_` 前缀会被内联进产物）。
5. **「E2E 抓到的 bug 是什么？」** → `exampleGroups` 不是 `ref` 导致示例库从未渲染；
   `ensureActive()` 返回原始对象导致出图后预览区永远空态 —— 两处都补了单测回归。
6. **「鉴权给谁用？界面上怎么没有登录」** → 演示页刻意不接登录（`web/src` 不调用 `/api/login`、`/api/me`）；
   鉴权在服务端接口层是完整的：`GET /api/me`、`POST /api/dashboard/realtime`、
   `PUT /api/dashboard/map/districts/:name` 都挂了 `authRequired`，无 token 一律 401（44 条服务端用例覆盖）。
   `POST /api/dashboard/realtime` 同样没有 UI 入口，用 curl / Postman 演示（见 README「诚实说明」）。

---

## 5. 相关链接

| 用途 | 地址 |
| --- | --- |
| 线上 AI 页（主入口） | <https://ybm666666.github.io/smart-city-fullstack/#/ai> |
| 数据大屏 / 地图 / 图库 | `/#/`、`/#/map`、`/#/gallery` |
| 后端健康检查 | <https://nl2chart-api.onrender.com/api/chat/status> |
| 仓库 / CI | <https://github.com/ybm666666/smart-city-fullstack> · Actions 页看 5 个 job |
| 仓库内其它文档 | [README](./README.md) · [API](./API.md) · `docs/openapi.json` |

> 本地起服务：`npm run dev`（前端 5173 + 后端 3000）；没有 Key 也能跑，前端会自动退回内置 Mock。
