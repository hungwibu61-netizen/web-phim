import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';
import { hashPassword, checkPassword, signToken, verifyToken } from './auth.js';

// Ưu tiên kết nối IPv4 để tránh treo timeout khi gọi API ngoài trên Windows
dns.setDefaultResultOrder('ipv4first');

// Nạp biến môi trường từ .env và bổ sung từ .env.example nếu thiếu key
const envPath = fileURLToPath(new URL('./.env', import.meta.url));
const envExamplePath = fileURLToPath(new URL('./.env.example', import.meta.url));
let loadedEnvFrom = '';

if (fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
  loadedEnvFrom = '.env';
}
if ((!process.env.GEMINI_API_KEY || !process.env.TMDB_API_KEY) && fs.existsSync(envExamplePath)) {
  process.loadEnvFile(envExamplePath);
  loadedEnvFrom = loadedEnvFrom ? `${loadedEnvFrom} + .env.example` : '.env.example';
}

console.log(
  'Trạng thái GEMINI_API_KEY:',
  process.env.GEMINI_API_KEY
    ? `Đã nạp từ ${loadedEnvFrom} (${process.env.GEMINI_API_KEY.slice(0, 8)}...)`
    : 'CHƯA NẠP ĐƯỢC KEY'
);
console.log(
  'Trạng thái TMDB_API_KEY:',
  process.env.TMDB_API_KEY
    ? `Đã nạp (${process.env.TMDB_API_KEY.slice(0, 6)}...)`
    : 'CHƯA CẤU HÌNH (Cần thêm vào .env hoặc .env.example)'
);

const app = express();
app.use(cors());
app.use(express.json());

// Tự động bổ sung các cột mới mà không làm mất dữ liệu phim cũ
async function ensureMoviesCreditsColumns() {
  try {
    const [dirCols] = await pool.query("SHOW COLUMNS FROM movies LIKE 'director'");
    if (!dirCols.length) {
      await pool.query('ALTER TABLE movies ADD COLUMN director TEXT');
      console.log('Đã tự động thêm cột director vào bảng movies');
    }
    const [actCols] = await pool.query("SHOW COLUMNS FROM movies LIKE 'actors'");
    if (!actCols.length) {
      await pool.query('ALTER TABLE movies ADD COLUMN actors TEXT');
      console.log('Đã tự động thêm cột actors vào bảng movies');
    }
  } catch (err) {
    console.error('Lỗi kiểm tra cột director/actors:', err.message);
  }
}

pool.query('ALTER TABLE history ADD COLUMN episode_id INT DEFAULT 0').catch(() => {});
ensureMoviesCreditsColumns();

