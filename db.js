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

// ===== 数据库升级(迁移):老库可能还没有 src 列,缺了就补上 =====
// PRAGMA table_info 能查出这张表现在有哪些列。
const cols = db.prepare("PRAGMA table_info(videos)").all();
if (!cols.some(c => c.name === "src")) {
  db.exec("ALTER TABLE videos ADD COLUMN src TEXT");
  console.log("🔧 已为 videos 表补上 src 列");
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
    hash     TEXT NOT NULL
  )
`);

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
  db.prepare("INSERT INTO users (username, salt, hash) VALUES (?, ?, ?)").run(username, salt, hash);
}

// 验证密码:用存的盐重新算一遍哈希,和存的哈希比对
function verifyUser(username, password) {
  const u = db.prepare("SELECT salt, hash FROM users WHERE username = ?").get(username);
  if (!u) return false;
  return hashPassword(password, u.salt) === u.hash;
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

// ===== 对外功能 =====

// 取所有视频;src 为空的(老数据)用示例地址兜底
function getVideos() {
  return db.prepare("SELECT title, up, views, src FROM videos ORDER BY id DESC")
    .all()
    .map(v => ({ ...v, src: v.src || SAMPLE }));
}

// 加一条新视频
function addVideo(title, up, views, src) {
  db.prepare("INSERT INTO videos (title, up, views, src) VALUES (?, ?, ?, ?)")
    .run(title, up, views, src || SAMPLE);
}

module.exports = {
  getVideos, addVideo,
  userExists, createUser, verifyUser,
  getComments, addComment,
};
