# Hugging Face Spaces 用 Docker 跑你的 Node 服务器
FROM node:22-slim

# HF Spaces 容器以 uid 1000 运行,建一个同 uid 的用户,保证数据库/上传目录可写
RUN useradd -m -u 1000 user
USER user
WORKDIR /home/user/app

# 你的项目没有第三方依赖,直接把代码拷进来(归属设为 user,才有写权限)
COPY --chown=user:user . .

# HF Spaces 默认走 7860 端口;server.js 用的是 process.env.PORT,会自动监听这里
ENV PORT=7860
EXPOSE 7860

CMD ["npm", "start"]
