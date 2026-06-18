// ===================================================================
//  数据库模块:负责和 SQLite 数据库文件打交道。
// ===================================================================

const { DatabaseSync } = require("node:sqlite");
const path = require("path");
const crypto = require("crypto");   // Node 自带的加密工具

const db = new DatabaseSync(path.join(__dirname, "mini-bilibili.db"));

// 一个示例视频地址,给种子数据和"没上传文件"时用
const SAMPLE = "https://www.w3schools.com/html/mov_bbb.mp4";

// ===== 建表 =====
db.exec(`
  CREATE TABLE IF NOT EXISTS videos (
    id    INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    up    TEXT NOT NULL,
    views TEXT NOT NULL,
    src   TEXT                                 -- 视频文件地址(新增)
  )
`);

// ===== 数据库升级(迁移):缺哪列就补哪列 =====
// PRAGMA table_info 能查出这张表现在有哪些列。
const cols = db.prepare("PRAGMA table_info(videos)").all();
if (!cols.some(c => c.name === "src")) {
  db.exec("ALTER TABLE videos ADD COLUMN src TEXT");
  console.log("🔧 已为 videos 表补上 src 列");
}
if (!cols.some(c => c.name === "cover")) {
  db.exec("ALTER TABLE videos ADD COLUMN cover TEXT");   // 封面图地址
  console.log("🔧 已为 videos 表补上 cover 列");
}

// ===== 首次运行填种子 =====
const count = db.prepare("SELECT COUNT(*) AS n FROM videos").get().n;
if (count === 0) {
  const seed = [
    { title: "我做的第一个网页,居然有点像B站?", up: "李", views: "1.2万" },
    { title: "三天学会CSS网格布局,从此排版不求人", up: "小明", views: "8765" },
    { title: "高三毕业的暑假,我决定自学全栈开发", up: "阿强", views: "3.4万" },
    { title: "Node.js 入门:写出你的第一个后端服务", up: "后端老王", views: "5.6万" },
    { title: "数据库是什么?用大白话讲明白", up: "数据酱", views: "2.1万" },
    { title: "identity5 高燃集锦", up: "Wolves", views: "487万" },
  ];
  const insert = db.prepare("INSERT INTO videos (title, up, views, src) VALUES (?, ?, ?, ?)");
  for (const v of seed) insert.run(v.title, v.up, v.views, SAMPLE);
  console.log("🌱 数据库为空,已写入 6 条种子数据");
}

// ===== 用户表 =====
// username 唯一(UNIQUE),不能重复注册;只存盐 salt 和哈希 hash,绝不存明文密码。
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    salt     TEXT NOT NULL,
    hash     TEXT NOT NULL,
    is_admin INTEGER DEFAULT 0                       -- 是不是站长(1=是)
  )
`);

// 迁移:老的 users 表可能没有 is_admin 列,补上
const ucols = db.prepare("PRAGMA table_info(users)").all();
if (!ucols.some(c => c.name === "is_admin")) {
  db.exec("ALTER TABLE users ADD COLUMN is_admin INTEGER DEFAULT 0");
  console.log("🔧 已为 users 表补上 is_admin 列");
}

// 把密码 + 盐 用 scrypt 算法打成一串乱码(单向,算不回去)
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function userExists(username) {
  return !!db.prepare("SELECT 1 FROM users WHERE username = ?").get(username);
}

function createUser(username, password) {
  const salt = crypto.randomBytes(16).toString("hex"); // 每个用户一份随机盐
  const hash = hashPassword(password, salt);
  // 规则:第一个注册的人自动成为站长(常见做法:建站的人就是管理员)
  const isFirst = db.prepare("SELECT COUNT(*) AS n FROM users").get().n === 0;
  db.prepare("INSERT INTO users (username, salt, hash, is_admin) VALUES (?, ?, ?, ?)")
    .run(username, salt, hash, isFirst ? 1 : 0);
}

// 验证密码:用存的盐重新算一遍哈希,和存的哈希比对
function verifyUser(username, password) {
  const u = db.prepare("SELECT salt, hash FROM users WHERE username = ?").get(username);
  if (!u) return false;
  return hashPassword(password, u.salt) === u.hash;
}

// 这个用户是不是站长?
function isAdmin(username) {
  const u = db.prepare("SELECT is_admin FROM users WHERE username = ?").get(username);
  return !!(u && u.is_admin);
}

// ===== 评论表 =====
// 每条评论记:属于哪个视频(video,用视频标题区分)、谁发的、内容、时间。
db.exec(`
  CREATE TABLE IF NOT EXISTS comments (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    video    TEXT NOT NULL,                       -- 这条评论属于哪个视频
    username TEXT NOT NULL,                        -- 谁发的
    text     TEXT NOT NULL,                        -- 评论内容
    created  TEXT DEFAULT CURRENT_TIMESTAMP        -- 自动记录发布时间
  )
