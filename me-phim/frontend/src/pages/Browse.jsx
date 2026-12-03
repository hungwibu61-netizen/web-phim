import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';

export default function Browse() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [movies, setMovies] = useState([]);
  const [genres, setGenres] = useState([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);

  const boxRef = useRef(null);
  const isTypingRef = useRef(false);

  const q = searchParams.get('q') || '';
  const genre = searchParams.get('genre') || '';
  const sort = searchParams.get('sort') || 'newest';

  const [keywordInput, setKeywordInput] = useState(q);

  useEffect(() => {
    setKeywordInput(q);
  }, [q]);

  // Lấy danh sách thể loại hiện có trong MySQL
  useEffect(() => {
    api.get('/api/meta')
      .then((data) => setGenres(Array.isArray(data?.genres) ? data.genres : []))
      .catch(() => setGenres([]));
  }, []);

  const updateFilter = (key, value, replace = false) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace });
  };

  // Tự động cập nhật từ khóa sau khi ngừng gõ 220ms
  useEffect(() => {
    const trimmed = keywordInput.trim();
    if (trimmed === q) return;

    const timer = setTimeout(() => {
      updateFilter('q', trimmed, true);
    }, trimmed ? 220 : 0);

    return () => clearTimeout(timer);
  }, [keywordInput]);

  // Tải danh sách phim theo bộ lọc (giữ nguyên lưới phim cũ để không làm nhảy trang)
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (genre) params.set('genre', genre);
    if (sort && sort !== 'newest') params.set('sort', sort);

    setFetching(true);
    api.get(`/api/movies?${params.toString()}`)
      .then((data) => {
        if (cancelled) return;
        const items = Array.isArray(data?.items) ? data.items : [];
        setMovies(items);
        if (isTypingRef.current && q.trim()) {
          setShowDropdown(true);
        }
      })
      .catch(() => {
        if (!cancelled) setMovies([]);
      })
      .finally(() => {
        if (!cancelled) {
          setFetching(false);
          setInitialLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [q, genre, sort]);

  // Đóng bảng gợi ý khi bấm ra ngoài
  useEffect(() => {
    const handleOutside = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) {
        setShowDropdown(false);
        isTypingRef.current = false;
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    isTypingRef.current = false;
    setShowDropdown(false);
    updateFilter('q', keywordInput.trim());
  };

  const resetFilters = () => {
    isTypingRef.current = false;
    setShowDropdown(false);
    setKeywordInput('');
    setSearchParams({});
  };

  // Ưu tiên phim khớp tên lên đầu bảng gợi ý
  const kw = keywordInput.trim().toLowerCase();
  const suggestions = kw
    ? [
        ...movies.filter((m) => (m.title || '').toLowerCase().includes(kw)),
        ...movies.filter((m) => !(m.title || '').toLowerCase().includes(kw)),
      ].slice(0, 6)
    : [];

  return (
    <main className="page">
      {(q || genre || sort !== 'newest') && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', marginBottom: 16 }}>
          <button type="button" className="btn btn-ghost" onClick={resetFilters}>
            Xóa bộ lọc
          </button>
        </div>
      )}

      {/* Thanh tìm kiếm & bộ lọc */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 12,
          background: 'var(--surface)',
          border: '1px solid var(--line)',
          padding: 16,
          borderRadius: 12,
          marginBottom: 24,
        }}
      >
        <form onSubmit={handleSearchSubmit} style={{ display: 'flex', gridColumn: 'span 2' }}>
          <div ref={boxRef} style={{ position: 'relative', flex: 1 }}>
            <input
              value={keywordInput}
              onFocus={() => {
                if (keywordInput.trim()) setShowDropdown(true);
              }}
              onChange={(e) => {
                const val = e.target.value;
                isTypingRef.current = Boolean(val.trim());
                setKeywordInput(val);
                if (!val.trim()) setShowDropdown(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setShowDropdown(false);
                  isTypingRef.current = false;
                }
              }}
              placeholder="Nhập tên phim cần tìm..."
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: 8,
                border: '1px solid var(--line)',
                background: 'var(--bg)',
              }}
            />

            {showDropdown && keywordInput.trim() && (
              <div className="search-dropdown">
                {fetching && suggestions.length === 0 ? (
                  <div className="search-empty">Đang tìm phim...</div>
                ) : suggestions.length > 0 ? (
                  suggestions.map((m) => (
                    <Link
                      key={m.id}
                      to={`/movie/${m.id}`}
                      className="search-item"
                      onClick={() => {
                        setShowDropdown(false);
                        isTypingRef.current = false;
                      }}
                    >
                      {m.poster ? (
                        <img src={m.poster} alt={m.title} />
                      ) : (
                        <span className="search-thumb-fallback">{m.title?.slice(0, 1)}</span>
                      )}
                      <div className="search-item-info">
                        <strong>{m.title}</strong>
                        <small>
                          {m.year} • ★ {Number(m.rating || 0).toFixed(1)}
                        </small>
                      </div>
                    </Link>
                  ))
                ) : (
                  <div className="search-empty">
                    Không tìm thấy phim nào khớp với "{keywordInput.trim()}"
                  </div>
                )}
              </div>
            )}
          </div>
        </form>

        <select
          value={genre}
          onChange={(e) => updateFilter('genre', e.target.value)}
          style={{
            padding: '10px 12px',
            borderRadius: 8,
            border: '1px solid var(--line)',
            background: 'var(--bg)',
          }}
        >
          <option value="">Tất cả thể loại</option>
          {genres.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>

        <select
          value={sort}
          onChange={(e) => updateFilter('sort', e.target.value)}
          style={{
            padding: '10px 12px',
            borderRadius: 8,
            border: '1px solid var(--line)',
            background: 'var(--bg)',
          }}
        >
          <option value="newest">Mới cập nhật</option>
          <option value="year">Năm phát hành</option>
          <option value="rating">Điểm đánh giá cao</option>
          <option value="title">Tên phim (A - Z)</option>
        </select>
      </div>

      {/* Danh sách kết quả */}
      {initialLoading ? (
        <p className="muted">Đang tải kho phim...</p>
      ) : movies.length === 0 ? (
        <div
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            padding: 36,
            borderRadius: 12,
            textAlign: 'center',
          }}
        >
          <p className="muted" style={{ marginBottom: 16 }}>Không có bộ phim nào khớp với điều kiện tìm kiếm.</p>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
            gap: '24px 18px',
            opacity: fetching ? 0.55 : 1,
            transition: 'opacity 0.15s ease',
          }}
        >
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
      )}
    </main>
  );
}