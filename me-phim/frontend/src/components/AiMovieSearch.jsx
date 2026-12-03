import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';

const QUICK_PROMPTS = [
  'Chào bạn, bạn giúp gì được cho mình?',
  'Phần Dragon Ball nào điểm cao nhất?',
  'Tóm tắt phim Super Hero giúp mình',
  'Gợi ý phim hành động hay',
];

const INITIAL_MESSAGE = {
  role: 'assistant',
  text: 'Chào bạn! Mình là trợ lý AI của Mê Phim. Bạn đang muốn tìm phim gì, cần tóm tắt cốt truyện hay so sánh các phần phim? Cứ nhắn tự nhiên với mình nhé!',
  movies: [],
};

export default function AiMovieSearch() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([INITIAL_MESSAGE]);
  const bottomRef = useRef(null);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, open]);

  const sendMessage = async (customText) => {
    const text = String(customText ?? input).trim();
    if (!text || loading) return;

    const nextMessages = [...messages, { role: 'user', text }];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);

    try {
      const data = await api.post('/api/ai/chat', {
        messages: nextMessages.map((m) => ({ role: m.role, text: m.text })),
      });

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.reply || 'Mình đã nhận được câu hỏi của bạn!',
          movies: Array.isArray(data.movies) ? data.movies : [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: err.message || 'Xin lỗi, hiện mình không kết nối được với máy chủ.',
          movies: [],
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage(input);
  };

  const clearChat = () => {
    setMessages([INITIAL_MESSAGE]);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        style={{
          position: 'fixed',
          right: 22,
          bottom: 22,
          zIndex: 999,
          background: '#e11d48',
          color: '#fff',
          border: 'none',
          borderRadius: 999,
          padding: '12px 18px',
          fontWeight: 700,
          fontSize: 14,
          cursor: 'pointer',
          boxShadow: '0 8px 24px rgba(225, 29, 72, 0.45)',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <span>💬</span>
        <span>{open ? 'Thu gọn' : 'Chat với AI'}</span>
      </button>

      {open && (
        <div
          style={{
            position: 'fixed',
            right: 22,
            bottom: 78,
            width: 'min(420px, calc(100vw - 32px))',
            height: 'min(560px, 78vh)',
            background: '#181522',
            border: '1px solid #2e2940',
            borderRadius: 16,
            boxShadow: '0 16px 44px rgba(0, 0, 0, 0.7)',
            zIndex: 999,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '12px 16px',
              background: '#211d2e',
              borderBottom: '1px solid #2e2940',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>✨ Trợ lý AI Mê Phim</div>
              <div style={{ fontSize: 11.5, color: '#4ade80' }}>● Đang trực tuyến</div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button
                type="button"
                onClick={clearChat}
                style={{
                  background: '#2a2638',
                  border: '1px solid #3a354d',
                  color: '#d4d4d8',
                  borderRadius: 6,
                  padding: '4px 8px',
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                Làm mới
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{ background: 'none', border: 'none', color: '#a1a1aa', fontSize: 18, cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
          </div>

          <div style={{ padding: 14, overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {messages.map((m, idx) => {
              const isUser = m.role === 'user';
              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: isUser ? 'flex-end' : 'flex-start',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      maxWidth: '85%',
                      padding: '10px 13px',
                      borderRadius: isUser ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                      background: isUser ? '#e11d48' : '#252134',
                      color: '#fff',
                      fontSize: 13.5,
                      lineHeight: 1.5,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {m.text}
                  </div>

                  {!isUser && m.movies?.length > 0 && (
                    <div style={{ width: '92%', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {m.movies.map((movie) => (
                        <Link
                          key={movie.id}
                          to={`/movie/${movie.id}`}
                          onClick={() => setOpen(false)}
                          style={{
                            display: 'flex',
                            gap: 10,
                            background: '#221e30',
                            border: '1px solid #322d44',
                            padding: 8,
                            borderRadius: 10,
                            textDecoration: 'none',
                            color: 'inherit',
                            alignItems: 'center',
                          }}
                        >
                          <img
                            src={movie.poster}
                            alt={movie.title}
                            style={{ width: 42, height: 60, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                fontWeight: 600,
                                fontSize: 13,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {movie.title}
                            </div>
                            <div style={{ fontSize: 11.5, color: '#a1a1aa', marginTop: 2 }}>
                              {movie.year} • <span style={{ color: '#facc15' }}>★ {movie.rating}</span>
                            </div>
                            <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
                              {(movie.genres || []).join(', ')}
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {loading && (
              <div style={{ alignSelf: 'flex-start', background: '#252134', padding: '8px 13px', borderRadius: 12, fontSize: 13, color: '#a1a1aa' }}>
                AI đang trả lời...
              </div>
            )}

            {messages.length === 1 && !loading && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendMessage(q)}
                    style={{
                      background: '#2a2638',
                      color: '#d4d4d8',
                      border: '1px solid #3a354d',
                      borderRadius: 999,
                      padding: '6px 11px',
                      fontSize: 12,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            style={{ padding: 10, borderTop: '1px solid #2e2940', display: 'flex', gap: 8, background: '#181522' }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Nhắn tin cho trợ lý AI..."
              style={{ flex: 1, padding: '9px 12px', borderRadius: 8, fontSize: 13.5 }}
            />
            <button type="submit" className="btn btn-primary" disabled={loading} style={{ padding: '9px 16px' }}>
              Gửi
            </button>
          </form>
        </div>
      )}
    </>
  );
}
