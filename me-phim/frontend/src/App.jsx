import { useEffect, useRef, useState } from 'react';
import { BrowserRouter, Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { AuthProvider, useAuth } from './auth.jsx';
import Home from './pages/Home.jsx';
import Browse from './pages/Browse.jsx';
import Movie from './pages/Movie.jsx';
import Watch from './pages/Watch.jsx';
import Library from './pages/Library.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Admin from './pages/Admin.jsx';
import AiMovieSearch from './components/AiMovieSearch.jsx';

function HeaderSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    const keyword = q.trim();
    if (!keyword) {
      setResults([]);
      setOpen(false);
      return;
    }

    const timer = setTimeout(() => {
      setLoading(true);
      api.get(`/api/movies?q=${encodeURIComponent(keyword)}`)
        .then((data) => {
          const kw = keyword.toLowerCase();
          const raw = Array.isArray(data?.items) ? data.items : [];
          // Ưu tiên phim có tên khớp từ khóa lên đầu danh sách gợi ý
          const titleMatches = raw.filter((m) => (m.title || '').toLowerCase().includes(kw));
          const otherMatches = raw.filter((m) => !(m.title || '').toLowerCase().includes(kw));
          setResults([...titleMatches, ...otherMatches].slice(0, 6));
          setOpen(true);
        })
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 200);

    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const search = (e) => {
    e.preventDefault();
    const keyword = q.trim();
    setOpen(false);
    if (keyword) navigate(`/browse?q=${encodeURIComponent(keyword)}`);
  };

  
}

function Header() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="site-header">
      <Link to="/" className="brand">Mê Phim</Link>
      <nav aria-label="Chính">
        <NavLink to="/" end>Trang chủ</NavLink>
        <NavLink to="/browse">Kho phim</NavLink>
        <NavLink to="/library">Tủ phim</NavLink>
        {user?.role === 'admin' && <NavLink to="/admin">Quản trị</NavLink>}
      </nav>
      <HeaderSearch />
      <div className="account">
        {user ? (
          <>
            <span>Chào, {user.name}</span>
            <button className="btn btn-ghost" onClick={() => { logout(); navigate('/'); }}>Đăng xuất</button>
          </>
        ) : (
          <>
            <Link className="btn btn-ghost" to="/login">Đăng nhập</Link>
            <Link className="btn btn-primary" to="/register">Đăng ký</Link>
          </>
        )}
      </div>
    </header>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Header />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/browse" element={<Browse />} />
          <Route path="/movie/:id" element={<Movie />} />
          <Route path="/watch/:id" element={<Watch />} />
          <Route path="/library" element={<Library />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="*" element={<main className="page"><h1 className="page-title">Không tìm thấy trang</h1><Link to="/">Về trang chủ</Link></main>} />
        </Routes>
        <AiMovieSearch />
      </AuthProvider>
    </BrowserRouter>
  );
}