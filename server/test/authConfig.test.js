/**
 * 鉴权密钥解析测试（resolveSecrets）
 *
 * 盯的是一件很具体的事：生产环境（NODE_ENV=production）**不允许**回退到
 * `dev-secret` / `123456` 这类开发默认值 —— 环境变量被删了、或新建服务忘配，
 * 必须在启动阶段就抛错，而不是悄悄跑起来。
 *
 * 运行：npm --workspace server run test
 */
const path = require('node:path');
const os = require('node:os');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

// require('../auth') 会连带 require('./db')，先把 DB_FILE 指到临时文件，避免碰 server/data.db
process.env.NODE_ENV = 'test';
process.env.DB_FILE = path.join(os.tmpdir(), `smart-city-authcfg-${process.pid}.db`);

const { resolveSecrets, DEV_JWT_SECRET, DEV_ADMIN_PASSWORD } = require('../auth');

describe('resolveSecrets', () => {
  it('生产环境缺 JWT_SECRET → 抛错，不允许回退 dev-secret', () => {
    assert.throws(
      () => resolveSecrets({ NODE_ENV: 'production', ADMIN_PASSWORD: 's3cret-pass' }),
      /JWT_SECRET/
    );
  });

  it('生产环境缺 ADMIN_PASSWORD → 抛错，不允许回退 123456', () => {
    assert.throws(
      () => resolveSecrets({ NODE_ENV: 'production', JWT_SECRET: 'real-jwt-secret' }),
      /ADMIN_PASSWORD/
    );
  });

  it('生产环境填空格也算没配（trim 之后再判断）', () => {
    assert.throws(
      () => resolveSecrets({ NODE_ENV: 'production', JWT_SECRET: '   ', ADMIN_PASSWORD: 'p' }),
      /JWT_SECRET/
    );
  });

  it('生产环境两个都配了 → 用环境变量的值，不用默认值', () => {
    const s = resolveSecrets({
      NODE_ENV: 'production',
      JWT_SECRET: 'real-jwt-secret',
      ADMIN_PASSWORD: 'real-pass'
    });
    assert.equal(s.JWT_SECRET, 'real-jwt-secret');
    assert.equal(s.ADMIN_PASSWORD, 'real-pass');
    assert.equal(s.adminPasswordFromEnv, true);
    assert.equal(s.isProduction, true);
  });

  it('非生产环境（本地 / 测试）缺变量时回退默认值，零配置能跑', () => {
    const s = resolveSecrets({ NODE_ENV: 'development' });
    assert.equal(s.JWT_SECRET, DEV_JWT_SECRET);
    assert.equal(s.ADMIN_PASSWORD, DEV_ADMIN_PASSWORD);
    assert.equal(s.adminPasswordFromEnv, false);
    assert.equal(s.isProduction, false);
  });

  it('没写 NODE_ENV 时按非生产处理（本地默认行为不变）', () => {
    const s = resolveSecrets({ JWT_SECRET: 'x' });
    assert.equal(s.isProduction, false);
    assert.equal(s.JWT_SECRET, 'x');
    assert.equal(s.ADMIN_PASSWORD, DEV_ADMIN_PASSWORD);
  });
});
