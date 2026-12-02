# EchoTutor · AI 英语口语私教（多端同步 PWA）

一款可自托管在自己服务器上的 AI 英语口语私教应用，支持手机与电脑浏览器访问（可添加到手机桌面作为 PWA 使用）。

## 核心功能

1. **沉浸式全英文口语对话**：内置日常聊天、咖啡点餐、旅行机场、职场汇报、模拟面试、兴趣电影及自定义话题，支持 A2 / B1-B2 / C1 难度调节和「盲听模式」。
2. **中文卡壳自动记录 + 独立「中文复盘本」**：对话中遇到不会说的表达可以直接夹杂或全说中文，系统会自动提取保存，汇总到跨会话的「中文复盘本」，支持地道英文建议、语音跟读与「已掌握」标记。
3. **三层强制全英文回复机制**：系统提示词 + 中文检测动态提醒 + 输出端中文字符拦截自动重写，确保无论你说多少中文，私教都**一律用自然英文回复并引导你继续说**。
4. **主动退出 → 完整记录 + 复盘分析报告**：对话在服务器端持续保持活跃（换设备可无缝接着聊），只有当你主动点击「结束对话」后才结束本轮，生成完整对话记录（含自己原声与私教语音回放）与结构化分析报告（综合评分、疑似发音纠错提示、表达语法优化、本轮中文卡壳复盘、实用词句卡片）。
5. **兼容 OpenAI / DeepSeek / 自定义 OpenAI 协议 API**：支持分别保存多个服务商配置，一键切换并测试连通性；API Key 使用 AES-256-GCM 加密存储在服务端。
6. **零额外付费语音方案（方案 C）**：
   - **语音识别（STT）**：默认使用服务器本地开源 Whisper（`@huggingface/transformers` + `ffmpeg`，支持中英混说）；也支持按需切换为 OpenAI / Groq 等兼容 Whisper API 或浏览器语音识别。
   - **私教朗读（TTS）**：默认使用免费微软 Edge 神经网络英文语音（美音/英音多音色 + 语速可调）；也支持切换为 OpenAI TTS 或浏览器朗读。

---

## 本地快速启动

前置环境：Node.js 24+、`ffmpeg`（已在 PATH 中）。

```bash
# 1. 安装前后端依赖
npm run install:all

# 2. 构建前端与后端
npm run build

# 3. 启动服务（默认 http://localhost:3000）
npm start
```

开发调试模式（分别在两个终端运行）：

```bash
npm run dev:server   # 后端热重载 :3000
npm run dev:client   # 前端 Vite :5173（自动代理 /api 到 :3000）
```

---

## 服务器部署（Docker 一键部署 + 多端同步）

```bash
# 1. 上传代码到服务器后，可选创建 .env
cp .env.example .env
# 编辑 .env 设置 APP_SECRET（建议 openssl rand -hex 32 生成）

# 2. 构建并后台启动
docker compose up -d --build
```

所有数据（SQLite 数据库 `app.db`、录音音频 `audio/`、本地 Whisper 模型缓存 `models/`）都持久化在 `./data` 目录中。

### 重要提示：手机麦克风必须使用 HTTPS

现代浏览器出于安全限制，**在非 `localhost` 环境下必须通过 HTTPS 才能调用手机/电脑麦克风录音**。

推荐使用 **Caddy** 一行配置自动申请免费 HTTPS 证书（见 `Caddyfile.example`）：

```caddyfile
tutor.yourdomain.com {
    reverse_proxy 127.0.0.1:3000
}
```

### 个人服务器安全建议

首次打开网页注册完你自己的账号后，可以将 `.env` 中的 `ALLOW_REGISTRATION` 设为 `false` 并重启容器：

```bash
ALLOW_REGISTRATION=false
```

这样就只有你自己的账号可以在手机、平板和电脑上登录同步，其他人无法注册。

---

## 首次使用步骤

1. 打开网址并注册/登录你的个人账号。
2. 进入「API 设置」，选择 **DeepSeek** 或 **OpenAI**，填写 API Key，点击「测试连通性」确认通过后点击保存。
3. （可选）在语音识别栏点击「预下载/预热模型」，提前把本地 Whisper 模型缓存到服务器（国内服务器已在 `docker-compose.yml` 中默认开启 `HF_ENDPOINT=https://hf-mirror.com` 镜像加速）。
4. 回到「口语练习」，选择场景开始对话；手机浏览器可点击「添加到主屏幕」获得原生 App 体验！
