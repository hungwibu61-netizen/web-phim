import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

// Bốc ngẫu nhiên danh sách phim nổi bật mỗi lần vào trang
function pickRandomMovies(list, count = 6) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, count);
}

export default function Home() {
  const { user } = useAuth();
  const [movies, setMovies] = useState([]);
  const [featured, setFeatured] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeIdx, setActiveIdx] = useState(0);
  const [prevIdx, setPrevIdx] = useState(null);
  const [paused, setPaused] = useState(false);
  const [favIds, setFavIds] = useState(() => new Set());

  useEffect(() => {
    // Chỉ tải 12 phim mới nhất cho Trang chủ để tối ưu tốc độ tải trang
    api.get('/api/movies?limit=12')
      .then((data) => {
        const items = (data.items || []).slice(0, 12);
        setMovies(items);
        setFeatured(pickRandomMovies(items, 6));
        setActiveIdx(0);
        setPrevIdx(null);
      })
      .catch(() => {
        setMovies([]);
        setFeatured([]);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) {
      setFavIds(new Set());
      return;
    }
    api.get('/api/me/favorites')
      .then((list) => setFavIds(new Set((Array.isArray(list) ? list : []).map((m) => m.id))))
      .catch(() => setFavIds(new Set()));
  }, [user?.id]);

  const changeSlide = (next) => {
    setActiveIdx((curr) => {
      const target = typeof next === 'function' ? next(curr) : next;
      if (target !== curr) setPrevIdx(curr);
      return target;
    });
  };

  const activeMovie = featured[activeIdx] || featured[0] || null;
  const prevMovie = prevIdx !== null && prevIdx !== activeIdx ? featured[prevIdx] : null;

  // Tự động chuyển slide mỗi 4.5 giây (chỉ tạm dừng khi rê chuột vào nút điều khiển hoặc thumbnail)
  useEffect(() => {
    if (featured.length <= 1 || paused) return;
    const timer = setInterval(() => {
      changeSlide((prev) => (prev + 1) % featured.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [featured.length, paused]);

  const toggleHeroFavorite = async (movieId) => {
    if (!user) return alert('Bạn cần đăng nhập để lưu phim vào Tủ phim!');
    const isFav = favIds.has(movieId);
    try {
      if (isFav) {
        await api.del(`/api/me/favorites/${movieId}`);
        setFavIds((prev) => {
          const next = new Set(prev);
          next.delete(movieId);
          return next;
        });
      } else {
        await api.put(`/api/me/favorites/${movieId}`);
        setFavIds((prev) => new Set(prev).add(movieId));
      }
    } catch (err) {
      alert(err.message || 'Không cập nhật được tủ phim.');
    }
  };

  if (loading) {
    return (
      <main className="page">
        <p className="muted">Đang tải danh sách phim...</p>
      </main>
    );
  }

  if (movies.length === 0) {
    return (
      <main className="page">
        <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', padding: 32, borderRadius: 12, textAlign: 'center' }}>
          <p style={{ marginBottom: 16 }}>Chưa có bộ phim nào trong cơ sở dữ liệu.</p>
          <Link className="btn btn-primary" to="/admin">+ Vào trang Quản trị để thêm phim</Link>
        </div>
      </main>
    );
  }

  const isHeroFav = activeMovie ? favIds.has(activeMovie.id) : false;

  return (
    <>
      {/* ---------- HERO BANNER CROSSFADE & KEN BURNS ---------- */}
      {activeMovie && (
        <section className="hero-showcase">
          {/* Lớp ảnh cũ mờ dần phía dưới */}
          {prevMovie?.poster && (
            <>
              <div
                key={`blur-out-${prevMovie.id}-${activeMovie.id}`}
                className="hero-bg-blur is-exiting"
                style={{ backgroundImage: `url(${prevMovie.poster})` }}
                aria-hidden="true"
              />
              <div
                key={`art-out-${prevMovie.id}-${activeMovie.id}`}
                className="hero-art-layer is-exiting"
                aria-hidden="true"
              >
                <img className="hero-bg-art" src={prevMovie.poster} alt="" />
              </div>
            </>
          )}

          {/* Lớp ảnh mới hiện dần + zoom chậm */}
          {activeMovie.poster && (
            <>
              <div
                key={`blur-in-${activeMovie.id}`}
                className="hero-bg-blur is-entering"
                style={{ backgroundImage: `url(${activeMovie.poster})` }}
                aria-hidden="true"
              />
              <div
                key={`art-in-${activeMovie.id}`}
                className="hero-art-layer is-entering"
                aria-hidden="true"
              >
                <img className="hero-bg-art" src={activeMovie.poster} alt="" />
              </div>
            </>
          )}

          <div className="hero-vignette" aria-hidden="true" />

          <div className="hero-inner">
            <div className="hero-content">
              <div key={activeMovie.id} className="hero-text-group">
                <h1 className="hero-title hero-stagger-1">{activeMovie.title}</h1>
                <p className="hero-sub hero-stagger-2">
                  {activeMovie.country || 'Quốc tế'} • Gợi ý ngẫu nhiên trên Mê Phim
                </p>

                <div className="hero-stagger-3">
                  <div className="hero-badges">
                    <span className="badge-gold">FHD</span>
                    <span className="badge-outline">★ {Number(activeMovie.rating || 0).toFixed(1)}</span>
                    <span className="badge-outline">{activeMovie.year}</span>
                    {activeMovie.country && <span className="badge-outline">{activeMovie.country}</span>}
                  </div>

                  {activeMovie.genres?.length > 0 && (
                    <div className="hero-genres">
                      {activeMovie.genres.map((g) => (
                        <Link key={g} to={`/browse?genre=${encodeURIComponent(g)}`}>
                          {g}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                <p className="hero-desc hero-stagger-4">
                  {activeMovie.overview || 'Khám phá ngay bộ phim đặc sắc đang có mặt trong kho lưu trữ chất lượng cao của Mê Phim.'}
                </p>
              </div>

              {/* Chỉ tạm dừng auto-slide khi rê chuột vào vùng nút bấm hoặc thumbnail này */}
              <div
                className="hero-bottom"
                onMouseEnter={() => setPaused(true)}
                onMouseLeave={() => setPaused(false)}
              >
                <div className="hero-controls">
                  <Link
                    to={`/watch/${activeMovie.id}`}
                    className="hero-play-btn"
                    title="Xem phim ngay"
                    aria-label={`Xem ${activeMovie.title}`}
                  >
                    ▶
                  </Link>

                  <div className="hero-pill-actions">
                    <button
                      type="button"
                      className={isHeroFav ? 'active' : ''}
                      onClick={() => toggleHeroFavorite(activeMovie.id)}
                      title={isHeroFav ? 'Bỏ yêu thích' : 'Thêm vào tủ phim'}
                      aria-label="Yêu thích"
                    >
                      ♥
                    </button>
                    <Link
                      to={`/movie/${activeMovie.id}`}
                      title="Chi tiết phim"
                      aria-label="Chi tiết phim"
                    >
                      ⓘ
                    </Link>
                  </div>
                </div>

                {featured.length > 1 && (
                  <div className="hero-thumbs" role="tablist" aria-label="Phim nổi bật">
                    {featured.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={idx === activeIdx}
                        className={`hero-thumb ${idx === activeIdx ? 'on' : ''}`}
                        onClick={() => changeSlide(idx)}
                        title={item.title}
                      >
                        {item.poster ? (
                          <img src={item.poster} alt={item.title} />
                        ) : (
                          <span>{item.title?.slice(0, 1)}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ---------- DANH SÁCH PHIM MỚI CẬP NHẬT (GIỚI HẠN 12 PHIM) ---------- */}
      <main className="page">
        <section style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <div>
            <h2 className="page-title" style={{ marginBottom: 0, fontSize: '1.5rem' }}>Phim Mới Cập Nhật</h2>
          </div>
          <Link className="btn btn-primary" to="/browse">Xem tất cả phim</Link>
        </section>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: '24px 18px' }}>
          {movies.map((m) => (
            <Link key={m.id} to={`/movie/${m.id}`} className="mcard">
              <span className="pwrap">
                {m.poster ? (
                  <img className="poster" src={m.poster} alt={m.title} />
                ) : (
                  <span className="poster" style={{ background: 'var(--surface-2)' }}>
                    <b>{m.title?.slice(0, 1)}</b>
                  </span>
                )}
              </span>
              <span
                className="mcard-title"
                style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
              >
                {m.title}
              </span>
              <small>
                {m.year} • ★ {Number(m.rating || 0).toFixed(1)}
              </small>
            </Link>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 32 }}>
          <Link className="btn btn-ghost" to="/browse">
            Khám phá toàn bộ Kho phim →
          </Link>
        </div>
      </main>
    </>
  );
}