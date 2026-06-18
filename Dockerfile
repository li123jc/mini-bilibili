# Hugging Face Spaces 用 Docker 跑你的 Node 服务器
FROM node:22-slim

# node:22 镜像自带 uid 1000 的 node 用户(HF Spaces 也以 uid 1000 运行),直接用它即可
USER node
WORKDIR /home/node/app

# 你的项目没有第三方依赖,直接把代码拷进来(归属设为 node,才有写权限建数据库/上传目录)
COPY --chown=node:node . .

# HF Spaces 默认走 7860 端口;server.js 用的是 process.env.PORT,会自动监听这里
ENV PORT=7860
EXPOSE 7860

CMD ["npm", "start"]
