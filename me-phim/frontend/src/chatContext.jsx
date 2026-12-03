import { createContext, useContext, useState } from 'react';

const Ctx = createContext(null);
export const useChat = () => useContext(Ctx);

// Gợi ý câu hỏi mở đầu, đúng chủ đề AI + chatbot
export const STARTERS = [
  'Phim nào nói về chatbot yêu con người?',
  'Giải thích bài kiểm tra Turing qua một bộ phim',
  'Gợi ý phim AI cho cả nhà xem',
  'AI nào trong phim đáng sợ nhất?',
];

// Cho phép bất kỳ trang nào mở khung chat và gửi sẵn một câu hỏi: ask("...")
export function ChatProvider({ children }) {
  const [open, setOpen] = useState(false);
  const [queued, setQueued] = useState(null);
  const value = {
    open, setOpen, queued,
    clearQueued: () => setQueued(null),
    ask: (text) => { setOpen(true); if (text) setQueued({ text, id: Date.now() }); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