// Thư mục lưu ảnh poster hoặc video tải lên từ máy
const uploadDir = path.resolve('uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
app.use('/uploads', express.static(uploadDir));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`),
});
const uploadPoster = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } }); // Ảnh tối đa 5MB
const uploadVideo = multer({ storage, limits: { fileSize: 500 * 1024 * 1024 } }); // Video tối đa 500MB

// Middleware xác thực người dùng & quyền Admin
async function authMiddleware(req, _res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const payload = token && verifyToken(token);
    if (payload?.id) {
      const [rows] = await pool.query('SELECT id, name, email, role FROM users WHERE id = ?', [payload.id]);
      req.user = rows[0] || null;
    } else {
      req.user = null;
    }
  } catch {
    req.user = null;
  }
  next();
}
app.use(authMiddleware);

const requireUser = (req, res, next) =>
  req.user ? next() : res.status(401).json({ error: 'Bạn cần đăng nhập để thực hiện thao tác này' });

const requireAdmin = (req, res, next) =>
  req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Chỉ tài khoản Admin mới có quyền quản trị' });

function extractYoutubeId(url) {
  const reg = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
  const match = String(url).match(reg);
  return match ? match[1] : String(url).trim();
}

function formatMovie(row) {
  return {
    ...row,
    year: row.release_year,
    origin: row.country || '',
    director: row.director || '',
    actors: row.actors || '',
    genres: typeof row.genres === 'string' ? row.genres.split(',').map((g) => g.trim()).filter(Boolean) : [],
    keywords: [],
  };
}

// ---------- API TÀI KHOẢN (HỖ TRỢ ĐĂNG NHẬP BẰNG CẢ EMAIL LẪN NAME + QUÊN MẬT KHẨU) ----------
app.post('/api/auth/register', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const pw = String(req.body.password || '');
    if (name.length < 2) return res.status(400).json({ error: 'Tên cần ít nhất 2 ký tự' });
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Email không hợp lệ' });
    if (pw.length < 6) return res.status(400).json({ error: 'Mật khẩu cần ít nhất 6 ký tự' });

    const [exists] = await pool.query(
      'SELECT id, email, name FROM users WHERE LOWER(email) = ? OR LOWER(name) = ?',
      [email, name.toLowerCase()]
    );
    if (exists.length) {
      const isSameEmail = exists.some((u) => u.email.toLowerCase() === email);
      return res.status(409).json({
        error: isSameEmail ? 'Email này đã được đăng ký' : 'Tên đăng nhập (name) này đã có người sử dụng',
      });
    }

    const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM users');
    const role = total === 0 ? 'admin' : 'user';

    const [result] = await pool.query(
      'INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)',
      [name, email, hashPassword(pw), role]
    );
    const id = result.insertId;
    res.json({ token: signToken({ id }), user: { id, name, email, role } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi đăng ký tài khoản' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || req.body.name || '')
      .trim()
      .toLowerCase();
    const pw = String(req.body.password || '');

    if (!identifier || !pw) {
      return res.status(400).json({ error: 'Vui lòng nhập Email hoặc Tên đăng nhập và mật khẩu' });
    }

    const [rows] = await pool.query(
      'SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(name) = ? LIMIT 1',
      [identifier, identifier]
    );
    const user = rows[0];
    if (!user || !checkPassword(pw, user.password)) {
      return res.status(401).json({ error: 'Tài khoản hoặc mật khẩu không đúng' });
    }
    res.json({
      token: signToken({ id: user.id }),
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi đăng nhập' });
  }
});

app.get('/api/auth/me', requireUser, (req, res) => res.json(req.user));

// Lưu tạm mã OTP khôi phục mật khẩu trong bộ nhớ (hiệu lực 5 phút)
const resetOtpStore = new Map();

// 1. Gửi yêu cầu cấp mã OTP khôi phục mật khẩu
app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || '').trim().toLowerCase();
    if (!identifier) {
      return res.status(400).json({ error: 'Vui lòng nhập Email hoặc Tên đăng nhập đã đăng ký' });
    }

    const [rows] = await pool.query(
      'SELECT id, name, email FROM users WHERE LOWER(email) = ? OR LOWER(name) = ? LIMIT 1',
      [identifier, identifier]
    );
    const user = rows[0];
    if (!user) {
      return res.status(404).json({ error: 'Không tìm thấy tài khoản khớp với thông tin này' });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const emailKey = user.email.toLowerCase();
    resetOtpStore.set(emailKey, {
      code,
      expiresAt: Date.now() + 5 * 60 * 1000,
      attempts: 0,
    });

    const [localPart, domain] = user.email.split('@');
    const visiblePrefix = localPart.length <= 2 ? localPart.slice(0, 1) : localPart.slice(0, 2);
    const maskedEmail = `${visiblePrefix}***@${domain}`;

    // Nếu có cấu hình SMTP trong .env và đã cài nodemailer thì gửi email thật
    let mailSent = false;
    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        const nodemailer = await import('nodemailer');
        const transporter = nodemailer.default.createTransport({
          service: 'gmail',
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        });
        await transporter.sendMail({
          from: `"Mê Phim" <${process.env.SMTP_USER}>`,
          to: user.email,
          subject: '[Mê Phim] Mã xác nhận đặt lại mật khẩu',
          text: `Xin chào ${user.name}, mã OTP đặt lại mật khẩu của bạn là: ${code} (có hiệu lực trong 5 phút).`,
        });
        mailSent = true;
      } catch (mailErr) {
        console.warn('Không gửi được email SMTP, chuyển sang log terminal:', mailErr.message);
      }
    }

    console.log(`[OTP KHÔI PHỤC MẬT KHẨU] Tài khoản: ${user.name} (${user.email}) -> Mã OTP: ${code}`);

    return res.json({
      message: `Mã xác nhận OTP gồm 6 chữ số đã được gửi tới ${maskedEmail}`,
      maskedEmail,
      ...(mailSent ? {} : { devOtp: code }),
    });
  } catch (err) {
    console.error('Lỗi forgot-password:', err);
    res.status(500).json({ error: 'Lỗi xử lý yêu cầu quên mật khẩu' });
  }
});

// 2. Xác minh OTP và cập nhật mật khẩu mới vào MySQL
app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || '').trim().toLowerCase();
    const otp = String(req.body.otp || '').trim();
    const newPassword = String(req.body.newPassword || '');

    if (!identifier || !otp) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ thông tin tài khoản và mã OTP' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Mật khẩu mới cần ít nhất 6 ký tự' });
    }

    const [rows] = await pool.query(
      'SELECT id, email FROM users WHERE LOWER(email) = ? OR LOWER(name) = ? LIMIT 1',
      [identifier, identifier]
    );
    const user = rows[0];
    if (!user) {
      return res.status(404).json({ error: 'Tài khoản không tồn tại' });
    }

    const emailKey = user.email.toLowerCase();
    const record = resetOtpStore.get(emailKey);
    if (!record) {
      return res.status(400).json({ error: 'Bạn chưa yêu cầu mã OTP hoặc mã đã được sử dụng' });
    }
    if (Date.now() > record.expiresAt) {
      resetOtpStore.delete(emailKey);
      return res.status(400).json({ error: 'Mã OTP đã hết hạn (quá 5 phút), vui lòng gửi lại mã mới' });
    }

    record.attempts += 1;
    if (record.attempts > 5) {
      resetOtpStore.delete(emailKey);
      return res.status(429).json({ error: 'Nhập sai OTP quá 5 lần, vui lòng yêu cầu mã mới' });
    }
    if (record.code !== otp) {
      return res.status(400).json({ error: 'Mã OTP không chính xác' });
    }

    await pool.query('UPDATE users SET password = ? WHERE id = ?', [hashPassword(newPassword), user.id]);
    resetOtpStore.delete(emailKey);

    return res.json({ ok: true, message: 'Đặt lại mật khẩu thành công! Hãy đăng nhập bằng mật khẩu mới.' });
  } catch (err) {
    console.error('Lỗi reset-password:', err);
    res.status(500).json({ error: 'Lỗi cập nhật mật khẩu mới' });
  }
});

// ---------- API DANH SÁCH & XEM PHIM ----------
app.get('/api/meta', async (_req, res) => {
  const [rows] = await pool.query('SELECT genres FROM movies');
  const set = new Set();
  rows.forEach((r) => (r.genres || '').split(',').forEach((g) => g.trim() && set.add(g.trim())));
  res.json({ genres: [...set], origins: {} });
});

app.get('/api/movies', async (req, res) => {
  try {
    const { q, genre, sort, limit } = req.query;
    let sql = 'SELECT * FROM movies WHERE 1=1';
    const params = [];

    if (q) {
      sql += ' AND (title LIKE ? OR genres LIKE ? OR overview LIKE ? OR director LIKE ? OR actors LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (genre) {
      sql += ' AND genres LIKE ?';
      params.push(`%${genre}%`);
    }

    if (sort === 'year') sql += ' ORDER BY release_year DESC, id DESC';
    else if (sort === 'title') sql += ' ORDER BY title ASC';
    else if (sort === 'rating') sql += ' ORDER BY rating DESC, id DESC';
    else sql += ' ORDER BY id DESC';

    const maxRows = Math.floor(Number(limit));
    if (maxRows > 0) {
      sql += ` LIMIT ${Math.min(maxRows, 200)}`;
    }

    const [rows] = await pool.query(sql, params);
    const items = rows.map(formatMovie);
    res.json({ total: items.length, page: 1, pages: 1, items });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Không thể tải danh sách phim' });
  }
});

app.get('/api/movies/:id', async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM movies WHERE id = ?', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Phim không tồn tại' });
  const movie = formatMovie(rows[0]);

  const [epRows] = await pool.query(
    'SELECT id, episode_number, title, video_type, video_url FROM episodes WHERE movie_id = ? ORDER BY episode_number ASC',
    [movie.id]
  );
  movie.episodes = epRows;

  if (req.user) {
    const [fav] = await pool.query('SELECT 1 FROM favorites WHERE user_id = ? AND movie_id = ?', [req.user.id, movie.id]);
    const [rat] = await pool.query('SELECT stars FROM ratings WHERE user_id = ? AND movie_id = ?', [req.user.id, movie.id]);
    movie.isFavorite = fav.length > 0;
    movie.myRating = rat[0]?.stars || 0;
  }
  res.json(movie);
});

app.get('/api/movies/:id/similar', async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM movies WHERE id != ? ORDER BY id DESC LIMIT 6', [req.params.id]);
  res.json(rows.map(formatMovie));
});

app.get('/api/movies/:id/watch', async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM movies WHERE id = ?', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Phim không tồn tại' });
  const m = rows[0];

  await pool.query('UPDATE movies SET views = views + 1 WHERE id = ?', [m.id]);

  let videoType = m.video_type;
  let videoUrl = m.video_url;
  const epId = req.query.ep ? Number(req.query.ep) : 0;

  if (epId) {
    const [epRows] = await pool.query('SELECT video_type, video_url FROM episodes WHERE id = ? AND movie_id = ?', [
      epId,
      m.id,
    ]);
    if (epRows.length) {
      videoType = epRows[0].video_type;
      videoUrl = epRows[0].video_url;
    }
  }

  let resume = 0;
  let duration = 0;
  if (req.user) {
    const [hist] = await pool.query(
      'SELECT progress, duration, episode_id FROM history WHERE user_id = ? AND movie_id = ?',
      [req.user.id, m.id]
    );
    if (hist.length && Number(hist[0].episode_id || 0) === epId) {
      resume = Number(hist[0].progress) || 0;
      duration = Number(hist[0].duration) || 0;
    }
  }

  if (videoType === 'redirect') {
    return res.json({ type: 'redirect', src: videoUrl, isDemo: false, resume: 0, duration: 0 });
  }
  if (videoType === 'youtube') {
    const ytId = extractYoutubeId(videoUrl);
    return res.json({ type: 'youtube', src: `https://www.youtube.com/embed/${ytId}?autoplay=1`, isDemo: false, resume: 0, duration: 0 });
  }
  if (videoType === 'embed') {
    return res.json({ type: 'embed', src: videoUrl, isDemo: false, resume, duration });
  }
  res.json({ type: 'video', src: videoUrl, isDemo: false, resume, duration });
});

