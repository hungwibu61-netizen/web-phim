const BASE = import.meta.env.VITE_API_URL || '';
const KEY = 'rap_turing_token';
export const getToken = () => localStorage.getItem(KEY);
export const setToken = (t) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY));
const authHeader = () => (getToken() ? { Authorization: `Bearer ${getToken()}` } : {});

async function request(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...authHeader() },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Có lỗi xảy ra, bạn thử lại nhé');
  return data;
}
export const api = {
  get: (p) => request('GET', p),
  post: (p, b) => request('POST', p, b),
  put: (p, b) => request('PUT', p, b ?? {}),
  del: (p) => request('DELETE', p),
};

// Chat streaming (SSE qua fetch vì cần gửi POST + token). on(event, data) được gọi cho từng sự kiện server gửi về.
export async function streamChat(messages, on) {
  const res = await fetch(`${BASE}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify({ messages }),
  });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || 'Chatbot không phản hồi');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event && data) on(event, JSON.parse(data));
    }
  }
}
