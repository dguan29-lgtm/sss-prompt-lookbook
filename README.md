# SSS Lookbook · 导演分镜与视觉提示词画册

> **Curated AI Cinema & Visual Prompt Directory** — 从 1,281 条原始创作手稿中去重精编出 **1,172** 组高成片率配方，覆盖 **12 大视觉场景**，内置逐秒镜头时间轴、多维模块拼装、变量实时改词与本地成图对照。

**在线访问地址**：[https://dguan29-lgtm.github.io/sss-prompt-lookbook/](https://dguan29-lgtm.github.io/sss-prompt-lookbook/)

![SSS Lookbook — Editorial Gallery 现代画廊模式](assets/preview.jpg)

![SSS Lookbook — Cinema Noir 暗房胶片模式](assets/preview-noir.jpg)

---

## 核心亮点

- **国际现代画廊杂志视觉（Editorial Lookbook）**
  - **现代画廊暖白 (`Editorial Gallery`)**：亚麻暖白画布 `#FAF8F5` × 浓黑现代排版与斜体衬线英文 × 国际先锋朱橙 `#FF441F`。
  - **暗房胶片模式 (`Cinema Noir`)**：一键切换夜间审片模式，保护暗光环境视觉体验。
- **1,172 组精编语料 · 12 大创作场景**
  - 涵盖：`视频分镜`、`写实摄影`、`游戏角色`、`图生图适配`、`卡牌卡面`、`分镜脚本`、`书法水墨`、`图片编辑`、`音乐配乐`、`漫画`、`SD 系列`、`通用提示词`。
  - 内置 **171 条** 视频逐秒分镜脚本、**405 条** `@图片` 多图参考联动配方、**21 条** 多维结构化模块配方。
- **导演级交互工作台**
  - **三视图详情工坊**：支持「正文语法高亮」「逐秒分镜时间轴（按时长比例切分）」「多维模块独立开关拼装」。
  - **实时变量改词 & 平台语法适配**：自动识别 `@图片1` 与引号文案槽位，一键追加 **Midjourney / 即梦 Seedance / 可灵 Kling / Flux** 平台语法与画幅增强参数，并支持另存为个人衍生版本。
  - **本地实拍效果图对照（IndexedDB）**：在详情弹窗支持点击、拖拽或直接 `Ctrl+V` 粘贴出图截图，纯本地持久化保存，零云端上传隐私风险。
  - **创作脚本篮 & 全量资产备份**：勾选多条提示词打包导出为 `Markdown` / `JSON` 项目脚本；支持一键导出/恢复全部个人收藏、创作与本地配图。
  - **高效检索与快捷键**：支持空格多词组合与 `-排除词`（如 `雨夜 -恐怖`），随时按 `/` 聚焦搜索、按 `Ctrl+K` / `⌘K` 呼出全局命令面板。

---

## 零依赖即开即用

本项目采用 **100% 纯静态零外部依赖架构**（无外部字体/CDN 阻塞，国内网络及手机微信内置浏览器均可极速加载）：

### 方式一：本地直接双击使用
克隆或下载仓库后，直接用浏览器双击打开根目录下的 `index.html` 即可完整使用全部功能（含离线 IndexedDB 图文对照）。

### 方式二：本地启动轻量预览服务
```bash
python -m http.server 8766
# 访问 http://127.0.0.1:8766/
```

### 方式三：重新构建精编语料（可选）
若你更新了 `data/` 下的原始提示词手稿，可运行构建脚本自动去重、分类并生成 `data/prompts.json` 与 `assets/prompts.js`：
```bash
python scripts/build_data.py
```

---

## 国内免 VPN 极速部署指南（推荐发微信群使用）

仓库已预置边缘静态缓存配置 `_headers`，无需任何构建命令（Build Command 留空，输出目录填 `.` 或 `/`），支持 30 秒一键免费托管：

1. **腾讯云 EdgeOne Pages（国内微信群首选，国内边缘节点秒开）**：登录 EdgeOne Pages 控制台 → 导入本 GitHub 仓库 → 直接部署。
2. **Cloudflare Pages（全球免备案直连）**：登录 Cloudflare Dashboard → `Workers & Pages` → 连接本 GitHub 仓库 → 直接部署即可获得 `*.pages.dev` 国内可直连域名。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源分享。欢迎自由使用、二次创作与分享。
