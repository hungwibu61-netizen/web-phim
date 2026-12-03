import { Link } from 'react-router-dom';

const hue = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;

// Ảnh bìa: dùng movie.poster nếu CSDL có, không thì tạo nền màu từ tên phim
export function Poster({ movie, className = '' }) {
  if (movie.poster) return <img className={`poster ${className}`} src={movie.poster} alt="" />;
  const h = hue(movie.title);
  return (
    <span className={`poster ${className}`} style={{ background: `linear-gradient(160deg, hsl(${h} 50% 34%), hsl(${(h + 45) % 360} 55% 15%))` }} aria-hidden="true">
      <b>{movie.title.replace(/^(the|a) /i, '').slice(0, 1)}</b>
    </span>
  );
}

export function MovieCard({ movie }) {
  const pct = movie.duration > 0 ? Math.min(100, (100 * movie.progress) / movie.duration) : 0;
  return (
    <Link to={`/movie/${movie.id}`} className="mcard">
      <span className="pwrap">
        <Poster movie={movie} />
        {pct > 0 && <i className="bar"><b style={{ width: `${pct}%` }} /></i>}
      </span>
      <span className="mcard-title">{movie.title}</span>
      <small>{movie.year} • ★ {movie.rating.toFixed(1)}</small>
    </Link>
  );
}

export function Row({ title, hint, movies }) {
  if (!movies?.length) return null;
  return (
    <section className="row">
      <h2>{title}</h2>
      {hint && <p className="hint">{hint}</p>}
      <div className="row-scroll">{movies.map((m) => <MovieCard key={m.id} movie={m} />)}</div>
    </section>
  );
}

export function Stars({ value, onRate }) {
  return (
    <div className="stars" role="group" aria-label="Chấm sao">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} className={n <= value ? 'on' : ''} onClick={() => onRate(n)} aria-label={`${n} sao`} aria-pressed={n === value}>★</button>
      ))}
    </div>
  );
}
