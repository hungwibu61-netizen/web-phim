// Kiểm thử vòng lặp agent bằng "AI giả" (không cần API key): gọi công cụ -> hiển thị thẻ phim -> trả lời.
import assert from 'node:assert/strict';
process.env.DB_FILE = ':memory:';
const { db } = await import('./db.js');
const { respond, buildSystemPrompt } = await import('./agent.js');
const { getMovie } = await import('./recommender.js');
const ok = (name, cond) => { assert.ok(cond, name); console.log('  ✓', name); };

// Client giả mô phỏng API: mỗi bước trả về một message do kịch bản quyết định
const fake = (steps) => {
  let i = 0;
  return { messages: { stream(params) {
    const msg = steps[i++](params);
    const handlers = [];
    return {
      on(e, f) { if (e === 'text') handlers.push(f); return this; },
      async finalMessage() { msg.content.filter((b) => b.type === 'text').forEach((b) => handlers.forEach((h) => h(b.text))); return msg; },
    };
  } } };
};
const text = (t) => ({ type: 'text', text: t });
const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
const lastResult = (p) => p.messages.at(-1).content[0];

db.prepare("INSERT INTO users (email, name, password) VALUES ('a@b.vn', 'An', 'x')").run();
const user = { id: 1, name: 'An' };

// 1) Tìm phim -> hiện thẻ -> trả lời (có tách đoạn chữ trước/sau khi dùng công cụ)
let out = '', tools = [];
let r = await respond({
  messages: [{ role: 'user', content: 'Có phim nào về chatbot yêu con người không?' }], user,
  onText: (t) => (out += t), onTool: (n) => tools.push(n),
  client: fake([
    () => ({ stop_reason: 'tool_use', content: [text('Để mình tìm nhé.'), use('t1', 'search_movies', { query: 'trợ lý ảo trò chuyện tình yêu với AI' })] }),
    (p) => {
      const ids = JSON.parse(lastResult(p).content).movies.slice(0, 2).map((m) => m.id);
      return { stop_reason: 'tool_use', content: [use('t2', 'show_movie_cards', { movie_ids: ids })] };
    },
    () => ({ stop_reason: 'end_turn', content: [text('Mình gợi ý **Her**.')] }),
  ]),
});
ok('agent gọi công cụ rồi mới trả lời', tools.join() === 'search_movies,show_movie_cards');
ok('chữ được stream, có ngăn cách đoạn sau khi dùng công cụ', out === 'Để mình tìm nhé.\n\nMình gợi ý **Her**.');
ok('thẻ phim lấy từ CSDL, Her đứng đầu', r.cards.length === 2 && getMovie(r.cards[0]).title === 'Her');

// 2) Khách chưa đăng nhập dùng công cụ cần tài khoản -> AI nhận lỗi để tự xử lý, không bị sập
let sawError = false;
await respond({
  messages: [{ role: 'user', content: 'Thêm Her vào yêu thích' }], user: null,
  client: fake([
    () => ({ stop_reason: 'tool_use', content: [use('t1', 'add_to_favorites', { title: 'Her' })] }),
    (p) => { sawError = lastResult(p).is_error === true; return { stop_reason: 'end_turn', content: [text('Bạn đăng nhập giúp mình nhé.')] }; },
  ]),
});
ok('khách gọi add_to_favorites nhận lỗi (is_error) thay vì ghi dữ liệu', sawError && db.prepare('SELECT COUNT(*) n FROM favorites').get().n === 0);

// 3) Trí nhớ: AI ghi nhớ sở thích, lần chat sau system prompt có ghi chú đó; add_to_favorites ghi vào CSDL
await respond({
  messages: [{ role: 'user', content: 'Mình thích phim về robot có cảm xúc, không thích kinh dị. Thêm Her vào yêu thích nhé.' }], user,
  client: fake([
    () => ({ stop_reason: 'tool_use', content: [use('t1', 'remember_about_user', { note: 'Thích phim về robot có cảm xúc, không thích kinh dị' }), use('t2', 'add_to_favorites', { title: 'her' })] }),
    () => ({ stop_reason: 'end_turn', content: [text('Đã nhớ và thêm rồi!')] }),
  ]),
});
ok('Her đã vào yêu thích của người dùng', db.prepare('SELECT movie_id FROM favorites WHERE user_id = 1').get().movie_id === 1);
let system = '';
await respond({
  messages: [{ role: 'user', content: 'Chào Ada' }], user,
  client: fake([(p) => { system = p.system; return { stop_reason: 'end_turn', content: [text('Chào An!')] }; }]),
});
ok('lần sau system prompt chứa điều Ada đã nhớ về người dùng', system.includes('không thích kinh dị') && system.includes('An (đã đăng nhập)'));

// 4) Hồ sơ người dùng: thể loại yêu thích suy ra từ dữ liệu
let profile;
await respond({
  messages: [{ role: 'user', content: 'Gu của mình là gì?' }], user,
  client: fake([
    () => ({ stop_reason: 'tool_use', content: [use('t1', 'get_user_profile', {})] }),
    (p) => { profile = JSON.parse(lastResult(p).content); return { stop_reason: 'end_turn', content: [text('ok')] }; },
  ]),
});
ok('get_user_profile trả về yêu thích, thể loại thích và ghi chú', profile.favorites[0] === 'Her' && profile.liked_genres.includes('ý thức nhân tạo') && profile.notes.length === 1);
ok('system prompt cho khách không có ghi chú cá nhân', !buildSystemPrompt(null).includes('Điều đã nhớ'));

console.log('\nTất cả kiểm thử agent đã qua.');
