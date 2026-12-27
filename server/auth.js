const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('./db');

/** 只允许出现在本地开发 / 测试里的兜底值，生产环境不得回退到它们 */
const DEV_JWT_SECRET = 'dev-secret';
const DEV_ADMIN_PASSWORD = '123456';
const JWT_EXPIRES = process.env.JWT_EXPIRES || '2h';

/**
 * 解析鉴权相关的密钥。
 *
 * 生产环境（NODE_ENV=production）缺环境变量时**直接抛错**，让部署当场失败：
 * 宁可起不来，也不要用 dev-secret / 123456 悄悄跑起来 —— 那种情况没有任何报错，
 * 等发现时往往已经是「线上能拿弱口令登录」。
 *
 * 本地与测试（NODE_ENV !== 'production'）保持原样，零配置就能跑起来。
 */
function resolveSecrets(env = process.env) {
  const isProduction = env.NODE_ENV === 'production';
  const jwtFromEnv = (env.JWT_SECRET || '').trim();
  const adminFromEnv = (env.ADMIN_PASSWORD || '').trim();

  if (isProduction) {
    if (!jwtFromEnv) {
      throw new Error(
        '生产环境必须设置环境变量 JWT_SECRET（拒绝回退到开发默认值 dev-secret）'
      );
    }
    if (!adminFromEnv) {
      throw new Error(
        '生产环境必须设置环境变量 ADMIN_PASSWORD（拒绝回退到默认口令 123456）'
      );
    }
  }

  return {
    isProduction,
    JWT_SECRET: jwtFromEnv || DEV_JWT_SECRET,
    ADMIN_PASSWORD: adminFromEnv || DEV_ADMIN_PASSWORD,
    /** 密码是否来自环境变量（仅影响启动日志怎么写，不改变行为） */
    adminPasswordFromEnv: Boolean(adminFromEnv)
  };
}

const secrets = resolveSecrets();
const JWT_SECRET = secrets.JWT_SECRET;
const ADMIN_PASSWORD = secrets.ADMIN_PASSWORD;

// 初始化管理员账号（只执行一次；已存在则不重置密码）
function seedAdmin() {
  const exists = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get('admin');
  if (exists) return;

  const hash = bcrypt.hashSync(ADMIN_PASSWORD, 10);
  db.prepare(
    'INSERT INTO users (username, password, create_time) VALUES (?, ?, ?)'
  ).run('admin', hash, new Date().toISOString());

  // 日志会被 CI / 托管平台留存和转发，**不打印密码本身**
  console.log('✅ 已创建管理员账号：admin（密码见 ADMIN_PASSWORD 环境变量）');
  if (!secrets.adminPasswordFromEnv) {
    console.log(
      '   未设置 ADMIN_PASSWORD，本地使用默认口令 123456（NODE_ENV=production 时会直接拒绝启动）'
    );
  }
}

// 登录：校验账号密码，签发 token
function login(username, password) {
  const user = db
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(username);
  if (!user) return null;

  const match = bcrypt.compareSync(password, user.password);
  if (!match) return null;

  const token = jwt.sign(
    { uid: user.id, username: user.username },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES }
  );
  return { token, username: user.username };
}

// 鉴权中间件：校验 Authorization: Bearer <token>
function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';

  if (!token) {
    return res.status(401).json({ code: 401, msg: '未登录或缺少 token', data: null });
  }

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ code: 401, msg: 'token 无效或已过期', data: null });
  }
}

module.exports = {
  seedAdmin,
  login,
  authRequired,
  resolveSecrets,
  DEV_JWT_SECRET,
  DEV_ADMIN_PASSWORD
};
