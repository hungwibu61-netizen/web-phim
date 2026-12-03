import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

function AuthBackdrop({ bgImage = '' }) {
  const [posters, setPosters] = useState([]);

  useEffect(() => {
    if (bgImage) return;
    api.get('/api/movies')
      .then((data) => {
        const urls = (data?.items || []).map((m) => m.poster).filter(Boolean);
        if (urls.length > 0) {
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

export default function AuthPage({ mode, bgImage = '' }) {
  const isRegister = mode === 'register';
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Trạng thái luồng Quên mật khẩu: 0 = Đăng nhập/Đăng ký, 1 = Nhập tài khoản nhận OTP, 2 = Nhập OTP & Mật khẩu mới
  const [forgotStep, setForgotStep] = useState(0);
  const [forgotId, setForgotId] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [devOtp, setDevOtp] = useState('');

  const field = (k) => ({
    value: form[k],
    onChange: (e) => setForm({ ...form, [k]: e.target.value }),
  });

  // Reset trạng thái quên mật khẩu khi người dùng chuyển qua lại giữa /login và /register
  useEffect(() => {
    setForgotStep(0);
    setError('');
    setNotice('');
    setDevOtp('');
    setOtp('');
    setNewPassword('');
    setConfirmPassword('');
  }, [mode]);

  async function submitAuth(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await (isRegister
        ? register(form.name, form.email, form.password)
        : login(form.email, form.password));
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function openForgotPassword() {
    setError('');
    setNotice('');
    setDevOtp('');
    setOtp('');
    setNewPassword('');
    setConfirmPassword('');
    setForgotId(form.email.trim());
    setForgotStep(1);
  }

  function backToLogin() {
    setError('');
    setNotice('');
    setDevOtp('');
    setForgotStep(0);
  }

  async function submitRequestOtp(e) {
    e.preventDefault();
    if (!forgotId.trim()) {
      setError('Vui lòng nhập Email hoặc Tên đăng nhập');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const data = await api.post('/api/auth/forgot-password', {
        identifier: forgotId.trim(),
      });
      setNotice(data?.message || 'Mã xác nhận OTP đã được gửi!');
      setDevOtp(data?.devOtp || '');
      setForgotStep(2);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitResetPassword(e) {
    e.preventDefault();
    if (newPassword.length < 6) {
      setError('Mật khẩu mới cần ít nhất 6 ký tự');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await api.post('/api/auth/reset-password', {
        identifier: forgotId.trim(),
        otp: otp.trim(),
        newPassword,
      });
      setForm((prev) => ({ ...prev, email: forgotId.trim(), password: '' }));
      setNotice(data?.message || 'Đặt lại mật khẩu thành công! Hãy đăng nhập bằng mật khẩu mới.');
      setDevOtp('');
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
      setForgotStep(0);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const noticeBoxStyle = {
    padding: '10px 12px',
    borderRadius: '8px',
    background: 'rgba(34, 197, 94, 0.14)',
    border: '1px solid rgba(34, 197, 94, 0.4)',
    color: '#86efac',
    fontSize: '0.9rem',
    lineHeight: 1.45,
    margin: 0,
  };

  const linkBtnStyle = {
    background: 'none',
    border: 'none',
    padding: 0,
    color: '#60a5fa',
    font: 'inherit',
    fontSize: '0.88rem',
    cursor: 'pointer',
    textDecoration: 'underline',
  };

  return (
    <main className="auth-screen">
      <AuthBackdrop bgImage={bgImage} />

      {/* BƯỚC 1 QUÊN MẬT KHẨU: NHẬP EMAIL / TÊN ĐĂNG NHẬP ĐỂ NHẬN MÃ OTP */}
      {!isRegister && forgotStep === 1 && (
        <form className="form-card" onSubmit={submitRequestOtp}>
          <h1>Quên mật khẩu</h1>
          <p className="muted">Nhập Email hoặc Tên đăng nhập đã đăng ký để nhận mã OTP 6 chữ số.</p>

          <label>
            Email hoặc Tên đăng nhập
            <input
              type="text"
              required
              autoFocus
              autoComplete="username"
              placeholder="Nhập email hoặc tên đăng nhập..."
              value={forgotId}
              onChange={(e) => setForgotId(e.target.value)}
            />
          </label>

          {error && <p className="error" role="alert">{error}</p>}

          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Đang gửi mã…' : 'Gửi mã xác nhận OTP'}
          </button>

          <p className="muted">
            Nhớ lại mật khẩu rồi?{' '}
            <button type="button" style={linkBtnStyle} onClick={backToLogin}>
              Quay lại đăng nhập
            </button>
          </p>
        </form>
      )}

      {/* BƯỚC 2 QUÊN MẬT KHẨU: XÁC MINH OTP & ĐẶT MẬT KHẨU MỚI */}
      {!isRegister && forgotStep === 2 && (
        <form className="form-card" onSubmit={submitResetPassword}>
          <h1>Đặt lại mật khẩu</h1>
          <p className="muted">Nhập mã OTP gồm 6 chữ số (hiệu lực 5 phút) và mật khẩu mới.</p>

          {notice && <p style={noticeBoxStyle}>{notice}</p>}

          {devOtp && (
            <p
              style={{
                ...noticeBoxStyle,
                background: 'rgba(250, 204, 21, 0.12)',
                border: '1px solid rgba(250, 204, 21, 0.4)',
                color: '#fde047',
              }}
            >
              Mã OTP thử nghiệm (chưa cấu hình SMTP): <strong>{devOtp}</strong>
            </p>
          )}

          <label>
            Mã xác nhận OTP (6 chữ số)
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              autoFocus
              placeholder="VD: 123456"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
            />
          </label>

          <label>
            Mật khẩu mới
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              placeholder="Tối thiểu 6 ký tự..."
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </label>

          <label>
            Xác nhận mật khẩu mới
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              placeholder="Nhập lại mật khẩu mới..."
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </label>

          {error && <p className="error" role="alert">{error}</p>}

          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Đang cập nhật…' : 'Xác nhận đặt lại mật khẩu'}
          </button>

          <p className="muted" style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
            <button type="button" style={linkBtnStyle} disabled={busy} onClick={submitRequestOtp}>
              Gửi lại mã OTP
            </button>
            <button type="button" style={linkBtnStyle} onClick={backToLogin}>
              Quay lại đăng nhập
            </button>
          </p>
        </form>
      )}

      {/* MÀN HÌNH ĐĂNG NHẬP / ĐĂNG KÝ MẶC ĐỊNH */}
      {(isRegister || forgotStep === 0) && (
        <form className="form-card" onSubmit={submitAuth}>
          <h1>{isRegister ? 'Tạo tài khoản' : 'Đăng nhập'}</h1>
          <p className="muted">Để Ada nhớ gu xem phim và lưu nơi bạn xem dở.</p>

          {notice && <p style={noticeBoxStyle}>{notice}</p>}

          {isRegister && (
            <label>
              Tên đăng nhập
              <input
                required
                minLength={2}
                autoComplete="username"
                placeholder="VD: nguyenvana"
                {...field('name')}
              />
            </label>
          )}

          <label>
            {isRegister ? 'Email' : 'Email hoặc Tên đăng nhập'}
            <input
              type={isRegister ? 'email' : 'text'}
              required
              autoComplete={isRegister ? 'email' : 'username'}
              placeholder={isRegister ? 'you@example.com' : 'Nhập email hoặc tên đăng nhập...'}
              {...field('email')}
            />
          </label>

          <label>
            Mật khẩu
            <input
              type="password"
              required
              minLength={6}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              {...field('password')}
            />
          </label>

          {!isRegister && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '-4px' }}>
              <button type="button" style={linkBtnStyle} onClick={openForgotPassword}>
                Quên mật khẩu?
              </button>
            </div>
          )}

          {error && <p className="error" role="alert">{error}</p>}

          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Đang xử lý…' : isRegister ? 'Đăng ký' : 'Đăng nhập'}
          </button>

          <p className="muted">
            {isRegister ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? '}
            <Link to={isRegister ? '/login' : '/register'} state={location.state}>
              {isRegister ? 'Đăng nhập' : 'Đăng ký'}
            </Link>
          </p>
        </form>
      )}
    </main>
  );
}