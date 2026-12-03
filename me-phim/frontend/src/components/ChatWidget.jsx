import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, streamChat } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useChat, STARTERS } from '../chatContext.jsx';
import { Poster } from './Movies.jsx';

const HELLO = {
  role: 'assistant',
  content: 'Chào bạn, mình là **Ada**, trợ lý AI của Rạp Turing. Bạn muốn tìm phim về chatbot, robot hay những cỗ máy biết nghĩ? Mình có thể gợi ý, giải thích và nhớ gu xem phim của bạn.',
};
// Khi AI dùng công cụ, hiển thị cho người dùng thấy Ada đang làm gì
const STATUS = {
  search_movies: 'Ada đang tìm trong kho phim…',
  find_similar: 'Ada đang tìm phim tương tự…',
  get_movie: 'Ada đang đọc thông tin phim…',
  get_user_profile: 'Ada đang xem gu xem phim của bạn…',
  recommend_for_user: 'Ada đang chọn phim riêng cho bạn…',
  add_to_favorites: 'Ada đang thêm vào yêu thích…',
  remember_about_user: 'Ada đang ghi nhớ sở thích của bạn…',
  show_movie_cards: 'Ada đang chuẩn bị thẻ phim…',
};

// Hiển thị **in đậm** và xuống dòng
function Rich({ text }) {
  return text.split('\n').filter((l) => l.trim()).map((line, i) => (
    <p key={i}>{line.split(/\*\*(.+?)\*\*/g).map((part, j) => (j % 2 ? <strong key={j}>{part}</strong> : part))}</p>
  ));
}

export default function ChatWidget() {
  const { user } = useAuth();
  const { open, setOpen, queued, clearQueued } = useChat();
  const [messages, setMessages] = useState([HELLO]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [aiOn, setAiOn] = useState(true);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const sendRef = useRef(null);

  useEffect(() => { api.get('/api/health').then((h) => setAiOn(h.ai)).catch(() => {}); }, []);
  useEffect(() => { setMessages([HELLO]); }, [user?.id]); // đổi tài khoản = cuộc trò chuyện mới
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages, status, open]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  async function send(text) {
    const content = text.trim();
    if (!content || busy) return;
    setInput('');
    const history = [...messages, { role: 'user', content }];
    setMessages([...history, { role: 'assistant', content: '', cards: [] }]);
    setBusy(true);
    setStatus('');
    const patch = (fn) => setMessages((ms) => ms.map((m, i) => (i === ms.length - 1 ? fn(m) : m)));
    try {
      const payload = history.filter((m) => m.content).map(({ role, content: c }) => ({ role, content: c }));
      await streamChat(payload, (event, data) => {
        if (event === 'text') { setStatus(''); patch((m) => ({ ...m, content: m.content + data.delta })); }
        else if (event === 'status') setStatus(STATUS[data.tool] || 'Ada đang suy nghĩ…');
        else if (event === 'cards') patch((m) => ({ ...m, cards: data.movies }));
        else if (event === 'error') patch((m) => ({ ...m, content: m.content || data.message }));
      });
    } catch (e) {
      patch((m) => ({ ...m, content: m.content || e.message || 'Ada chưa kết nối được máy chủ. Bạn kiểm tra backend đã chạy chưa nhé.' }));
    } finally {
      setBusy(false);
      setStatus('');
    }
  }
  sendRef.current = send;

  // Trang khác (ví dụ nút "Hỏi Ada về phim này") có thể gửi sẵn một câu hỏi
  useEffect(() => {
    if (!queued) return;
    if (!busy) sendRef.current(queued.text);
    clearQueued();
  }, [queued]);

  const closeOnMobile = () => { if (window.matchMedia('(max-width: 520px)').matches) setOpen(false); };
  const last = messages.length - 1;

  return (
    <>
      {open && (
        <section className="cw-window" aria-label="Trò chuyện với Ada">
          <header className="cw-header">
            <span className="cw-avatar" aria-hidden="true">A</span>
            <div>
              <strong>Ada <em>AI</em></strong>
              <small>{user ? 'Ada nhớ sở thích của bạn' : 'Đăng nhập để Ada nhớ gu của bạn'}</small>
            </div>
            <button onClick={() => setMessages([HELLO])} aria-label="Cuộc trò chuyện mới" title="Cuộc trò chuyện mới">↺</button>
            <button onClick={() => setOpen(false)} aria-label="Đóng">×</button>
          </header>
          {!aiOn && <p className="cw-banner">Ada đang ở chế độ cơ bản: backend chưa có ANTHROPIC_API_KEY nên chưa trò chuyện thông minh được.</p>}

          <div className="cw-body" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'bot'}`}>
                {m.content ? <div className="bubble"><Rich text={m.content} /></div>
                  : busy && i === last && <div className="bubble typing">{status ? <span>{status}</span> : <><i /><i /><i /></>}</div>}
                {busy && i === last && m.content && status && <small className="status">{status}</small>}
                {m.cards?.length > 0 && (
                  <div className="cards">
                    {m.cards.map((c) => (
                      <Link key={c.id} to={`/movie/${c.id}`} className="ticket" onClick={closeOnMobile}>
                        <Poster movie={c} className="ticket-poster" />
                        <span className="ticket-info">
                          <strong>{c.title}</strong>
                          <small>{c.year} • {c.country}</small>
                          <small>{c.genres.slice(0, 3).join(', ')}</small>
                          <span className="rating">★ {c.rating.toFixed(1)}</span>
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {messages.length === 1 && (
            <div className="chips cw-chips">{STARTERS.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
          )}
          <form className="cw-input" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <input ref={inputRef} value={input} maxLength={500} onChange={(e) => setInput(e.target.value)} placeholder="Hỏi Ada về phim hoặc về AI…" aria-label="Nhập tin nhắn" />
            <button disabled={busy || !input.trim()}>Gửi</button>
          </form>
        </section>
      )}

      <button className="cw-fab" onClick={() => setOpen(!open)} aria-label={open ? 'Đóng trợ lý Ada' : 'Mở trợ lý AI Ada'} aria-expanded={open}>
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /><path d="M9 12h.01M12 12h.01M15 12h.01" /></>}
        </svg>
      </button>
    </>
  );
}
