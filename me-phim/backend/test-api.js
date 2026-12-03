// Kiểm thử luồng chính của API: đăng ký -> tìm phim -> yêu thích -> xem -> đánh giá -> gợi ý AI -> chat streaming.
import assert from 'node:assert/strict';
process.env.DB_FILE = ':memory:';
delete process.env.ANTHROPIC_API_KEY; // kiểm thử chế độ cơ bản, không gọi AI thật
const { server } = await import('./server.js');
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
let token = '';
const call = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
};
const ok = (name, cond) => { assert.ok(cond, name); console.log('  ✓', name); };

let r = await call('GET', '/api/movies?sort=year&limit=5');
ok('danh sách phim có phân trang', r.status === 200 && r.data.items.length === 5 && r.data.total === 28);
r = await call('GET', '/api/movies?q=tro ly ao tro chuyen');
ok('tìm thông minh "trợ lý ảo trò chuyện" ra Her', r.data.items[0]?.title === 'Her');
r = await call('GET', '/api/movies?genre=' + encodeURIComponent('AI nổi loạn'));
ok('lọc theo chủ đề "AI nổi loạn"', r.data.items.length >= 5 && r.data.items.every((m) => m.genres.includes('AI nổi loạn')));
r = await call('GET', '/api/me/favorites');
ok('chưa đăng nhập bị chặn (401)', r.status === 401);

r = await call('POST', '/api/auth/register', { name: 'An', email: 'an@test.vn', password: '123456' });
ok('đăng ký thành công', r.status === 200 && !!r.data.token);
token = r.data.token;
r = await call('POST', '/api/auth/register', { name: 'An', email: 'an@test.vn', password: '123456' });
ok('email trùng bị từ chối (409)', r.status === 409);
r = await call('POST', '/api/auth/login', { email: 'an@test.vn', password: 'sai-mat-khau' });
ok('sai mật khẩu bị từ chối (401)', r.status === 401);

r = await call('GET', '/api/me/recommendations');
ok('người dùng mới: gợi ý phổ biến (chưa cá nhân hóa)', r.data.personalized === false && r.data.items.length > 0);
await call('PUT', '/api/me/favorites/1'); // Her
await call('PUT', '/api/me/history/3', { progress: 900, duration: 1000 });
await call('PUT', '/api/me/ratings/15', { stars: 5 });
r = await call('GET', '/api/movies/1');
ok('chi tiết phim có isFavorite và myRating', r.data.isFavorite === true && r.data.myRating === 0);
r = await call('GET', '/api/movies/3/watch');
ok('trang xem trả về nguồn phát và vị trí xem dở', r.data.src.startsWith('https://') && r.data.resume === 900);
r = await call('GET', '/api/me/recommendations');
ok('gợi ý cá nhân hóa dựa trên yêu thích/lịch sử', r.data.personalized && r.data.items[0].because && !r.data.items.some((m) => [1, 3].includes(m.id)));
console.log('     Dành cho bạn:', r.data.items.slice(0, 4).map((m) => `${m.title} (vì bạn thích ${m.because})`).join('; '));
r = await call('GET', '/api/movies/1/similar');
ok('phim tương tự', r.data.length === 8 && r.data.every((m) => m.id !== 1));

const sse = await fetch(base + '/api/chat/stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'phim về chatbot trợ lý ảo' }] }) });
const stream = await sse.text();
ok('chat stream (chế độ cơ bản) gửi text + thẻ phim + done', sse.headers.get('content-type').startsWith('text/event-stream') && ['event: text', 'event: cards', 'event: done'].every((e) => stream.includes(e)));
r = await call('POST', '/api/chat/stream', { messages: [{ role: 'assistant', content: 'xin chào' }] });
ok('chat stream từ chối khi không có tin nhắn người dùng (400)', r.status === 400);
r = await call('GET', '/api/health');
ok('health báo AI chưa bật khi thiếu API key', r.data.ai === false);
r = await call('DELETE', '/api/me/favorites/1');
ok('bỏ yêu thích', r.data.isFavorite === false);

console.log('\nTất cả kiểm thử API đã qua.');
server.close();
