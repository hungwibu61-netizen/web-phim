// Mật khẩu: scrypt + salt. Token đăng nhập: JSON ký HMAC-SHA256 (giống JWT, không cần thư viện ngoài).
import crypto from 'node:crypto';

const sign = (body) => crypto.createHmac('sha256', process.env.JWT_SECRET || 'dev-secret-hay-doi-khi-trien-khai').update(body).digest('base64url');

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
export function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  const expect = Buffer.from(hash, 'hex');
  return test.length === expect.length && crypto.timingSafeEqual(test, expect);
}
export function signToken(payload, days = 7) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + days * 864e5 })).toString('base64url');
  return `${body}.${sign(body)}`;
}
export function verifyToken(token) {
  try {
    const [body, sig] = token.split('.');
    const ok = sign(body);
    if (sig.length !== ok.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(ok))) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}
