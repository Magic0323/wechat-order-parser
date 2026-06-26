# WeChat Order Parser

微信订单消息解析器 — 将 [wechat-ocr](https://github.com/magic3007/wechat-ocr) 捕获的微信聊天记录解析为结构化销售表格。

> 微信消息 → OCR 截图 → CSV 导出 → **本工具解析** → 可编辑表格 → 导出 Excel

## 功能

- **规则解析** — 正则匹配处理常见格式：`80533黑色41*1`、`80521棕色43*1,40*1`
- **OCR 容错** — 处理 OCR 粘合文本（如 `43*140*1` 自动拆为 43\*1 + 40\*1）
- **LLM 兜底** — 规则失败时调用大模型智能识别（支持 Ollama 本地部署或云端 API）
- **Web 界面** — 拖拽上传 CSV/Excel → 一键解析 → 在线编辑表格 → 导出 CSV/Excel
- **CLI 命令行** — `node src/index.js 文件.csv` 批量输出
- **Excel 支持** — 导入导出均支持 .xlsx 格式
- **智能合并** — 同日期、同客户、同货号自动合并数量
- **输出格式** — 日期、客户、货号、数量、单价、合计（同组日期/客户名只显示一次）

## 解析示例

| 微信消息 | 解析结果 |
|---|---|
| `80533黑色41*1` | 货号: 80533黑色, 数量: 1 |
| `80521棕色43*1,40*1` | 货号: 80521棕色, 数量: 2 |
| `1808黑色43，兴奋` | 货号: 1808黑色, 数量: 1 |
| `10111大码` | 货号: 10111大码, 数量: 1 |
| `80573卡其` | 货号: 80573卡其, 数量: 1 |

颜色和大码后缀自动追加到货号中，数字尺码被丢弃，数量按货号合并。

## 环境要求

- Node.js >= 18
- （可选）Ollama — 如需 LLM 兜底

## 快速开始

### Web 界面

```bash
cd wechat-order-parser
npm install
node src/server.js
```

浏览器打开 `http://localhost:3456`，拖拽 wechat-ocr 导出的 CSV 或 Excel 文件，点击"解析"。

页面支持：
- 在线编辑任何单元格
- 添加/删除行
- 选择 CSV 或 Excel 格式导出
- 单价、合计列手动填写

### CLI 命令行

```bash
node src/index.js ../wechat-ocr/output/ERP测试-2026-06-25.csv
```

输出在 `output/` 目录下，包含 CSV、XLSX、HTML 三种格式。

## LLM 配置

默认使用本地 Ollama + Qwen2.5-1.5B（CPU 可运行，约 1GB）。首次使用需拉取模型：

```bash
ollama pull qwen2.5:1.5b
```

LLM 仅作为兜底 —— 规则解析失败时才会调用。绝大多数订单文本都能被规则处理，LLM 调用量极低。

如需使用云端 API，修改 `src/llm.js` 中的 `host` 和 `model` 参数。

## 部署

### Docker

```bash
docker build -t wechat-order-parser .
docker run -p 3456:3456 wechat-order-parser
```

Docker 镜像内置 Ollama + Qwen2.5-1.5B，开箱即用。详见 [DEPLOY.md](./DEPLOY.md)。

### 云服务器

支持火山引擎 ECS、阿里云 ECS 等，详见 [DEPLOY.md](./DEPLOY.md)。

## 项目结构

```
├── src/
│   ├── index.js          # CLI 入口
│   ├── server.js         # Web 服务
│   ├── parser.js         # 订单文本解析（正则规则）
│   ├── csv-reader.js     # OCR CSV 解析
│   ├── llm.js            # LLM 兜底（Ollama）
│   ├── output.js         # CSV/HTML/XLSX 输出
│   └── xlsx-writer.js    # Excel 写入
├── public/
│   └── index.html        # Web 前端页面
├── Dockerfile            # Docker 镜像
├── entrypoint.sh         # Docker 启动脚本
├── DEPLOY.md             # 部署指南
└── package.json
```

## 工作流程

```
wechat-ocr 导出 CSV
       │
       ▼
  上传 CSV/Excel
       │
       ▼
  规则解析（正则）── 成功 ──→ 结构化数据
       │ 失败
       ▼
  LLM 兜底解析
       │
       ▼
  同日期+客户+货号 合并数量
       │
       ▼
  在线编辑 → 导出 CSV/Excel
```

## License

MIT