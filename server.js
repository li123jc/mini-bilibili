// ===================================================================
//  这是"后端服务器"。用 Node.js 运行它,它会一直待命,
//  随时回应浏览器的请求。可以把它想成一个 24 小时营业的小卖部。
// ===================================================================

// require 是"引入工具"。http 是 Node 自带的、用来开网络服务的工具;
// fs 用来读文件,path 用来处理文件路径。
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// 引入我们自己写的数据库模块,数据从这里取、往这里存
const db = require("./db");

// 登录令牌的"小本子":token -> 用户名。(存在内存里,重启服务器会清空)
const sessions = {};

// 两个小帮手,少写重复代码:
// 回一段 JSON
function sendJson(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}
// 收集请求带来的 JSON 内容,收完回调
function readBody(req, callback) {
  let body = "";
  req.on("data", chunk => { body += chunk; });
  req.on("end", () => {
    try { callback(JSON.parse(body)); }
    catch { callback({}); }
  });
}

// 准备存放上传视频的文件夹,没有就创建
const uploadDir = path.join(__dirname, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

// 不同文件类型要告诉浏览器它是什么,这张小表负责查
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mp4": "video/mp4",          // 视频
  ".webm": "video/webm",
  ".mov": "video/quicktime",    // Mac 录屏常见格式
  ".jpg": "image/jpeg",         // 封面图片
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

// ===== 创建服务器:每当有人来访问,下面这个函数就被调用一次 =====
// req = request(对方的请求,想要什么);res = response(我们的回应)
const server = http.createServer((req, res) => {
  console.log("有人请求:", req.url);   // 在终端打印,方便你观察

  // —— 情况一:GET /api/videos —— 要数据(从数据库取出所有视频)
  if (req.url === "/api/videos" && req.method === "GET") {
    const videos = db.getVideos();   // ← 从数据库读,而不是写死的数组
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(videos));
    return;
  }

  // —— 注册:POST /api/register ——
  if (req.url === "/api/register" && req.method === "POST") {
    readBody(req, ({ username, password }) => {
      if (!username || !password) return sendJson(res, 400, { error: "用户名和密码不能为空" });
      if (db.userExists(username)) return sendJson(res, 400, { error: "用户名已被注册" });
      db.createUser(username, password);
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // —— 登录:POST /api/login —— 验证成功就发一张令牌 token ——
  if (req.url === "/api/login" && req.method === "POST") {
    readBody(req, ({ username, password }) => {
      if (!db.verifyUser(username, password)) return sendJson(res, 401, { error: "用户名或密码错误" });
      const token = crypto.randomBytes(16).toString("hex");  // 随机生成一张令牌
      sessions[token] = username;                            // 记在小本子上:这张令牌属于谁
      sendJson(res, 200, { token, username, isAdmin: db.isAdmin(username) });
    });
    return;
  }

  // —— 情况二:POST /api/videos —— 发布视频(需要登录,UP主自动用登录的人)——
  if (req.url === "/api/videos" && req.method === "POST") {
    const username = sessions[req.headers.authorization]; // 前端把令牌放在 Authorization 头里
    if (!username) return sendJson(res, 401, { error: "请先登录再发布" });
    readBody(req, (v) => {
      db.addVideo(v.title, username, v.views || "0", v.src, v.cover); // UP主=登录用户;带上封面
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // —— 改标题:POST /api/videos/update —— 需要登录,且只能改自己的视频 ——
  if (req.url === "/api/videos/update" && req.method === "POST") {
    const username = sessions[req.headers.authorization];
    if (!username) return sendJson(res, 401, { error: "请先登录" });
    readBody(req, (v) => {
      if (!v.title) return sendJson(res, 400, { error: "标题不能为空" });
      // 站长能改任何视频;普通用户只能改自己的
      const changed = db.updateVideo(v.id, v.title, v.cover, username, db.isAdmin(username));
      if (changed === 0) return sendJson(res, 403, { error: "只能修改你自己发布的视频" });
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // —— 删除视频:POST /api/videos/delete —— 需登录,自己的或站长才能删 ——
  if (req.url === "/api/videos/delete" && req.method === "POST") {
    const username = sessions[req.headers.authorization];
    if (!username) return sendJson(res, 401, { error: "请先登录" });
    readBody(req, (v) => {
      const ok = db.deleteVideo(v.id, username, db.isAdmin(username));
      if (ok === 0) return sendJson(res, 403, { error: "只能删除你自己发布的视频" });
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // —— 看评论:GET /api/comments?video=视频标题 ——
  if (req.url.startsWith("/api/comments") && req.method === "GET") {
    const u = new URL(req.url, "http://localhost");
    const video = u.searchParams.get("video") || "";
    sendJson(res, 200, db.getComments(video));
    return;
  }

  // —— 查点赞:GET /api/likes?video=标题 —— 带上令牌就能知道"我"点没点 ——
  if (req.url.startsWith("/api/likes") && req.method === "GET") {
    const u = new URL(req.url, "http://localhost");
    const video = u.searchParams.get("video") || "";
    const username = sessions[req.headers.authorization]; // 没登录就是 undefined
    sendJson(res, 200, db.getLikeInfo(video, username));
    return;
  }

  // —— 点赞/取消:POST /api/likes —— 需要登录 ——
  if (req.url === "/api/likes" && req.method === "POST") {
    const username = sessions[req.headers.authorization];
    if (!username) return sendJson(res, 401, { error: "请先登录再点赞" });
    readBody(req, (b) => {
      if (!b.video) return sendJson(res, 400, { error: "缺少视频" });
      sendJson(res, 200, db.toggleLike(b.video, username));
    });
    return;
  }

  // —— 发评论:POST /api/comments —— 需要登录 ——
  if (req.url === "/api/comments" && req.method === "POST") {
    const username = sessions[req.headers.authorization];
    if (!username) return sendJson(res, 401, { error: "请先登录再评论" });
    readBody(req, (c) => {
      if (!c.video || !c.text) return sendJson(res, 400, { error: "评论内容不能为空" });
      db.addComment(c.video, username, c.text);
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // —— 情况三:POST /api/upload —— 接收上传的视频文件,存进 uploads/ ——
  // 前端直接把文件的"原始字节"作为请求内容发过来,
  // 文件名通过网址参数 ?name=xxx 告诉我们。
  if (req.url.startsWith("/api/upload") && req.method === "POST") {
    const u = new URL(req.url, "http://localhost");
    const safeName = (u.searchParams.get("name") || "video.mp4").replace(/[^\w.\-]/g, "_");
    // 加时间戳前缀,避免不同人传同名文件互相覆盖
    const filename = Date.now() + "-" + safeName;
    const out = fs.createWriteStream(path.join(uploadDir, filename));
    // req.pipe(out):把流进来的文件字节,源源不断写进文件。比手动收集省事。
    req.pipe(out);
    out.on("finish", () => {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      // 把存好的地址告诉前端,前端再拿它去发布视频
      res.end(JSON.stringify({ url: "/uploads/" + filename }));
    });
    return;
  }

  // —— 情况四:对方来要文件(网页 /、/index.html、/watch.html,或 /uploads/视频)——
  // 访问根路径 "/" 时,默认给 index.html。去掉网址里可能的 ?参数。
  let urlPath = req.url.split("?")[0];
  let filePath = urlPath === "/" ? "/index.html" : urlPath;
  filePath = path.join(__dirname, decodeURIComponent(filePath)); // 拼成真实路径(中文名要解码)
  const ext = path.extname(filePath);
  const contentType = mimeTypes[ext] || "text/plain";

  fs.stat(filePath, (err, stat) => {
    if (err) {                       // 文件不存在
      res.writeHead(404);
      res.end("404 找不到页面");
      return;
    }

    const range = req.headers.range; // 浏览器播视频时会带 Range:"我要第几字节到第几字节"
    if (range) {
      // 解析 "bytes=1000-" 这样的范围,只发出这一小段(边下边播、可拖动)
      const [startStr, endStr] = range.replace("bytes=", "").split("-");
      const start = parseInt(startStr, 10);
      const end = endStr ? parseInt(endStr, 10) : stat.size - 1;
      res.writeHead(206, {                       // 206 = 部分内容
        "Content-Type": contentType,
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      // 普通文件(网页等):整个发过去
      res.writeHead(200, { "Content-Type": contentType, "Content-Length": stat.size });
      fs.createReadStream(filePath).pipe(res);
    }
  });
});

// ===== 让服务器开始待命 =====
// 云平台会通过环境变量 process.env.PORT 指定端口;本地没有这个变量时用 3000。
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`✅ 服务器已启动,端口 ${PORT}`);
});