// ---------- API QUẢN TRỊ ADMIN ----------
const COUNTRY_MAP = {
  US: 'Mỹ',
  JP: 'Nhật Bản',
  KR: 'Hàn Quốc',
  CN: 'Trung Quốc',
  TW: 'Đài Loan',
  HK: 'Hồng Kông',
  VN: 'Việt Nam',
  GB: 'Anh',
  FR: 'Pháp',
  DE: 'Đức',
  TH: 'Thái Lan',
  NL: 'Hà Lan',
  CA: 'Canada',
  AU: 'Úc',
  IN: 'Ấn Độ',
};

async function fetchJsonWithRetry(url, retries = 2) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MePhimApp/1.0',
          Accept: 'application/json',
          Connection: 'close',
        },
        signal: AbortSignal.timeout(12000),
      });
      const text = await res.text();
      let data = {};
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('Phản hồi không phải JSON hợp lệ (có thể bị nhà mạng chặn tên miền TMDB)');
      }
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw lastErr;
}

// Bóc tách Đạo diễn / Tác giả và Diễn viên chính từ dữ liệu credits của TMDB
function extractCreditsFromTmdb(detail) {
  const crew = Array.isArray(detail?.credits?.crew) ? detail.credits.crew : [];
  const cast = Array.isArray(detail?.credits?.cast) ? detail.credits.cast : [];
  const creators = Array.isArray(detail?.created_by) ? detail.created_by : [];

  const directorNames = [];
  for (const person of crew) {
    if (person?.job === 'Director' && person?.name && !directorNames.includes(person.name)) {
      directorNames.push(person.name);
    }
  }
  if (!directorNames.length) {
    for (const person of creators) {
      if (person?.name && !directorNames.includes(person.name)) {
        directorNames.push(person.name);
      }
    }
  }
  if (!directorNames.length) {
    for (const person of crew) {
      if (
        ['Series Director', 'Writer', 'Screenplay', 'Original Story'].includes(person?.job) &&
        person?.name &&
        !directorNames.includes(person.name)
      ) {
        directorNames.push(person.name);
        if (directorNames.length >= 2) break;
      }
    }
  }

  const actorNames = cast
    .slice(0, 6)
    .map((p) => p?.name)
    .filter(Boolean);

  return {
    director: directorNames.slice(0, 3).join(', '),
    actors: actorNames.join(', '),
  };
}

