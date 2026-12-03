// Gợi ý phim dựa trên nội dung (Content-Based Filtering): TF-IDF + cosine similarity.
import { db } from './db.js';

export const ORIGIN_LABEL = {
  anime: 'Anime Nhật Bản', my: 'Mỹ', 'trung-quoc': 'Trung Quốc',
  'han-quoc': 'Hàn Quốc', 'viet-nam': 'Việt Nam', 'chau-au': 'Châu Âu',
};

// Phim được đọc từ CSDL SQLite
export const movies = db.prepare('SELECT * FROM movies ORDER BY id').all().map((r) => ({
  ...r,
  genres: JSON.parse(r.genres || '[]'),
  keywords: JSON.parse(r.keywords || '[]'),
  country: ORIGIN_LABEL[r.origin],
}));
const byId = new Map(movies.map((m, i) => [m.id, i]));
export const getMovie = (id) => movies[byId.get(Number(id))];

// ---------- 1. Chuẩn hóa văn bản (bỏ dấu để gõ có dấu hay không dấu đều hiểu) ----------
export const norm = (s = '') =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

const STOP = new Set(
  'toi minh muon xem phim cho la co va nhung cua mot nhu kieu the loai nao ban gi de duoc rat thich hay voi ma nay kia thi se dang'.split(' ')
);
// unigram + bigram để bắt cụm từ tiếng Việt như "tro ly", "ly ao"
const tokenize = (s) => {
  const w = norm(s).split(' ').filter((t) => t && !STOP.has(t));
  return [...w, ...w.slice(1).map((t, i) => `${w[i]}_${t}`)];
};

// ---------- 2. Vector TF-IDF cho từng phim ----------
const rep = (arr, n) => Array(n).fill(arr.join(' ')).join(' ');
const docText = (m) => [m.title, rep(m.genres, 3), rep(m.keywords, 2), rep([ORIGIN_LABEL[m.origin] || ''], 2), m.overview].join(' ');

const docs = movies.map((m) => tokenize(docText(m)));
const df = new Map();
docs.forEach((t) => new Set(t).forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
const idf = (w) => Math.log((movies.length + 1) / ((df.get(w) || 0) + 1)) + 1;

const unit = (v) => {
  const n = Math.sqrt([...v.values()].reduce((a, w) => a + w * w, 0)) || 1;
  v.forEach((w, t) => v.set(t, w / n));
  return v;
};
const vectorize = (tokens) => {
  const tf = new Map();
  tokens.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));
  const v = new Map();
  tf.forEach((c, t) => v.set(t, (1 + Math.log(c)) * idf(t)));
  return unit(v);
};
const cosine = (a, b) => {
  let s = 0;
  a.forEach((w, t) => { const o = b.get(t); if (o) s += w * o; });
  return s;
};
const docVecs = docs.map(vectorize);

// ---------- 3. Tìm kiếm có cấu trúc: mô tả tự do + thể loại + quốc gia + năm (chatbot AI dùng) ----------
export function rank({ text = '', genres = [], origin = null, minYear = null, maxYear = null, exclude = [] }, k = 6) {
  const q = vectorize(tokenize(text));
  const gset = genres.map(norm);
  const qWords = new Set(norm(text).split(' '));
  return movies
    .map((m, i) => {
      if (exclude.includes(m.id) || (minYear && m.year < minYear) || (maxYear && m.year > maxYear)) return null;
      const matched = m.genres.filter((g) => gset.includes(norm(g)));
      const g = gset.length ? matched.length / gset.length : 0;
      const o = origin && m.origin === origin ? 1 : 0;
      const score = 0.6 * cosine(q, docVecs[i]) + 0.3 * g + 0.3 * o + 0.03 * (m.rating / 10);
      const kws = m.keywords.filter((kw) => {
        const t = norm(kw).split(' ');
        return t.filter((x) => qWords.has(x)).length / t.length >= 0.6;
      });
      return { ...m, score: +score.toFixed(3), reasons: [...matched, ...(o ? [ORIGIN_LABEL[m.origin]] : []), ...kws].slice(0, 4) };
    })
    .filter((m) => m && m.score >= 0.08)
    .sort((a, b) => b.score - a.score || b.rating - a.rating)
    .slice(0, k);
}

// Tìm kiếm thông minh cho ô tìm kiếm: khớp tên phim + khớp nội dung/từ khóa bằng TF-IDF
export function search(q, k = 100) {
  const nq = norm(q);
  if (!nq) return [];
  const qv = vectorize(tokenize(q));
  return movies
    .map((m, i) => ({ m, s: cosine(qv, docVecs[i]) + (norm(m.title).includes(nq) ? 1 : 0) }))
    .filter((x) => x.s >= 0.1)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((x) => x.m);
}

// "Phim tương tự": các phim có vector gần nhất với phim đang xem
export function similar(id, k = 8) {
  const i = byId.get(Number(id));
  if (i === undefined) return [];
  return movies
    .map((m, j) => ({ ...m, score: +cosine(docVecs[i], docVecs[j]).toFixed(3) }))
    .filter((m) => m.id !== movies[i].id)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

// "Dành cho bạn": hồ sơ sở thích = tổng có trọng số vector các phim người dùng đã tương tác
// signals: [{ id, weight }] (weight dương = thích, âm = không thích)
export function byProfile(signals, { exclude = [], k = 12 } = {}) {
  const profile = new Map();
  signals.forEach(({ id, weight }) => docVecs[byId.get(id)]?.forEach((w, t) => profile.set(t, (profile.get(t) || 0) + weight * w)));
  unit(profile);
  const liked = signals.filter((s) => s.weight > 0 && byId.has(s.id));
  return movies
    .map((m, j) => {
      if (exclude.includes(m.id)) return null;
      const because = liked.reduce(
        (best, s) => { const c = cosine(docVecs[byId.get(s.id)], docVecs[j]); return c > best.c ? { c, id: s.id } : best; },
        { c: 0, id: null }
      ).id;
      return { ...m, score: +(0.95 * cosine(profile, docVecs[j]) + 0.05 * (m.rating / 10)).toFixed(3), because: because && getMovie(because).title };
    })
    .filter((m) => m && m.score > 0.05)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

// Tín hiệu sở thích của một người dùng: yêu thích (+2), xem (+1, xem gần hết +2), số sao ((sao-3) x 1.5)
export function userSignals(userId) {
  const favs = db.prepare('SELECT movie_id FROM favorites WHERE user_id = ?').all(userId).map((r) => r.movie_id);
  const hist = db.prepare('SELECT movie_id, progress, duration FROM history WHERE user_id = ?').all(userId).map((r) => ({ ...r }));
  const rates = db.prepare('SELECT movie_id, stars FROM ratings WHERE user_id = ?').all(userId).map((r) => ({ ...r }));
  const w = new Map();
  const add = (id, x) => w.set(id, (w.get(id) || 0) + x);
  favs.forEach((id) => add(id, 2));
  hist.forEach((r) => add(r.movie_id, r.duration > 0 && r.progress / r.duration > 0.8 ? 2 : 1));
  rates.forEach((r) => add(r.movie_id, (r.stars - 3) * 1.5));
  return {
    favs, hist, rates,
    signals: [...w].map(([id, weight]) => ({ id, weight })),
    exclude: [...new Set([...favs, ...hist.map((r) => r.movie_id), ...rates.map((r) => r.movie_id)])], // phim đã tương tác thì không gợi ý lại
  };
}
