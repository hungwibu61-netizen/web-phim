# Rạp Turing – website xem phim về trí tuệ nhân tạo, có chatbot AI

Website xem phim online với kho phim **chủ đề AI, robot, chatbot** (Her, Ex Machina, 2001, Matrix, Blade Runner, WALL-E, Ghost in the Shell...)
và **Ada** – một chatbot AI thật: trò chuyện tự nhiên, tự tra cứu kho phim, suy luận gu xem phim của từng người dùng, nhớ sở thích lâu dài,
và giải thích AI/chatbot thật so với cách phim thể hiện.

## Chức năng
**Website:** trang chủ theo chủ đề AI • khám phá + lọc chủ đề + tìm kiếm thông minh (gõ không dấu cũng hiểu) • trang chi tiết phim •
trình phát video (nhớ vị trí xem dở, "Xem tiếp") • yêu thích • chấm sao • tủ phim • đăng ký/đăng nhập • "Dành riêng cho bạn" • phim tương tự.

**Chatbot Ada** (biểu tượng chat ở góc màn hình, có mặt ở mọi trang):
- Trả lời **streaming** từng chữ như ChatGPT, hiển thị "Ada đang tìm trong kho phim…" khi dùng công cụ.
- Là một **agent**: mô hình ngôn ngữ (Claude) tự quyết định gọi công cụ nào: `search_movies`, `find_similar`, `get_movie`, `get_user_profile`,
  `recommend_for_user`, `show_movie_cards`, `add_to_favorites`, `remember_about_user` (xem `backend/agent.js`).
- **Tự suy luận về người dùng:** đọc yêu thích, lịch sử xem, số sao đã chấm + những điều Ada đã ghi nhớ (bảng `memory`) để chọn phim và giải thích vì sao hợp.
- **Dựa trên CSDL của chính website:** mọi phim Ada giới thiệu đều lấy từ kho phim, hiện thành thẻ bấm được (thẻ dạng vé).
- Nút **"Hỏi Ada về phim này"** ở trang phim/trang xem.
- Chưa có API key vẫn chạy ở **chế độ cơ bản** (tìm theo từ khóa) để bạn thử giao diện.

## Cấu trúc
```
backend/    Node.js (>= 22.13), không cần Express, CSDL SQLite có sẵn trong Node
  data/movies.json   kho phim (28 phim) – thay bằng dữ liệu Kaggle/TMDb của nhóm
  db.js              bảng: movies, users, favorites, history, ratings, memory
  auth.js            băm mật khẩu scrypt + token ký HMAC
  recommender.js     TF-IDF + cosine (Content-Based Filtering): tìm kiếm, phim tương tự, hồ sơ sở thích
  agent.js           chatbot AI: system prompt, 8 công cụ, vòng lặp agent, streaming
  server.js          API REST + SSE (POST /api/chat/stream)
  test-api.js, test-agent.js   kiểm thử (npm test)
frontend/   React + Vite + react-router-dom
  src/pages          Home, Browse, Movie, Watch, Library, AuthPage
  src/components     ChatWidget (Ada), Movies (poster, thẻ phim, hàng phim, sao)
```

## Chạy
```bash
# Terminal 1 – backend (cổng 5000)
cd backend
cp .env.example .env          # rồi điền ANTHROPIC_API_KEY để bật AI thật (xem bên dưới)
npm install
npm start

# Terminal 2 – frontend (cổng 5173, tự proxy /api sang backend)
cd frontend
npm install
npm run dev
```
Mở http://localhost:5173. Kiểm thử backend: `cd backend && npm test` (không cần mạng, không cần API key).

## Bật chatbot AI thật
1. Tạo API key tại https://console.anthropic.com (có tính phí theo lượng dùng).
2. Điền vào `backend/.env`: `ANTHROPIC_API_KEY=sk-ant-...` (tùy chọn `ANTHROPIC_MODEL`, mặc định `claude-sonnet-5-5`; dùng model nhỏ hơn để rẻ hơn).
3. Khởi động lại backend: log sẽ hiện "chatbot AI: BẬT". Khung chat hết banner "chế độ cơ bản".

Backend giới hạn 30 tin nhắn / 10 phút / IP để tránh tốn chi phí ngoài ý muốn. **Không bao giờ** đưa API key vào code frontend.

## Thêm phim và video
Sửa `backend/data/movies.json` rồi khởi động lại (backend tự đồng bộ vào CSDL; dữ liệu người dùng được giữ).
Mỗi phim: `id, title, year, origin (anime|my|trung-quoc|han-quoc|viet-nam|chau-au), genres[], keywords[], overview, rating` và tùy chọn
`poster` (URL ảnh), `videoUrl` (mp4/webm trực tiếp), `trailer` (ID video YouTube).
Chủ đề AI chính là các giá trị trong `genres` (ví dụ "chatbot & trợ lý ảo", "AI nổi loạn"); thêm chủ đề mới ở đó, trang chủ lấy chủ đề từ mảng `THEMES` trong `frontend/src/pages/Home.jsx`.
`keywords` càng giàu thì Ada và tìm kiếm càng chính xác.

**Về bản quyền:** các phim trong dữ liệu mẫu chưa có `videoUrl`, nên trình phát tạm dùng video minh họa của Blender Foundation (giấy phép CC BY) và hiện ghi chú. *Tears of Steel* là phim mở có sẵn video thật.
Khi triển khai, chỉ phát nội dung bạn có quyền; có thể dùng trailer (`trailer`) hoặc phim thuộc phạm vi công cộng/CC. Điểm đánh giá trong dữ liệu mẫu chỉ mang tính tham khảo.

## Triển khai
`cd frontend && npm run build` tạo thư mục `dist/` (host ở bất kỳ nơi nào), đặt biến `VITE_API_URL` trỏ tới backend khi build.
Backend cần Node >= 22.13, đặt `JWT_SECRET` ngẫu nhiên dài và `DB_FILE` (mặc định `backend/data/app.db`).

## Gợi ý cập nhật báo cáo / đề cương
- Đề cương gốc ghi "không cung cấp chức năng phát trực tuyến" – bản này có trình phát nên cần sửa mục 5.3 (Giới hạn đề tài).
- Có thể trình bày hai lớp AI: (1) thuật toán Content-Based Filtering tự cài đặt (TF-IDF + cosine) trong `recommender.js`;
  (2) chatbot agent dùng mô hình ngôn ngữ lớn gọi công cụ (tool use) lên lớp (1) và CSDL.
- Hạn chế nên nêu: chất lượng phụ thuộc dữ liệu/keywords; chatbot cần API key trả phí; chưa có quản trị phim qua giao diện.
