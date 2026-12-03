import { useEffect, useRef, useState } from 'react';
import { api, getToken } from '../api.js';
import { useAuth } from '../auth.jsx';

function normalizePosterUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return `https://phimimg.com/${raw.replace(/^\/+/, '')}`;
}

function normalizeVideoUrl(url) {
  const raw = String(url || '').replace(/^\[+|\]+$/g, '').trim();
  if (!raw) return '';

  try {
    const u = new URL(raw);
    if (u.hostname.includes('youtube.com') || u.hostname.includes('youtu.be')) {
      if (u.pathname.startsWith('/embed/')) return raw;

      const listId = u.searchParams.get('list');
      let videoId = '';
      if (u.hostname.includes('youtu.be')) {
        videoId = u.pathname.replace(/^\/+/, '').split('/')[0];
      } else {
        videoId = u.searchParams.get('v') || '';
      }

      if (videoId) {
        return listId
          ? `https://www.youtube.com/embed/${videoId}?list=${listId}`
          : `https://www.youtube.com/embed/${videoId}`;
      }
      if (listId) {
        return `https://www.youtube.com/embed/videoseries?list=${listId}`;
      }
    }
  } catch {}

  return raw;
}

const EMPTY_FORM = {
  title: '',
  year: 2026,
  country: 'Nhật Bản',
  genres: 'Hoạt Hình, Phiêu Lưu',
  director: '',
  actors: '',
  rating: 8.0,
  poster: '',
  video_type: 'mp4',
  video_url: '',
  overview: '',
};

