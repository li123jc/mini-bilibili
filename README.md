---
title: Mini Bilibili
emoji: 📺
colorFrom: blue
colorTo: purple
sdk: docker
app_port: 7860
pinned: false
---

# 迷你B站(A站)

一个学习用的全栈视频网站:原生 Node.js + node:sqlite,无第三方依赖。

- 首页 `/`:视频列表
- 看视频页 `/watch.html`
- 支持注册/登录、上传、评论、点赞

> 部署在 Hugging Face Spaces(Docker)。免费档磁盘是临时的,重启后上传的视频和数据会重置,只保留种子数据。
