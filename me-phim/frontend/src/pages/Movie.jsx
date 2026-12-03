import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function Movie() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [movie, setMovie] = useState(null);
  const [similar, setSimilar] = useState([]);
  const [hoverStar, setHoverStar] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    Promise.all([
      api.get(`/api/movies/${id}`),
      api.get(`/api/movies/${id}/similar`).catch(() => []),
    ])
      .then(([movieData, simData]) => {
        setMovie(movieData);
        setSimilar(Array.isArray(simData) ? simData : []);
      })
      .catch((err) => setError(err.message || 'Không tìm thấy phim'))
      .finally(() => setLoading(false));
  }, [id, user]);

  const handleToggleFavorite = async () => {
    if (!user) return navigate('/login');
    try {
      if (movie.isFavorite) {
        await api.del(`/api/me/favorites/${movie.id}`);
        setMovie((prev) => ({ ...prev, isFavorite: false }));
      } else {
        await api.put(`/api/me/favorites/${movie.id}`, {});
        setMovie((prev) => ({ ...prev, isFavorite: true }));
      }
    } catch (err) {
      alert(err.message || 'Không thể cập nhật tủ phim');
    }
  };

  const handleRate = async (stars) => {
    if (!user) return navigate('/login');
    try {
      await api.put(`/api/me/ratings/${movie.id}`, { stars });
      setMovie((prev) => ({ ...prev, myRating: stars }));
    } catch (err) {
      alert(err.message || 'Không thể gửi đánh giá');
    }
  };

  if (loading) {
    return (
      <main className="page" style={{ maxWidth: 1050, margin: '0 auto', padding: 24 }}>
        <p style={{ color: '#a1a1aa' }}>Đang tải thông tin phim...</p>
      </main>
    );
  }

  if (error || !movie) {
    return (
      <main className="page" style={{ maxWidth: 1050, margin: '0 auto', padding: 24 }}>
        <p style={{ color: '#f43f5e', marginBottom: 16 }}>{error || 'Phim không tồn tại'}</p>
        <Link to="/" className="btn btn-ghost">← Về trang chủ</Link>
      </main>
    );
  }

  const genres = Array.isArray(movie.genres) ? movie.genres : [];
  const episodes = Array.isArray(movie.episodes) ? movie.episodes : [];

  return (
    <main className="page" style={{ maxWidth: 1050, margin: '0 auto', padding: '24px' }}>
      <div style={{ marginBottom: 16 }}>
        <Link to="/" style={{ color: '#a1a1aa', textDecoration: 'none', fontSize: 14 }}>
          ← Quay lại danh sách phim
        </Link>
      </div>

      {/* Khung thông tin chi tiết phim */}
      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: 28,
          background: '#181522',
          padding: 24,
          borderRadius: 16,
          border: '1px solid #2b263b',
        }}
      >
        <div style={{ maxWidth: 260, width: '100%', margin: '0 auto' }}>
          <img
            src={movie.poster}
            alt={movie.title}
            style={{
              width: '100%',
              aspectRatio: '2 / 3',
              objectFit: 'cover',
              borderRadius: 12,
              display: 'block',
              background: '#0f0d15',
            }}
          />
        </div>

        <div style={{ gridColumn: 'span 2', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h1 style={{ margin: 0, fontSize: 28, lineHeight: 1.25 }}>{movie.title}</h1>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 14, color: '#d4d4d8' }}>
            <span>Năm: <strong>{movie.year}</strong></span>
            <span>•</span>
            <span>Quốc gia: <strong>{movie.country || movie.origin || 'Quốc tế'}</strong></span>
            <span>•</span>
            <span>
              Điểm: <strong style={{ color: '#fbbf24' }}>★ {movie.rating}</strong>
            </span>
            <span>•</span>
            <span>Lượt xem: <strong>{movie.views ?? 0}</strong></span>
          </div>

          {genres.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {genres.map((g) => (
                <span
                  key={g}
                  style={{
                    background: '#2a2638',
                    color: '#e4e4e7',
                    padding: '4px 12px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                >
                  {g}
                </span>
              ))}
            </div>
          )}

          {/* Thông tin Đạo diễn & Diễn viên */}
          <div
            style={{
              background: '#12101a',
              border: '1px solid #2a253a',
              borderRadius: 10,
              padding: '10px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 14,
            }}
          >
            <div>
              <span style={{ color: '#a1a1aa' }}>Đạo diễn / Tác giả: </span>
              <strong style={{ color: '#fff' }}>
                {movie.director ? movie.director : 'Đang cập nhật'}
              </strong>
            </div>
            <div>
              <span style={{ color: '#a1a1aa' }}>Diễn viên: </span>
              <span style={{ color: '#e4e4e7' }}>
                {movie.actors ? movie.actors : 'Đang cập nhật'}
              </span>
            </div>
          </div>

          <p style={{ margin: 0, color: '#d4d4d8', lineHeight: 1.65, fontSize: 14 }}>
            {movie.overview || 'Chưa có mô tả nội dung cho bộ phim này.'}
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 4 }}>
            <Link to={`/watch/${movie.id}`} className="btn btn-primary">
              ► Xem phim ngay
            </Link>
            <button type="button" className="btn btn-ghost" onClick={handleToggleFavorite}>
              {movie.isFavorite ? '♥ Đã lưu trong tủ phim' : '♡ Thêm vào tủ phim'}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, fontSize: 14, color: '#a1a1aa' }}>
            <span>Đánh giá của bạn:</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {[1, 2, 3, 4, 5].map((star) => {
                const active = (hoverStar || movie.myRating || 0) >= star;
                return (
                  <button
                    key={star}
                    type="button"
                    onMouseEnter={() => setHoverStar(star)}
                    onMouseLeave={() => setHoverStar(0)}
                    onClick={() => handleRate(star)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontSize: 20,
                      cursor: 'pointer',
                      color: active ? '#fbbf24' : '#3f3b4d',
                    }}
                  >
                    ★
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Danh sách tập nếu là phim bộ */}
      {episodes.length > 0 && (
        <section style={{ marginTop: 22, background: '#181522', padding: 20, borderRadius: 14 }}>
          <h3 style={{ marginTop: 0, marginBottom: 12, fontSize: 16 }}>
            Danh sách tập ({episodes.length} tập)
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(60px, 1fr))', gap: 8 }}>
            {episodes.map((ep) => (
              <Link
                key={ep.id}
                to={`/watch/${movie.id}?ep=${ep.id}`}
                style={{
                  textAlign: 'center',
                  padding: '9px 0',
                  borderRadius: 6,
                  background: '#2a2638',
                  color: '#fff',
                  textDecoration: 'none',
                  fontWeight: 600,
                  fontSize: 13,
                }}
              >
                {String(ep.episode_number || 1).padStart(2, '0')}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Phim tương tự */}
      {similar.length > 0 && (
        <section style={{ marginTop: 28 }}>
          <h3 style={{ marginBottom: 14, fontSize: 18 }}>Có thể bạn cũng muốn xem</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 14 }}>
            {similar.map((item) => (
              <Link
                key={item.id}
                to={`/movie/${item.id}`}
                style={{
                  background: '#181522',
                  borderRadius: 10,
                  overflow: 'hidden',
                  textDecoration: 'none',
                  color: '#fff',
                }}
              >
                <img
                  src={item.poster}
                  alt={item.title}
                  style={{ width: '100%', aspectRatio: '2 / 3', objectFit: 'cover', display: 'block' }}
                />
                <div style={{ padding: 10 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.title}
                  </div>
                  <div style={{ fontSize: 12, color: '#a1a1aa', marginTop: 4 }}>
                    {item.year} • ★ {item.rating}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}