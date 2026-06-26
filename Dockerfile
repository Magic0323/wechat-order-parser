# wechat-order-parser Docker image
# Node.js 20 + Ollama + Qwen2.5-1.5B

FROM ubuntu:22.04

# Install Node.js 20
RUN apt-get update && apt-get install -y curl gnupg ca-certificates && \
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && \
    apt-get install -y nodejs && \
    rm -rf /var/lib/apt/lists/*

# Install Ollama
RUN curl -fsSL https://ollama.com/install.sh | sh

WORKDIR /app

# Copy source
COPY src/ ./src/
COPY public/ ./public/
COPY package.json ./

# Pull the model during build (baked into image)
RUN ollama serve & \
    sleep 3 && \
    ollama pull qwen2.5:1.5b && \
    kill %1 && \
    sleep 1

# Entrypoint: start Ollama daemon, wait, then start Node server
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 3456

ENTRYPOINT ["/entrypoint.sh"]