import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { MovieCard } from '../components/Movies.jsx';

export default function Library() {
  const { user, ready } = useAuth();
  const [tab, setTab] = useState('favorites');
  const [lists, setLists] = useState({});

  useEffect(() => {
    if (!user) return;
    const normalize = (arr) =>
      Array.isArray(arr) ? arr.map((m) => ({ ...m, rating: Number(m.rating || 0) })) : [];

    Promise.all([api.get('/api/me/favorites'), api.get('/api/me/history')])
      .then(([favorites, history]) =>
        setLists({
          favorites: normalize(favorites),
          history: normalize(history),
        })
      )
      .catch(() => setLists({ favorites: [], history: [] }));
  }, [user?.id]);

  if (!ready) return null;
  if (!user) return <Navigate to="/login" state={{ from: '/library' }} replace />;
  const items = lists[tab];

  return (
    <main className="page">
      <h1 className="page-title">Tủ phim của {user.name}</h1>
      <div className="chips" role="tablist" style={{ marginBottom: 20 }}>
        <button role="tab" aria-selected={tab === 'favorites'} className={tab === 'favorites' ? 'on' : ''} onClick={() => setTab('favorites')}>Yêu thích</button>
        <button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>Lịch sử xem</button>
      </div>
      {!items && <p className="muted">Đang tải…</p>}
      {items && !items.length && <p className="muted">{tab === 'favorites' ? 'Bạn chưa yêu thích phim nào.' : 'Bạn chưa xem phim nào.'}</p>}
      {items && items.length > 0 && <div className="grid">{items.map((m) => <MovieCard key={m.id} movie={m} />)}</div>}
    </main>
  );
}