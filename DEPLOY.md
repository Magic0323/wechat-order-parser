# 部署到火山引擎 ECS

## 1. 本地构建镜像

```bash
cd wechat-order-parser
docker build -t wechat-order-parser .
```

构建时间约 5-10 分钟（需要下载 Ollama 和 Qwen 模型，约 1GB）。

## 2. 本地测试

```bash
docker run -p 3456:3456 wechat-order-parser
```

打开 `http://localhost:3456`，上传 CSV 测试解析、编辑、导出功能。

## 3. 推送到火山引擎镜像仓库

### 3.1 创建镜像仓库

登录 [火山引擎控制台](https://console.volcengine.com)，进入 **容器镜像服务 CR**，创建一个仓库，例如 `wechat-order-parser`。

### 3.2 登录并推送

```bash
# 登录火山引擎 CR（地址在控制台查看）
docker login cr-cn-beijing.volces.com

# 打标签
docker tag wechat-order-parser cr-cn-beijing.volces.com/<命名空间>/wechat-order-parser:v1

# 推送
docker push cr-cn-beijing.volces.com/<命名空间>/wechat-order-parser:v1
```

## 4. 创建 ECS 实例

1. 进入 **弹性云服务器 ECS**，点击 **创建实例**
2. 配置建议：
   - **镜像**：选择带 Docker 的公共镜像，或 Ubuntu 22.04（后续手动安装 Docker）
   - **规格**：4 核 8GB 起步（Ollama 1.5B 模型约需 2GB 内存）
   - **网络**：分配公网 IP
   - **安全组**：放行 3456 端口（入方向，TCP）
3. 创建完成后 SSH 登录

## 5. ECS 上运行

```bash
# 安装 Docker（如果镜像没带）
curl -fsSL https://get.docker.com | sh
systemctl start docker

# 登录 CR
docker login cr-cn-beijing.volces.com

# 拉取镜像
docker pull cr-cn-beijing.volces.com/<命名空间>/wechat-order-parser:v1

# 运行
docker run -d --name order-parser \
  --restart=always \
  -p 80:3456 \
  cr-cn-beijing.volces.com/<命名空间>/wechat-order-parser:v1
```

这里把容器内的 3456 映射到宿主机的 80 端口，访问时不需要加端口号。

## 6. 访问

浏览器打开 `http://<ECS公网IP>` 即可使用。

## 常见问题

**Q: 首次解析很慢？**
A: 1.5B 模型首次推理需要加载到内存，约 8-10 秒。后续请求秒级响应。

**Q: 不想用 LLM 兜底？**
A: 设置环境变量跳过：修改 `docker run` 添加 `-e SKIP_LLM=true`，然后修改 `server.js` 判断该变量。

**Q: 如何更新？**
A: 本地构建新镜像 → 推送新版本标签 → ECS 上 `docker pull` 新版本 → `docker stop/rm` 旧容器 → `docker run` 新容器。