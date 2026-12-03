import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function AuthBackdrop({ bgImage = '' }) {
  const [posters, setPosters] = useState([]);

  useEffect(() => {
    if (bgImage) return;
    api.get('/api/movies')
      .then((data) => {
        const urls = (data?.items || []).map((m) => m.poster).filter(Boolean);
        if (urls.length > 0) {
          // Nhân bản danh sách để lấp kín toàn bộ màn hình dù kho phim mới có vài bộ
          const repeated = [];
          while (repeated.length < 24) repeated.push(...urls);
          setPosters(repeated.slice(0, 24));
        }
      })
      .catch(() => setPosters([]));
  }, [bgImage]);

  return (
    <div className="auth-backdrop" aria-hidden="true">
      {bgImage ? (
        <div
          className="auth-single-bg"
          style={{ backgroundImage: `url(${bgImage})` }}
        />
      ) : posters.length > 0 ? (
        <div className="auth-poster-wall">
          {posters.map((src, i) => (
            <img key={i} src={src} alt="" loading="lazy" />
          ))}
        </div>
      ) : null}
      <div className="auth-vignette" />
    </div>
  );
}