// Tự động tìm poster, thông tin chi tiết, đạo diễn, diễn viên và trailer từ tên phim qua TMDB
app.get('/api/admin/tmdb-autofill', requireUser, requireAdmin, async (req, res) => {
  const query = String(req.query.title || '').trim();
  const forcedId = Number(req.query.tmdbId) || 0;
  const forcedType = req.query.mediaType === 'tv' ? 'tv' : req.query.mediaType === 'movie' ? 'movie' : '';

  if (!query && !forcedId) {
    return res.status(400).json({ error: 'Vui lòng nhập tên phim trước khi tự động điền' });
  }

  const tmdbKey = (process.env.TMDB_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();

  try {
    if (!tmdbKey) {
      throw new Error('Chưa cấu hình TMDB_API_KEY trong file .env hoặc .env.example');
    }

    let mediaType = forcedType;
    let targetId = forcedId;
    let candidates = [];

    if (query) {
      const searchUrl = `https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(tmdbKey)}&language=vi-VN&query=${encodeURIComponent(query)}`;
      const { ok, status, data: searchData } = await fetchJsonWithRetry(searchUrl);

      if (!ok) {
        return res.status(status).json({ error: searchData.status_message || 'TMDB từ chối yêu cầu (kiểm tra lại TMDB_API_KEY)' });
      }

      let validHits = (searchData.results || []).filter(
        (item) => item.media_type === 'movie' || item.media_type === 'tv'
      );

      // Nếu gõ sai chính tả khiến TMDB trả về rỗng, nhờ Gemini sửa lại tên chuẩn rồi tìm lại
      if (!validHits.length && geminiKey) {
        const corrected = await askGeminiWithKey(
          geminiKey,
          'Bạn là công cụ sửa chính tả tên phim. Chỉ trả về duy nhất 1 tên phim hoặc anime chuẩn phổ biến nhất trên TMDB, không giải thích thêm.',
          [{ role: 'user', parts: [{ text: query }] }]
        );
        const fixedTitle = String(corrected || '').replace(/["'\n\r]/g, '').trim();
        if (fixedTitle && fixedTitle.toLowerCase() !== query.toLowerCase()) {
          console.log(`Tự động sửa tên tìm kiếm: "${query}" -> "${fixedTitle}"`);
          const retryUrl = `https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(tmdbKey)}&language=vi-VN&query=${encodeURIComponent(fixedTitle)}`;
          const retryRes = await fetchJsonWithRetry(retryUrl, 1);
          validHits = (retryRes.data?.results || []).filter(
            (item) => item.media_type === 'movie' || item.media_type === 'tv'
          );
        }
      }

      if (!validHits.length) {
        return res.status(404).json({ error: `Không tìm thấy thông tin cho phim "${query}" trên TMDB` });
      }

      candidates = validHits.slice(0, 5).map((item) => {
        const d = item.release_date || item.first_air_date || '';
        return {
          id: item.id,
          mediaType: item.media_type,
          title: item.title || item.name || '',
          year: d ? d.slice(0, 4) : '',
          poster: item.poster_path ? `https://image.tmdb.org/t/p/w200${item.poster_path}` : '',
        };
      });

      if (!targetId) {
        targetId = validHits[0].id;
        mediaType = validHits[0].media_type;
      }
    }

    const detailUrl = `https://api.themoviedb.org/3/${mediaType}/${targetId}?api_key=${encodeURIComponent(tmdbKey)}&language=vi-VN&append_to_response=videos,credits`;
    const { data: detail } = await fetchJsonWithRetry(detailUrl);

    let overview = detail.overview || '';
    let videos = detail.videos?.results || [];
    let ytTrailer =
      videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer') ||
      videos.find((v) => v.site === 'YouTube');
    let { director, actors } = extractCreditsFromTmdb(detail);

    // Dự phòng lấy mô tả, credits và trailer bản tiếng Anh nếu bản tiếng Việt còn trống
    if (!overview || !ytTrailer || (!director && !actors)) {
      try {
        const enUrl = `https://api.themoviedb.org/3/${mediaType}/${targetId}?api_key=${encodeURIComponent(tmdbKey)}&language=en-US&append_to_response=videos,credits`;
        const { ok: enOk, data: enDetail } = await fetchJsonWithRetry(enUrl, 1);
        if (enOk) {
          if (!overview && enDetail.overview) overview = enDetail.overview;
          if (!ytTrailer) {
            const enVideos = enDetail.videos?.results || [];
            ytTrailer =
              enVideos.find((v) => v.site === 'YouTube' && v.type === 'Trailer') ||
              enVideos.find((v) => v.site === 'YouTube');
          }
          if (!director || !actors) {
            const enCredits = extractCreditsFromTmdb(enDetail);
            if (!director) director = enCredits.director;
            if (!actors) actors = enCredits.actors;
          }
        }
      } catch {
        // Bỏ qua nếu bản tiếng Anh lỗi mạng
      }
    }

    const rawDate = detail.release_date || detail.first_air_date || '';
    const year = rawDate ? Number(rawDate.slice(0, 4)) : 2026;
    const countryCode = (detail.origin_country?.[0] || detail.production_countries?.[0]?.iso_3166_1 || '').toUpperCase();
    const country = COUNTRY_MAP[countryCode] || countryCode || 'Quốc tế';
    const genres = (detail.genres || []).map((g) => g.name).join(', ') || 'Phim lẻ';
    const rating = detail.vote_average ? Number(detail.vote_average.toFixed(1)) : 8.0;
    const poster = detail.poster_path ? `https://image.tmdb.org/t/p/w500${detail.poster_path}` : '';

    return res.json({
      movie: {
        title: detail.title || detail.name || query,
        year,
        country,
        genres,
        director,
        actors,
        rating,
        poster,
        video_type: ytTrailer ? 'youtube' : 'mp4',
        video_url: ytTrailer ? `https://www.youtube.com/watch?v=${ytTrailer.key}` : '',
        overview,
      },
      candidates,
    });
  } catch (err) {
    console.warn('TMDB lỗi kết nối, chuyển sang dự phòng Gemini AI:', err.message);

    if (geminiKey && query) {
      try {
        const prompt = `Cung cấp thông tin chính xác bằng tiếng Việt cho bộ phim hoặc anime "${query}". Chỉ trả về duy nhất 1 chuỗi JSON hợp lệ theo mẫu sau (không giải thích thêm):
{"title": "Tên tiếng Việt chuẩn (kèm tên gốc)", "year": 2015, "country": "Nhật Bản", "genres": "Hoạt Hình, Hành Động", "director": "Tên đạo diễn hoặc tác giả", "actors": "Diễn viên 1, Diễn viên 2, Diễn viên 3", "rating": 8.5, "overview": "Tóm tắt nội dung ngắn gọn 2-3 câu bằng tiếng Việt"}`;

        const rawText = await askGeminiWithKey(geminiKey, 'Bạn là cơ sở dữ liệu phim ảnh chính xác.', [
          { role: 'user', parts: [{ text: prompt }] },
        ]);
        if (rawText) {
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          const aiMovie = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
          return res.json({
            movie: {
              title: aiMovie.title || query,
              year: Number(aiMovie.year) || 2026,
              country: aiMovie.country || 'Quốc tế',
              genres: aiMovie.genres || 'Phim lẻ',
              director: aiMovie.director || '',
              actors: aiMovie.actors || '',
              rating: Number(aiMovie.rating) || 8.0,
              poster: '',
              video_type: 'youtube',
              video_url: '',
              overview: aiMovie.overview || '',
            },
            candidates: [],
          });
        }
      } catch (aiErr) {
        console.error('Lỗi dự phòng Gemini:', aiErr.message);
      }
    }

    return res.status(502).json({
      error: 'Không kết nối được tới TMDB (ECONNRESET). Hãy bật Cloudflare WARP (1.1.1.1) hoặc kiểm tra mạng rồi thử lại!',
    });
  }
});

// Cập nhật hàng loạt Đạo diễn & Diễn viên cho toàn bộ kho phim (TMDB + Ép Gemini AI vét sạch phim thiếu)
app.post('/api/admin/movies/enrich-credits', requireUser, requireAdmin, async (_req, res) => {
  const tmdbKey = (process.env.TMDB_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();

  if (!tmdbKey && !geminiKey) {
    return res.status(400).json({ error: 'Chưa cấu hình TMDB_API_KEY hoặc GEMINI_API_KEY trong file .env' });
  }

  const isEmptyCredit = (val) => {
    const s = String(val || '').trim().toLowerCase();
    return !s || s === 'đang cập nhật' || s === 'unknown' || s === 'n/a';
  };

  try {
    await ensureMoviesCreditsColumns();

    const [rows] = await pool.query(
      'SELECT id, title, release_year, country, genres, overview, director, actors FROM movies ORDER BY id ASC'
    );
    const missing = rows.filter((m) => isEmptyCredit(m.director) || isEmptyCredit(m.actors));

    if (!missing.length) {
      return res.json({
        updated: 0,
        totalMissing: 0,
        remainMissing: 0,
        totalMovies: rows.length,
        message: `Tất cả ${rows.length} bộ phim trong kho đều đã có đầy đủ thông tin Đạo diễn và Diễn viên!`,
      });
    }

    const updatedIds = new Set();
    const needAiList = [];
    let tmdbNetworkErrors = 0;

    // Giai đoạn 1: Quét qua TMDB cho phim chưa có trường nào (phim đã có 1 trường đẩy thẳng sang AI bù phần thiếu)
    for (const m of missing) {
      const curDir = isEmptyCredit(m.director) ? '' : String(m.director).trim();
      const curAct = isEmptyCredit(m.actors) ? '' : String(m.actors).trim();

      if (!tmdbKey || tmdbNetworkErrors >= 2 || (curDir || curAct)) {
        needAiList.push({ ...m, director: curDir, actors: curAct });
        continue;
      }

      try {
        const rawTitle = String(m.title || '').trim();
        const parenMatch = rawTitle.match(/\(([^)]+)\)/);
        const beforeParen = rawTitle.replace(/\([^)]*\)/g, '').trim();
        const queries = [...new Set([rawTitle, beforeParen, parenMatch?.[1]?.trim()].filter(Boolean))];

        let validHits = [];
        for (const q of queries) {
          const searchUrl = `https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(tmdbKey)}&language=vi-VN&query=${encodeURIComponent(q)}`;
          const { ok, data } = await fetchJsonWithRetry(searchUrl, 1);
          if (ok) {
            validHits = (data.results || []).filter((item) => item.media_type === 'movie' || item.media_type === 'tv');
            if (validHits.length) break;
          }
        }

        if (!validHits.length) {
          needAiList.push({ ...m, director: curDir, actors: curAct });
          continue;
        }

        const targetYear = Number(m.release_year) || 0;
        const bestHit =
          (targetYear &&
            validHits.find((item) => {
              const d = item.release_date || item.first_air_date || '';
              return d && Math.abs(Number(d.slice(0, 4)) - targetYear) <= 1;
            })) ||
          validHits[0];

        const detailUrl = `https://api.themoviedb.org/3/${bestHit.media_type}/${bestHit.id}?api_key=${encodeURIComponent(tmdbKey)}&language=vi-VN&append_to_response=credits`;
        const { ok: dOk, data: detail } = await fetchJsonWithRetry(detailUrl, 1);
        if (!dOk) {
          needAiList.push({ ...m, director: curDir, actors: curAct });
          continue;
        }

        let { director, actors } = extractCreditsFromTmdb(detail);
        if (!director || !actors) {
          const enUrl = `https://api.themoviedb.org/3/${bestHit.media_type}/${bestHit.id}?api_key=${encodeURIComponent(tmdbKey)}&language=en-US&append_to_response=credits`;
          const { ok: enOk, data: enDetail } = await fetchJsonWithRetry(enUrl, 1);
          if (enOk) {
            const enCredits = extractCreditsFromTmdb(enDetail);
            if (!director) director = enCredits.director;
            if (!actors) actors = enCredits.actors;
          }
        }

        const finalDir = curDir || director;
        const finalAct = curAct || actors;

        if (finalDir !== curDir || finalAct !== curAct) {
          await pool.query('UPDATE movies SET director = ?, actors = ? WHERE id = ?', [finalDir, finalAct, m.id]);
          updatedIds.add(m.id);
        }

        if (!finalDir || !finalAct) {
          needAiList.push({ ...m, director: finalDir, actors: finalAct });
        }

        await new Promise((r) => setTimeout(r, 100));
      } catch (itemErr) {
        tmdbNetworkErrors++;
        needAiList.push({ ...m, director: curDir, actors: curAct });
        console.warn(`TMDB bỏ qua phim #${m.id} (${m.title}):`, itemErr.message);
      }
    }

    // Giai đoạn 2: Ép Gemini AI phân tích tiêu đề + mô tả nội dung để vét sạch các phim còn thiếu
    if (geminiKey && needAiList.length > 0) {
      const batchSize = 8;
      for (let i = 0; i < needAiList.length; i += batchSize) {
        const chunk = needAiList.slice(i, i + batchSize);
        const inputList = chunk.map((m) => ({
          id: m.id,
          title: m.title,
          year: m.release_year,
          country: m.country,
          genres: m.genres,
          overview: String(m.overview || '').slice(0, 220),
          existingDirector: m.director || '',
          existingActors: m.actors || '',
        }));

        const prompt = `Bạn là chuyên gia dữ liệu điện ảnh và anime. Hãy điền ĐẦY ĐỦ cả "director" và "actors" cho TẤT CẢ ${chunk.length} bộ phim dưới đây (dựa vào tên phim, năm, quốc gia và phần tóm tắt overview).
Quy tắc bắt buộc:
1. Không được để trống hoặc ghi "Đang cập nhật". Nếu là phim bộ anime/hoạt hình không có 1 đạo diễn duy nhất, hãy ghi Tên Đạo diễn chính hoặc Tác giả nguyên tác / Hãng sản xuất (VD: "Fuse, Yasuhito Kikuchi").
2. Với "actors", liệt kê 3–5 diễn viên chính hoặc diễn viên lồng tiếng chính (seiyuu) bằng chữ Latinh/Romaji chuẩn (không dùng chữ Kanji/Hán tự/Hangul).
3. Nếu existingDirector hoặc existingActors đã có sẵn tên chuẩn, hãy giữ nguyên và chỉ bổ sung phần còn thiếu.
4. Chỉ trả về duy nhất 1 mảng JSON hợp lệ gồm đủ ${chunk.length} phần tử theo mẫu:
[{"id": 1, "director": "Tên đạo diễn / tác giả", "actors": "Diễn viên 1, Diễn viên 2, Diễn viên 3"}]

Danh sách phim cần bổ sung:
${JSON.stringify(inputList)}`;

        try {
          const rawText = await askGeminiWithKey(geminiKey, 'Chỉ trả về JSON thuần túy, không markdown, không giải thích.', [
            { role: 'user', parts: [{ text: prompt }] },
          ]);

          if (rawText) {
            const arrMatch = rawText.match(/\[[\s\S]*\]/);
            const aiList = JSON.parse(arrMatch ? arrMatch[0] : rawText);
            if (Array.isArray(aiList)) {
              for (const item of aiList) {
                const target = chunk.find((c) => Number(c.id) === Number(item.id));
                if (!target) continue;

                const aiDir = isEmptyCredit(item.director) ? '' : String(item.director).trim();
                const aiAct = isEmptyCredit(item.actors) ? '' : String(item.actors).trim();

                const finalDir = target.director || aiDir;
                const finalAct = target.actors || aiAct;

                if (finalDir !== target.director || finalAct !== target.actors) {
                  await pool.query('UPDATE movies SET director = ?, actors = ? WHERE id = ?', [
                    finalDir,
                    finalAct,
                    target.id,
                  ]);
                  updatedIds.add(target.id);
                }
              }
            }
          }
        } catch (aiBatchErr) {
          console.error('Lỗi lô Gemini AI credits:', aiBatchErr.message);
        }
      }
    }

    const [[{ remain }]] = await pool.query(
      "SELECT COUNT(*) AS remain FROM movies WHERE TRIM(COALESCE(director, '')) = '' OR TRIM(COALESCE(actors, '')) = ''"
    );

    return res.json({
      updated: updatedIds.size,
      totalMissing: missing.length,
      remainMissing: Number(remain) || 0,
      totalMovies: rows.length,
      message: `Đã tự động cập nhật xong ${updatedIds.size}/${missing.length} phim thiếu! Hiện kho đạt ${rows.length - (Number(remain) || 0)}/${rows.length} phim đầy đủ thông tin.`,
    });
  } catch (err) {
    console.error('Lỗi cập nhật hàng loạt credits:', err);
    return res.status(500).json({ error: 'Lỗi khi tự động cập nhật đạo diễn và diễn viên' });
  }
});

app.post('/api/admin/upload-poster', requireUser, requireAdmin, uploadPoster.single('posterFile'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Chưa chọn file ảnh' });
  res.json({ url: `http://localhost:5000/uploads/${req.file.filename}` });
});

app.post('/api/admin/upload-video', requireUser, requireAdmin, uploadVideo.single('videoFile'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Chưa chọn file video .mp4' });
  res.json({ url: `http://localhost:5000/uploads/${req.file.filename}` });
});

app.post('/api/admin/movies', requireUser, requireAdmin, async (req, res) => {
  try {
    const { title, year, country, genres, director, actors, rating, poster, video_type, video_url, overview } = req.body;
    if (!title || !poster || !video_url) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ Tên phim, Ảnh poster và Link phim' });
    }
    const [result] = await pool.query(
      `INSERT INTO movies (title, release_year, country, genres, director, actors, rating, poster, video_type, video_url, overview)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title.trim(),
        Number(year) || 2026,
        country || 'Nhật Bản',
        genres || 'Phim lẻ',
        String(director || '').trim(),
        String(actors || '').trim(),
        Number(rating) || 8.0,
        poster.trim(),
        video_type || 'mp4',
        video_url.trim(),
        overview || '',
      ]
    );
    res.json({ id: result.insertId, message: 'Thêm phim thành công' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi khi lưu phim vào MySQL' });
  }
});

app.post('/api/admin/movies/:id/episodes/bulk', requireUser, requireAdmin, async (req, res) => {
  try {
    const movieId = Number(req.params.id);
    const { video_type = 'mp4', linksText = '', startEpisode = 1 } = req.body;
    const lines = String(linksText)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (!lines.length) {
      return res.status(400).json({ error: 'Vui lòng dán ít nhất 1 đường link tập phim' });
    }

    let epNum = Number(startEpisode) || 1;
    for (const url of lines) {
      await pool.query(
        `INSERT INTO episodes (movie_id, episode_number, title, video_type, video_url)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE video_type = VALUES(video_type), video_url = VALUES(video_url)`,
        [movieId, epNum, `Tập ${String(epNum).padStart(2, '0')}`, video_type, url]
      );
      epNum++;
    }

    res.json({ added: lines.length, message: `Đã lưu thành công ${lines.length} tập phim vào MySQL!` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi khi thêm danh sách tập phim' });
  }
});

app.delete('/api/admin/movies/:id', requireUser, requireAdmin, async (req, res) => {
  await pool.query('DELETE FROM movies WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
});

// ---------- API CÁ NHÂN ----------
app.get('/api/me/favorites', requireUser, async (req, res) => {
  const [rows] = await pool.query(
    'SELECT m.* FROM movies m JOIN favorites f ON m.id = f.movie_id WHERE f.user_id = ? ORDER BY f.created_at DESC',
    [req.user.id]
  );
  res.json(rows.map(formatMovie));
});

app.put('/api/me/favorites/:id', requireUser, async (req, res) => {
  await pool.query('INSERT IGNORE INTO favorites (user_id, movie_id) VALUES (?, ?)', [req.user.id, req.params.id]);
  res.json({ isFavorite: true });
});

app.put('/api/admin/movies/:id', requireUser, requireAdmin, async (req, res) => {
  try {
    const { title, year, country, genres, director, actors, rating, poster, video_type, video_url, overview } = req.body;
    if (!title || !poster || !video_url) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ Tên phim, Ảnh poster và Link phim' });
    }
    await pool.query(
      `UPDATE movies
       SET title = ?, release_year = ?, country = ?, genres = ?, director = ?, actors = ?, rating = ?, poster = ?, video_type = ?, video_url = ?, overview = ?
       WHERE id = ?`,
      [
        title.trim(),
        Number(year) || 2026,
        country || 'Nhật Bản',
        genres || 'Phim lẻ',
        String(director || '').trim(),
        String(actors || '').trim(),
        Number(rating) || 8.0,
        poster.trim(),
        video_type || 'mp4',
        video_url.trim(),
        overview || '',
        req.params.id,
      ]
    );
    res.json({ ok: true, message: 'Cập nhật phim thành công' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi khi cập nhật phim trong MySQL' });
  }
});

app.delete('/api/me/favorites/:id', requireUser, async (req, res) => {
  await pool.query('DELETE FROM favorites WHERE user_id = ? AND movie_id = ?', [req.user.id, req.params.id]);
  res.json({ isFavorite: false });
});

app.get('/api/me/history', requireUser, async (req, res) => {
  const [rows] = await pool.query(
    'SELECT m.*, h.progress, h.duration, h.episode_id, h.updated_at AS updatedAt FROM movies m JOIN history h ON m.id = h.movie_id WHERE h.user_id = ? ORDER BY h.updated_at DESC',
    [req.user.id]
  );
  res.json(rows.map(formatMovie));
});

app.put('/api/me/history/:id', requireUser, async (req, res) => {
  const progress = Number(req.body.progress) || 0;
  const duration = Number(req.body.duration) || 0;
  const episodeId = Number(req.body.episode_id) || 0;

  await pool.query(
    `INSERT INTO history (user_id, movie_id, episode_id, progress, duration) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE episode_id = VALUES(episode_id), progress = VALUES(progress), duration = VALUES(duration)`,
    [req.user.id, req.params.id, episodeId, progress, duration]
  );
  res.json({ ok: true });
});

app.put('/api/me/ratings/:id', requireUser, async (req, res) => {
  const stars = Math.round(Number(req.body.stars));
  if (stars < 1 || stars > 5) return res.status(400).json({ error: 'Số sao từ 1 đến 5' });
  await pool.query(
    `INSERT INTO ratings (user_id, movie_id, stars) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE stars = VALUES(stars)`,
    [req.user.id, req.params.id, stars]
  );
  res.json({ stars });
});

app.get('/api/me/recommendations', requireUser, async (_req, res) => {
  const [rows] = await pool.query('SELECT * FROM movies ORDER BY rating DESC, id DESC LIMIT 12');
  res.json({ personalized: false, items: rows.map(formatMovie) });
});

// ---------- API TRỢ LÝ AI GIAO TIẾP TRỰC TIẾP ----------
function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function expandBilingualAliases(text) {
  let s = ` ${stripAccents(text)} `;
  const pairs = [
    ['super dragon ball heroes', 'sieu dragon ball heroes bay vien ngoc rong sieu anh hung'],
    ['dragon ball super', 'bay vien ngoc rong sieu cap'],
    ['dragon ball z', 'bay vien ngoc rong z'],
    ['dragon ball gt', 'bay vien ngoc rong gt'],
    ['dragon ball daima', 'bay vien ngoc rong daima'],
    ['dragon ball', 'bay vien ngoc rong'],
    ['anime', 'hoat hinh'],
  ];
  for (const [en, vi] of pairs) {
    if (s.includes(` ${en} `) || s.includes(` ${vi} `)) {
      s += `${en} ${vi} `;
    }
  }
  return s.trim();
}

function findBestMatchingMovie(userMessage, allMovies) {
  const cleanQ = stripAccents(userMessage);
  const expandedQ = expandBilingualAliases(cleanQ);
  const qTokens = new Set(expandedQ.split(' ').filter((w) => w.length >= 2));

  let bestMovie = null;
  let bestScore = 0;

  for (const m of allMovies) {
    const cleanTitle = stripAccents(m.title);
    const expandedTitle = expandBilingualAliases(cleanTitle);
    const titleTokens = cleanTitle.split(' ').filter((w) => w.length >= 2);
    if (!titleTokens.length) continue;

    let score = 0;
    if (expandedQ.includes(cleanTitle) || cleanQ.includes(cleanTitle)) {
      score += 25;
    }

    let matchedCount = 0;
    for (const tk of titleTokens) {
      if (qTokens.has(tk)) {
        matchedCount++;
        score += 3;
      } else {
        score -= 2;
      }
    }

    const coverage = matchedCount / titleTokens.length;
    if (coverage === 1) score += 12;
    else if (coverage >= 0.75) score += 5;

    if (expandedTitle.includes('sieu cap') && expandedQ.includes('sieu cap')) {
      score += 10;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMovie = m;
    }
  }

  return bestScore >= 6 ? bestMovie : null;
}

function smartConversationalFallback(userMessage, allMovies) {
  const cleanQ = stripAccents(userMessage);

  if (/^(xin chao|chao|hello|hi|alo|ban la ai|giup gi|lam duoc gi)/.test(cleanQ)) {
    return {
      reply: `Chào bạn! Mình là trợ lý AI của Mê Phim. Hiện kho đang có ${allMovies.length} bộ phim. Bạn có thể nhờ mình tìm phim theo sở thích, diễn viên, đạo diễn, tóm tắt nội dung hoặc so sánh điểm đánh giá nhé!`,
      movies: [],
    };
  }

  if (/(tom tat|noi dung|ke ve|phim nay noi ve)/.test(cleanQ)) {
    const found = findBestMatchingMovie(userMessage, allMovies);
    if (found) {
      return {
        reply: found.overview
          ? `Nội dung chính của "${found.title}" (${found.year}): ${found.overview}`
          : `Bộ phim "${found.title}" (${found.year}) thuộc thể loại ${found.genres.join(', ')}, hiện đạt ${found.rating} điểm nhưng chưa có phần mô tả chi tiết trong kho.`,
        movies: [found],
      };
    }
  }

  if (/(diem cao nhat|hay nhat|xuat sac nhat|top 1)/.test(cleanQ)) {
    const best = [...allMovies].sort((a, b) => Number(b.rating) - Number(a.rating))[0];
    return {
      reply: `Trong kho hiện tại, "${best.title}" (${best.year}) đang dẫn đầu với điểm đánh giá ${best.rating}/10. Bạn bấm vào thẻ phim bên dưới để xem ngay nhé:`,
      movies: [best],
    };
  }

  if (/(moi nhat|gan day nhat|ra mat sau cung)/.test(cleanQ)) {
    const newest = [...allMovies].sort((a, b) => Number(b.year) - Number(a.year))[0];
    return {
      reply: `Bộ phim mới nhất trong kho là "${newest.title}", phát hành năm ${newest.year} (điểm ${newest.rating}/10):`,
      movies: [newest],
    };
  }

  const expandedQ = expandBilingualAliases(cleanQ);
  const stopWords = ['tim', 'phim', 'nao', 'hay', 'cho', 'toi', 'minh', 'goi', 'y', 'xem', 'co', 'the', 'loai', 'cua', 've', 'mot', 'bo', 'nhe', 'di', 'dien', 'vien', 'dao', 'tac', 'gia', 'dong'];
  const tokens = expandedQ
    .split(' ')
    .filter((w) => w.length >= 2 && !stopWords.includes(w));

  const yearMatch = cleanQ.match(/\b(19\d{2}|20\d{2})\b/);
  const targetYear = yearMatch ? Number(yearMatch[1]) : null;

  const scored = allMovies.map((m) => {
    let score = 0;
    const titleNorm = expandBilingualAliases(m.title);
    const genresNorm = expandBilingualAliases(m.genres.join(' '));
    const directorNorm = stripAccents(m.director);
    const actorsNorm = stripAccents(m.actors);
    const overviewNorm = stripAccents(m.overview);

    if (targetYear && Number(m.year) === targetYear) score += 10;
    tokens.forEach((tk) => {
      if (titleNorm.includes(tk)) score += 6;
      if (directorNorm.includes(tk)) score += 6;
      if (actorsNorm.includes(tk)) score += 5;
      if (genresNorm.includes(tk)) score += 4;
      if (overviewNorm.includes(tk)) score += 2;
    });
    return { movie: m, score };
  });

  const matched = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.movie.rating - a.movie.rating)
    .map((item) => item.movie)
    .slice(0, 4);

  if (matched.length > 0) {
    return {
      reply: `Dựa trên yêu cầu của bạn, mình gợi ý ${matched.length} bộ phim phù hợp nhất dưới đây. Bạn muốn mình tóm tắt phần nào không?`,
      movies: matched,
    };
  }

  const topPicks = [...allMovies].sort((a, b) => b.rating - a.rating).slice(0, 3);
  return {
    reply: `Mình chưa tìm thấy phim khớp chính xác ý bạn, nhưng đây là ${topPicks.length} bộ được đánh giá cao nhất trong kho để bạn tham khảo:`,
    movies: topPicks,
  };
}

async function askGeminiWithKey(apiKey, systemInstruction, contents) {
  const mergedContents = [
    {
      role: 'user',
      parts: [{ text: `${systemInstruction}\n\n---\nLịch sử hội thoại bắt đầu bên dưới:` }],
    },
    {
      role: 'model',
      parts: [{ text: '{"reply": "Đã hiểu, mình sẵn sàng hỗ trợ!", "movieIds": []}' }],
    },
    ...contents,
  ];

  const payload = {
    contents: mergedContents,
    generationConfig: {
      temperature: 0.3,
    },
  };

  const models = ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20000),
      });
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (res.ok && rawText) {
        console.log(`Kết nối thành công qua Gemini API (${model})`);
        return rawText;
      }
      console.warn(`Model ${model} từ chối (${res.status}):`, data?.error?.message || JSON.stringify(data));
    } catch (e) {
      console.warn(`Lỗi hoặc quá thời gian (${model}):`, e.message);
    }
  }

  return null;
}

// Lọc bỏ ký tự tiếng Hàn (Hangul) và CJK nếu AI sinh nhầm token ngoại lai
function sanitizeVietnameseReply(text) {
  return String(text || '')
    .replace(/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF\u4E00-\u9FFF\u3040-\u30FF]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

app.post('/api/ai/chat', async (req, res) => {
  try {
    const incomingMessages = Array.isArray(req.body.messages) ? req.body.messages : [];
    const lastUserMsg = [...incomingMessages].reverse().find((m) => m.role === 'user')?.text?.trim() || '';

    if (!lastUserMsg) {
      return res.status(400).json({ error: 'Vui lòng nhập tin nhắn' });
    }

    const [rows] = await pool.query('SELECT * FROM movies ORDER BY rating DESC, id DESC');
    const [epCounts] = await pool.query('SELECT movie_id, COUNT(*) AS cnt FROM episodes GROUP BY movie_id');
    const countMap = new Map(epCounts.map((r) => [Number(r.movie_id), Number(r.cnt)]));

    const allMovies = rows.map((r) => ({
      ...formatMovie(r),
      episodeCount: countMap.get(Number(r.id)) || 0,
    }));

    if (!allMovies.length) {
      return res.json({
        reply: 'Hiện kho phim MySQL chưa có dữ liệu nào. Bạn hãy vào mục Quản trị để thêm vài bộ phim trước nhé!',
        movies: [],
      });
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (apiKey) {
      try {
        const catalog = allMovies.map((m) => ({
          id: m.id,
          title: m.title,
          year: m.year,
          country: m.country,
          genres: m.genres,
          director: m.director,
          actors: m.actors,
          rating: m.rating,
          episodes: m.episodeCount > 0 ? `${m.episodeCount} tập` : 'Phim lẻ Full',
          overview: (m.overview || '').slice(0, 260),
        }));

        const systemInstruction = `Bạn là trợ lý AI thân thiện của website xem phim "Mê Phim".
Lưu ý tên tiếng Việt và tiếng Anh tương đương: "Bảy Viên Ngọc Rồng Siêu Cấp" chính là "Dragon Ball Super", "Bảy Viên Ngọc Rồng Z" là "Dragon Ball Z".
Dưới đây là toàn bộ danh sách phim hiện có trong cơ sở dữ liệu MySQL của website (kèm đạo diễn và diễn viên):
${JSON.stringify(catalog)}

Quy tắc trả lời bắt buộc:
1. Chỉ trả lời bằng tiếng Việt chuẩn (được phép giữ nguyên tên tiếng Anh gốc của phim, đạo diễn, diễn viên nếu có). Tuyệt đối không sử dụng ký tự tiếng Hàn (Hangul), tiếng Trung, tiếng Nhật hay bất kỳ bộ chữ tượng hình nào khác.
2. Trò chuyện tự nhiên, bám sát đúng bộ phim, đạo diễn hoặc diễn viên người dùng hỏi (phân biệt rõ series "Bảy Viên Ngọc Rồng Siêu Cấp" và movie "Dragon Ball: Super Hero").
3. Đưa ID các phim liên quan vào mảng "movieIds" (tối đa 4 phim).
4. Chỉ trả về duy nhất một chuỗi JSON hợp lệ (không thêm chữ giải thích bên ngoài): {"reply": "câu trả lời tự nhiên của bạn", "movieIds": [id_so_nguyen]}.`;

        const contents = incomingMessages.slice(-10).map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(m.text || '') }],
        }));
        while (contents.length > 0 && contents[0].role !== 'user') {
          contents.shift();
        }

        const rawText = await askGeminiWithKey(apiKey, systemInstruction, contents);
        if (rawText) {
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
          const pickedMovies = (parsed.movieIds || [])
            .map((id) => allMovies.find((m) => m.id === Number(id)))
            .filter(Boolean);

          const cleanReply = sanitizeVietnameseReply(parsed.reply);

          return res.json({
            reply: cleanReply || 'Mình đã kiểm tra thông tin giúp bạn rồi đây!',
            movies: pickedMovies,
          });
        }
      } catch (aiErr) {
        console.error('Lỗi gọi Gemini API:', aiErr.message);
      }
    }

    return res.json(smartConversationalFallback(lastUserMsg, allMovies));
  } catch (err) {
    console.error('Lỗi API /api/ai/chat:', err);
    res.status(500).json({ error: 'Lỗi xử lý hội thoại AI' });
  }
});

const port = process.env.PORT || 5000;
app.listen(port, () => console.log(`Server MySQL đang chạy tại http://localhost:${port}`));