export default function Admin() {
  const { user } = useAuth();
  const formRef = useRef(null);
  const [movies, setMovies] = useState([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [existingEpCount, setExistingEpCount] = useState(0);

  const [nameQuery, setNameQuery] = useState('');
  const [tmdbCandidates, setTmdbCandidates] = useState([]);
  const [slugInput, setSlugInput] = useState('bay-vien-ngoc-rong-z-broly-sieu-saiyan-huyen-thoai');

  const [bulkVideoType, setBulkVideoType] = useState('youtube');
  const [startEpisode, setStartEpisode] = useState(1);
  const [bulkLinksText, setBulkLinksText] = useState('');
  const [ytPlaylistUrl, setYtPlaylistUrl] = useState('');
  const [ytEpisodeCount, setYtEpisodeCount] = useState(31);

  const [form, setForm] = useState(EMPTY_FORM);

  const loadMovies = async () => {
    const data = await api.get('/api/movies');
    setMovies(data.items || []);
  };

  useEffect(() => {
    loadMovies();
  }, []);

  const handleStartEdit = (movie) => {
    setEditingId(movie.id);
    setTmdbCandidates([]);
    setBulkLinksText('');
    setStartEpisode(1);
    setExistingEpCount(0);
    setForm({
      title: movie.title || '',
      year: movie.year || movie.release_year || 2026,
      country: movie.country || movie.origin || 'Nhật Bản',
      genres: Array.isArray(movie.genres) ? movie.genres.join(', ') : (movie.genres || ''),
      director: Array.isArray(movie.director) ? movie.director.join(', ') : (movie.director || ''),
      actors: Array.isArray(movie.actors) ? movie.actors.join(', ') : (movie.actors || ''),
      rating: movie.rating ?? 8.0,
      poster: movie.poster || '',
      video_type: movie.video_type || 'mp4',
      video_url: normalizeVideoUrl(movie.video_url),
      overview: movie.overview || '',
    });

    api.get(`/api/movies/${movie.id}`)
      .then((detail) => {
        const count = Array.isArray(detail?.episodes) ? detail.episodes.length : 0;
        setExistingEpCount(count);
        if (count > 0) setStartEpisode(count + 1);
      })
      .catch(() => {});

    setMsg(`Đang chỉnh sửa phim "${movie.title}" (ID: ${movie.id}). Sửa xong bấm "Lưu Thay Đổi"!`);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setExistingEpCount(0);
    setBulkLinksText('');
    setStartEpisode(1);
    setForm(EMPTY_FORM);
    setMsg('Đã hủy chế độ chỉnh sửa.');
  };

  const handleGenerateFromPlaylist = () => {
    const raw = ytPlaylistUrl.trim();
    if (!raw) {
      return setMsg('Dán link Playlist YouTube (có chứa list=PL...) vào ô trước đã!');
    }

    let listId = '';
    try {
      const u = new URL(raw);
      listId = u.searchParams.get('list') || '';
    } catch {
      if (/^PL[\w-]+$/i.test(raw)) listId = raw;
    }

    if (!listId) {
      return setMsg('Không tìm thấy mã danh sách phát (list=PL...) trong đường dẫn này.');
    }

    const total = Math.max(1, Math.min(200, Number(ytEpisodeCount) || 1));
    const lines = Array.from(
      { length: total },
      (_, idx) => `https://www.youtube.com/embed/videoseries?list=${listId}&index=${idx}`
    );

    setBulkVideoType('youtube');
    setStartEpisode(1);
    setBulkLinksText(lines.join('\n'));
    setForm((prev) => ({
      ...prev,
      video_type: 'youtube',
      video_url: prev.video_url || lines[0],
    }));
    setMsg(`Đã tạo sẵn ${total} tập từ Playlist YouTube! Kiểm tra lại thông tin rồi bấm lưu nhé.`);
  };

  const handleAutoFillByName = async (selectedCandidate = null) => {
    const q = nameQuery.trim();
    if (!selectedCandidate && !q) {
      return setMsg('Vui lòng nhập tên phim cần tìm (VD: Kamen Rider Decade, One-Punch Man...)');
    }

    try {
      setLoading(true);
      setMsg('Đang tìm poster, đạo diễn, diễn viên và thông tin phim...');
      const queryUrl = selectedCandidate
        ? `/api/admin/tmdb-autofill?tmdbId=${selectedCandidate.id}&mediaType=${selectedCandidate.mediaType}`
        : `/api/admin/tmdb-autofill?title=${encodeURIComponent(q)}`;

      const data = await api.get(queryUrl);
      if (data?.movie) {
        setForm((prev) => ({
          ...prev,
          title: data.movie.title || prev.title,
          year: data.movie.year || prev.year,
          country: data.movie.country || prev.country,
          genres: data.movie.genres || prev.genres,
          director: data.movie.director || prev.director,
          actors: data.movie.actors || prev.actors,
          rating: data.movie.rating || prev.rating,
          poster: data.movie.poster || prev.poster,
          video_type: data.movie.video_url ? data.movie.video_type : prev.video_type,
          video_url: data.movie.video_url || prev.video_url,
          overview: data.movie.overview || prev.overview,
        }));
        if (!selectedCandidate && Array.isArray(data.candidates)) {
          setTmdbCandidates(data.candidates);
        }
        setMsg(`Đã tự động điền thông tin phim "${data.movie.title}". Kiểm tra lại link phát rồi bấm lưu!`);
      }
    } catch (err) {
      setMsg(err.message || 'Không tự động lấy được thông tin phim');
    } finally {
      setLoading(false);
    }
  };

  const handleFetchBySlug = async () => {
    const slug = slugInput
      .trim()
      .replace(/^["']?slug["']?\s*:\s*/i, '')
      .replace(/^https?:\/\/phimapi\.com\/phim\//i, '')
      .replace(/^["',]+|["',]+$/g, '')
      .trim();

    if (!slug) return setMsg('Vui lòng nhập slug của phim');
    setSlugInput(slug);

    try {
      setLoading(true);
      setMsg('Đang lấy dữ liệu phim...');
      const res = await fetch(`https://phimapi.com/phim/${slug}`);
      const data = await res.json();
      if (!data?.status || !data?.movie) {
        throw new Error('Không tìm thấy phim với slug này');
      }

      const m = data.movie;
      const serverData = data.episodes?.[0]?.server_data || [];
      const firstEp = serverData[0] || {};
      const cleanOverview = String(m.content || '').replace(/<[^>]*>?/gm, '').trim();
      const hasM3u8 = Boolean(firstEp.link_m3u8);

      const cleanDirector = (Array.isArray(m.director) ? m.director : [])
        .map((s) => String(s || '').trim())
        .filter((s) => s && s.toLowerCase() !== 'đang cập nhật')
        .join(', ');

      const cleanActors = (Array.isArray(m.actor) ? m.actor : [])
        .map((s) => String(s || '').trim())
        .filter((s) => s && s.toLowerCase() !== 'đang cập nhật')
        .join(', ');

      setForm({
        title: m.name || '',
        year: Number(m.year) || 2026,
        country: m.country?.map((c) => c.name).join(', ') || 'Nhật Bản',
        genres: m.category?.map((c) => c.name).join(', ') || 'Hoạt Hình',
        director: cleanDirector,
        actors: cleanActors,
        rating: Number(m.tmdb?.vote_average || 8.0).toFixed(1),
        poster: normalizePosterUrl(m.poster_url || m.thumb_url),
        video_type: hasM3u8 ? 'mp4' : 'embed',
        video_url: firstEp.link_m3u8 || firstEp.link_embed || '',
        overview: cleanOverview,
      });

      const linksText = serverData
        .map((ep) => (hasM3u8 ? ep.link_m3u8 : ep.link_embed))
        .filter(Boolean)
        .join('\n');

      setBulkVideoType(hasM3u8 ? 'mp4' : 'embed');
      setStartEpisode(1);
      setBulkLinksText(linksText);
      setTmdbCandidates([]);
      setMsg(`Đã lấy xong "${m.name}" (${serverData.length} tập). Bấm lưu bên dưới để hoàn tất!`);
    } catch (err) {
      setMsg(err.message || 'Lỗi khi lấy dữ liệu từ slug');
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('posterFile', file);
    try {
      setLoading(true);
      const res = await fetch('http://localhost:5000/api/admin/upload-poster', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setForm((prev) => ({ ...prev, poster: data.url }));
      setMsg('Đã tải ảnh poster lên thành công!');
    } catch (err) {
      setMsg(err.message || 'Lỗi tải ảnh');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMsg('');

    const normalizedLines = bulkLinksText
      .split(/\r?\n/)
      .map((line) => normalizeVideoUrl(line))
      .filter(Boolean);

    const firstValidUrl = normalizeVideoUrl(form.video_url) || normalizedLines[0] || '';
    if (!firstValidUrl) {
      return setMsg('Bạn cần nhập ít nhất 1 đường dẫn phát video hoặc danh sách tập!');
    }

    const cleanForm = {
      ...form,
      director: String(form.director || '').trim(),
      actors: String(form.actors || '').trim(),
      video_url: firstValidUrl,
    };

    try {
      setLoading(true);
      let targetMovieId = editingId;

      if (editingId) {
        await api.put(`/api/admin/movies/${editingId}`, cleanForm);
      } else {
        const created = await api.post('/api/admin/movies', cleanForm);
        targetMovieId = created?.id;
      }

      if (targetMovieId && normalizedLines.length > 0) {
        await api.post(`/api/admin/movies/${targetMovieId}/episodes/bulk`, {
          video_type: bulkVideoType,
          startEpisode: Math.max(1, Number(startEpisode) || 1),
          linksText: normalizedLines.join('\n'),
        });
      }

      setMsg(
        editingId
          ? `Đã cập nhật phim "${cleanForm.title}"${normalizedLines.length > 0 ? ` và thêm ${normalizedLines.length} tập` : ''} thành công!`
          : `Đã lưu phim "${cleanForm.title}"${normalizedLines.length > 0 ? ` (${normalizedLines.length} tập)` : ''} vào MySQL thành công!`
      );

      setEditingId(null);
      setExistingEpCount(0);
      setBulkLinksText('');
      setStartEpisode(1);
      setYtPlaylistUrl('');
      setTmdbCandidates([]);
      setNameQuery('');
      setForm(EMPTY_FORM);
      loadMovies();
    } catch (err) {
      setMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id, title) => {
    if (!window.confirm(`Bạn có chắc muốn xóa phim "${title}" không?`)) return;
    await api.del(`/api/admin/movies/${id}`);
    if (editingId === id) {
      setEditingId(null);
      setExistingEpCount(0);
      setBulkLinksText('');
      setForm(EMPTY_FORM);
    }
    loadMovies();
  };

  if (!user || user.role !== 'admin') {
    return (
      <main className="page">
        <h1 className="page-title">Khu vực Quản trị</h1>
        <p>Bạn cần đăng nhập bằng tài khoản có quyền <strong>Admin</strong> để thêm phim.</p>
      </main>
    );
  }

  const parsedEpisodeCount = bulkLinksText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean).length;

  return (
    <main className="page" style={{ maxWidth: 1000, margin: '0 auto', padding: '24px' }}>
      <h1 className="page-title" style={{ marginBottom: 16 }}>Quản lý Kho Phim (MySQL)</h1>

      {msg && (
        <div style={{ padding: '10px 14px', background: '#262235', borderLeft: '4px solid #e11d48', marginBottom: 16 }}>
          {msg}
        </div>
      )}

      {/* Khung 1: Nhập Tên Phim -> Tự động chèn Poster & điền thông tin (TMDB) */}
      <div style={{ background: '#181522', padding: 16, borderRadius: 12, marginBottom: 14, border: '1px solid #2e2942' }}>
        <div style={{ fontSize: 13, color: '#fbbf24', marginBottom: 8, fontWeight: 600 }}>
          Cách 1: Nhập tên phim để tự động chèn Poster & điền toàn bộ thông tin
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <input
            placeholder="Nhập tên phim (VD: Kamen Rider Decade, One-Punch Man...)"
            value={nameQuery}
            onChange={(e) => setNameQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAutoFillByName()}
            style={{ flex: 1, padding: 10, borderRadius: 6 }}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => handleAutoFillByName()}
            disabled={loading}
          >
            {loading ? 'Đang tìm...' : 'Tự động điền'}
          </button>
        </div>

        {tmdbCandidates.length > 1 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
            <span style={{ fontSize: 12, color: '#aaa', alignSelf: 'center' }}>Chọn phiên bản khác:</span>
            {tmdbCandidates.map((c) => (
              <button
                key={`${c.mediaType}-${c.id}`}
                type="button"
                onClick={() => handleAutoFillByName(c)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 10px',
                  borderRadius: 6,
                  background: '#262235',
                  color: '#fff',
                  border: '1px solid #3f3856',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                {c.poster && <img src={c.poster} alt="" style={{ width: 18, height: 26, objectFit: 'cover', borderRadius: 2 }} />}
                <span>{c.title} {c.year ? `(${c.year})` : ''}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Khung 2: Lấy tự động bằng Slug */}
      <div style={{ display: 'flex', gap: 10, background: '#181522', padding: 16, borderRadius: 12, marginBottom: 20 }}>
        <input
          placeholder="Hoặc nhập slug phim (VD: bay-vien-ngoc-rong-z-broly-sieu-saiyan-huyen-thoai)"
          value={slugInput}
          onChange={(e) => setSlugInput(e.target.value)}
          style={{ flex: 1, padding: 10, borderRadius: 6 }}
        />
        <button type="button" className="btn btn-ghost" onClick={handleFetchBySlug} disabled={loading}>
          {loading ? 'Đang tải...' : 'Lấy từ Slug'}
        </button>
      </div>

      {/* Form kiểm tra & lưu / cập nhật vào MySQL */}
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 240px',
          gap: 24,
          background: '#181522',
          padding: 20,
          borderRadius: 12,
          border: editingId ? '1px solid var(--gold)' : '1px solid transparent',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {editingId && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--gold)', fontSize: 13, fontWeight: 600 }}>
              <span>Chế độ chỉnh sửa phim ID #{editingId}</span>
              <button type="button" className="btn btn-ghost" style={{ padding: '4px 12px', fontSize: 12 }} onClick={handleCancelEdit}>
                Hủy sửa
              </button>
            </div>
          )}

          <input
            required
            placeholder="Tên phim"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            style={{ padding: 10, borderRadius: 6 }}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <input
              type="number"
              placeholder="Năm phát hành"
              value={form.year}
              onChange={(e) => setForm({ ...form, year: e.target.value })}
              style={{ padding: 10, borderRadius: 6 }}
            />
            <input
              placeholder="Quốc gia"
              value={form.country}
              onChange={(e) => setForm({ ...form, country: e.target.value })}
              style={{ padding: 10, borderRadius: 6 }}
            />
            <input
              type="number"
              step="0.1"
              placeholder="Điểm IMDb"
              value={form.rating}
              onChange={(e) => setForm({ ...form, rating: e.target.value })}
              style={{ padding: 10, borderRadius: 6 }}
            />
          </div>

          <input
            placeholder="Thể loại (cách nhau bởi dấu phẩy)"
            value={form.genres}
            onChange={(e) => setForm({ ...form, genres: e.target.value })}
            style={{ padding: 10, borderRadius: 6 }}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input
              placeholder="Đạo diễn / Tác giả"
              value={form.director}
              onChange={(e) => setForm({ ...form, director: e.target.value })}
              style={{ padding: 10, borderRadius: 6 }}
            />
            <input
              placeholder="Diễn viên chính"
              value={form.actors}
              onChange={(e) => setForm({ ...form, actors: e.target.value })}
              style={{ padding: 10, borderRadius: 6 }}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              required
              placeholder="Link ảnh Poster..."
              value={form.poster}
              onChange={(e) => setForm({ ...form, poster: e.target.value })}
              style={{ flex: 1, padding: 10, borderRadius: 6 }}
            />
            <label className="btn btn-ghost" style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}>
              Chọn ảnh từ máy
              <input type="file" accept="image/*" hidden onChange={handleFileUpload} />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '180px 1fr', gap: 10 }}>
            <select
              value={form.video_type}
              onChange={(e) => setForm({ ...form, video_type: e.target.value })}
              style={{ padding: 10, borderRadius: 6 }}
            >
              <option value="mp4">Luồng trực tiếp (M3U8/MP4)</option>
              <option value="embed">Link Embed Iframe</option>
              <option value="youtube">Nguồn YouTube</option>
              <option value="redirect">Link chuyển hướng</option>
            </select>
            <input
              placeholder="Đường dẫn phát mặc định (Tập 1)..."
              value={form.video_url}
              onChange={(e) => setForm({ ...form, video_url: e.target.value })}
              style={{ padding: 10, borderRadius: 6 }}
            />
          </div>

          <div style={{ background: '#110f19', border: '1px solid #2e2942', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
              <strong style={{ color: '#fbbf24' }}>
                Danh sách nhiều tập ({parsedEpisodeCount} tập sắp lưu{editingId && existingEpCount > 0 ? ` • đang có ${existingEpCount} tập` : ''})
              </strong>
              {parsedEpisodeCount > 0 && (
                <button
                  type="button"
                  onClick={() => setBulkLinksText('')}
                  style={{ background: 'none', border: 0, color: '#f43f5e', fontSize: 12 }}
                >
                  Xóa danh sách
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                placeholder="Dán link Playlist YouTube (VD: ...&list=PLdew0gE2Iou4coeyefbESsA2QgKBylq9B)"
                value={ytPlaylistUrl}
                onChange={(e) => setYtPlaylistUrl(e.target.value)}
                style={{ flex: 1, minWidth: 220, padding: '8px 10px', borderRadius: 6, fontSize: 13 }}
              />
              <input
                type="number"
                min={1}
                max={200}
                value={ytEpisodeCount}
                onChange={(e) => setYtEpisodeCount(e.target.value)}
                title="Số lượng tập"
                style={{ width: 68, padding: '8px 10px', borderRadius: 6, fontSize: 13 }}
              />
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: '8px 12px', fontSize: 13, borderColor: 'var(--gold)', color: 'var(--gold)' }}
                onClick={handleGenerateFromPlaylist}
              >
                Tạo {ytEpisodeCount || 31} tập
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 8 }}>
              <select
                value={bulkVideoType}
                onChange={(e) => setBulkVideoType(e.target.value)}
                style={{ padding: '8px 10px', borderRadius: 6, fontSize: 13 }}
              >
                <option value="youtube">Loại tập: Nguồn YouTube</option>
                <option value="embed">Loại tập: Embed Iframe</option>
                <option value="mp4">Loại tập: M3U8 / MP4</option>
              </select>
              <input
                type="number"
                min={1}
                value={startEpisode}
                onChange={(e) => setStartEpisode(e.target.value)}
                placeholder="Từ tập số"
                title="Bắt đầu đánh số từ tập"
                style={{ padding: '8px 10px', borderRadius: 6, fontSize: 13 }}
              />
            </div>

            <textarea
              rows={4}
              placeholder="Hoặc dán mỗi dòng 1 link video (Tập 1, Tập 2, Tập 3...)"
              value={bulkLinksText}
              onChange={(e) => setBulkLinksText(e.target.value)}
              style={{ padding: 10, borderRadius: 6, fontSize: 12, fontFamily: 'monospace' }}
            />
          </div>

          <textarea
            rows={3}
            placeholder="Mô tả nội dung phim..."
            value={form.overview}
            onChange={(e) => setForm({ ...form, overview: e.target.value })}
            style={{ padding: 10, borderRadius: 6 }}
          />

          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-primary" type="submit" disabled={loading} style={{ flex: 1 }}>
              {loading ? 'Đang xử lý...' : editingId ? 'Lưu Thay Đổi' : '+ Lưu Phim Vào MySQL'}
            </button>
            {editingId && (
              <button type="button" className="btn btn-ghost" onClick={handleCancelEdit} disabled={loading}>
                Hủy
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', border: '1px dashed #444', borderRadius: 8, padding: 10 }}>
          {form.poster ? (
            <img src={form.poster} alt="Preview" style={{ width: '100%', height: 300, objectFit: 'cover', borderRadius: 6 }} />
          ) : (
            <span style={{ color: '#888', fontSize: 13, textAlign: 'center' }}>Xem trước ảnh Poster</span>
          )}
        </div>
      </form>

      <h2 style={{ marginTop: 32, marginBottom: 12 }}>Danh sách phim trong MySQL ({movies.length})</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {movies.map((m) => (
          <div
            key={m.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              background: '#181522',
              padding: 10,
              borderRadius: 8,
              border: editingId === m.id ? '1px solid var(--gold)' : '1px solid transparent',
            }}
          >
            <img src={m.poster} alt={m.title} style={{ width: 48, height: 68, objectFit: 'cover', borderRadius: 4 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>{m.title}</strong> ({m.year}) — <span style={{ color: '#aaa' }}>{m.genres.join(', ')}</span>
              {(m.director || m.actors) && (
                <div style={{ fontSize: 12, color: '#d4d4d8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {m.director ? `Đạo diễn: ${m.director}` : ''}
                  {m.director && m.actors ? ' | ' : ''}
                  {m.actors ? `Diễn viên: ${m.actors}` : ''}
                </div>
              )}
              <div style={{ fontSize: 12, color: '#888', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Nguồn: {m.video_type.toUpperCase()} | {m.video_url}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: 'var(--gold)', borderColor: 'rgba(242, 182, 50, 0.4)' }}
                onClick={() => handleStartEdit(m)}
              >
                Sửa
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: '#f43f5e' }}
                onClick={() => handleDelete(m.id, m.title)}
              >
                Xóa
              </button>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}