`);

function getComments(video) {
  return db.prepare("SELECT username, text, created FROM comments WHERE video = ? ORDER BY id DESC").all(video);
}

function addComment(video, username, text) {
  db.prepare("INSERT INTO comments (video, username, text) VALUES (?, ?, ?)").run(video, username, text);
}

// ===== 点赞表 =====
// 每行 = "某人点赞了某视频"。UNIQUE(video, username) 保证同一个人对同一视频只能点一次。
db.exec(`
  CREATE TABLE IF NOT EXISTS likes (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    video    TEXT NOT NULL,
    username TEXT NOT NULL,
    UNIQUE(video, username)
  )
`);

// 查某视频的点赞数,以及"我"点没点过(username 没传则 liked 一律 false)
function getLikeInfo(video, username) {
  const count = db.prepare("SELECT COUNT(*) AS n FROM likes WHERE video = ?").get(video).n;
  let liked = false;
  if (username) {
    liked = !!db.prepare("SELECT 1 FROM likes WHERE video = ? AND username = ?").get(video, username);
  }
  return { count, liked };
}

// 切换点赞:点过就取消,没点过就点上。返回最新的 {count, liked}。
function toggleLike(video, username) {
  const exists = db.prepare("SELECT 1 FROM likes WHERE video = ? AND username = ?").get(video, username);
  if (exists) {
    db.prepare("DELETE FROM likes WHERE video = ? AND username = ?").run(video, username);
  } else {
    db.prepare("INSERT INTO likes (video, username) VALUES (?, ?)").run(video, username);
  }
  return getLikeInfo(video, username);
}

// ===== 对外功能 =====

// 取所有视频;带上 id 和 cover(封面);src 为空的用示例地址兜底
function getVideos() {
  return db.prepare("SELECT id, title, up, views, src, cover FROM videos ORDER BY id DESC")
    .all()
    .map(v => ({ ...v, src: v.src || SAMPLE }));
}

// 加一条新视频(可带封面)
function addVideo(title, up, views, src, cover) {
  db.prepare("INSERT INTO videos (title, up, views, src, cover) VALUES (?, ?, ?, ?, ?)")
    .run(title, up, views, src || SAMPLE, cover || null);
}

// 修改视频的标题和封面。
// 站长(admin=true)能改任何视频;普通用户只能改自己发布的(up = username)。
// 返回被修改的行数:1 = 改成功,0 = 没权限 或 没这条视频。
function updateVideo(id, title, cover, username, admin) {
  let r;
  if (admin) {
    r = db.prepare("UPDATE videos SET title = ?, cover = ? WHERE id = ?")
      .run(title, cover || null, id);
  } else {
    r = db.prepare("UPDATE videos SET title = ?, cover = ? WHERE id = ? AND up = ?")
      .run(title, cover || null, id, username);
  }
  return r.changes;
}

// 删除视频。站长能删任何视频;普通用户只能删自己的。
// 返回 1 = 删成功,0 = 没权限/没这条。
function deleteVideo(id, username, admin) {
  const v = db.prepare("SELECT title, up FROM videos WHERE id = ?").get(id);
  if (!v) return 0;                              // 没这条视频
  if (!admin && v.up !== username) return 0;     // 不是站长、也不是作者 → 没权限
  db.prepare("DELETE FROM videos WHERE id = ?").run(id);
  db.prepare("DELETE FROM comments WHERE video = ?").run(v.title); // 顺手删掉它的评论
  db.prepare("DELETE FROM likes WHERE video = ?").run(v.title);    // 和它的点赞
  return 1;
}

module.exports = {
  getVideos, addVideo, updateVideo, deleteVideo,
  userExists, createUser, verifyUser, isAdmin,
  getComments, addComment,
  getLikeInfo, toggleLike,
};
