import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import Hls from 'hls.js';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

let ytApiPromise = null;
function loadYouTubeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prev) prev();
      resolve(window.YT);
    };
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
}

// Bóc tách mã videoId / listId từ đường dẫn YouTube
function parseYoutubeUrls(rawUrl) {
  const clean = String(rawUrl || '').trim();
  try {
    const u = new URL(clean);
    const listId = u.searchParams.get('list') || '';
    let videoId = '';

    if (u.pathname.startsWith('/embed/') && !u.pathname.includes('videoseries')) {
      videoId = u.pathname.replace('/embed/', '').split('/')[0];
    } else if (u.hostname.includes('youtu.be')) {
      videoId = u.pathname.replace(/^\/+/, '').split('/')[0];
    } else {
      videoId = u.searchParams.get('v') || '';
    }

    if (videoId) {
      return {
        videoId,
        listId,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&controls=0&rel=0&iv_load_policy=3&playsinline=1`,
        watchUrl: listId
          ? `https://www.youtube.com/watch?v=${videoId}&list=${listId}`
          : `https://www.youtube.com/watch?v=${videoId}`,
      };
    }

    if (listId) {
      return {
        videoId: '',
        listId,
        embedUrl: `https://www.youtube-nocookie.com/embed/videoseries?list=${listId}&autoplay=1&controls=0&rel=0&iv_load_policy=3&playsinline=1`,
        watchUrl: `https://www.youtube.com/playlist?list=${listId}`,
      };
    }
  } catch {}

  return { videoId: '', listId: '', embedUrl: clean, watchUrl: clean };
}

function resolveStreamSource(stream) {
  const rawSrc = typeof stream?.src === 'string' ? stream.src.trim() : '';
  if (!rawSrc) return { mode: 'none', url: '' };
  if (stream?.type === 'redirect') return { mode: 'redirect', url: rawSrc };

  if (stream?.type === 'youtube' || rawSrc.includes('youtube.com') || rawSrc.includes('youtu.be')) {
    const parsed = parseYoutubeUrls(rawSrc);
    return {
      mode: 'youtube',
      url: parsed.embedUrl,
      videoId: parsed.videoId,
      listId: parsed.listId,
      externalUrl: parsed.watchUrl,
    };
  }

  if (rawSrc.includes('player.phimapi.com/player/?url=')) {
    try {
      const innerUrl = new URL(rawSrc).searchParams.get('url');
      if (innerUrl && innerUrl.includes('.m3u8')) {
        return { mode: 'native', url: innerUrl, fallbackIframe: rawSrc };
      }
    } catch {}
  }

  if (stream?.type === 'embed') return { mode: 'iframe', url: rawSrc };
  return { mode: 'native', url: rawSrc };
}

// Trình phát YouTube tùy chỉnh: cắt sạch tiêu đề kênh & "Video khác", thay bằng thanh điều khiển Mê Phim
function CleanYoutubePlayer({ videoId, listId, watchUrl, title, onProgress }) {
  const wrapperRef = useRef(null);
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const lastSavedRef = useRef(0);

  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [ytError, setYtError] = useState(false);

  useEffect(() => {
    let destroyed = false;
    let intervalId = null;

    setPlaying(true);
    setCurrentTime(0);
    setDuration(0);
    setYtError(false);
    lastSavedRef.current = 0;

    loadYouTubeApi().then((YT) => {
      if (destroyed || !hostRef.current) return;

      hostRef.current.innerHTML = '';
      const mountNode = document.createElement('div');
      hostRef.current.appendChild(mountNode);

      const playerVars = {
        autoplay: 1,
        controls: 0,
        rel: 0,
        iv_load_policy: 3,
        disablekb: 1,
        fs: 0,
        playsinline: 1,
      };
      if (!videoId && listId) {
        playerVars.listType = 'playlist';
        playerVars.list = listId;
      }

      playerRef.current = new YT.Player(mountNode, {
        width: '100%',
        height: '100%',
        host: 'https://www.youtube-nocookie.com',
        ...(videoId ? { videoId } : {}),
        playerVars,
        events: {
          onReady: (e) => {
            if (destroyed) return;
            const dur = Number(e.target.getDuration?.() || 0);
            if (dur > 0) setDuration(dur);
            e.target.playVideo?.();
          },
          onStateChange: (e) => {
            if (destroyed) return;
            const isPlay = e.data === YT.PlayerState.PLAYING;
            setPlaying(isPlay);
            const dur = Number(e.target.getDuration?.() || 0);
            if (dur > 0) setDuration(dur);
          },
          onError: () => {
            if (!destroyed) setYtError(true);
          },
        },
      });

      intervalId = setInterval(() => {
        const p = playerRef.current;
        if (!p || typeof p.getCurrentTime !== 'function') return;
        const cur = Number(p.getCurrentTime() || 0);
        const dur = Number(p.getDuration?.() || 0);
        setCurrentTime(cur);
        if (dur > 0) setDuration(dur);

        const sec = Math.floor(cur);
        if (sec > 0 && Math.abs(sec - lastSavedRef.current) >= 5) {
          lastSavedRef.current = sec;
          onProgress?.(cur, dur);
        }
      }, 500);
    });

    return () => {
      destroyed = true;
      if (intervalId) clearInterval(intervalId);
      try {
        playerRef.current?.destroy?.();
      } catch {}
    };
  }, [videoId, listId]);

  const togglePlay = () => {
    const p = playerRef.current;
    if (!p) return;
    if (playing) {
      p.pauseVideo?.();
      setPlaying(false);
    } else {
      p.playVideo?.();
      setPlaying(true);
    }
  };

  const handleSeek = (e) => {
    const nextTime = Number(e.target.value);
    setCurrentTime(nextTime);
    playerRef.current?.seekTo?.(nextTime, true);
  };

  const toggleMute = () => {
    const p = playerRef.current;
    if (!p) return;
    if (muted) {
      p.unMute?.();
      setMuted(false);
    } else {
      p.mute?.();
      setMuted(true);
    }
  };

  const toggleFullscreen = () => {
    const el = wrapperRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      el.requestFullscreen?.();
    }
  };

  if (ytError) {
    return (
      <div style={{ aspectRatio: '16 / 9', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, background: '#09080d' }}>
        <p style={{ margin: 0, color: '#d4d4d8', textAlign: 'center' }}>
          Video <strong>{title}</strong> bị chủ kênh giới hạn phát nhúng bên ngoài.
        </p>
        <a href={watchUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
          Mở xem trực tiếp trên YouTube ↗
        </a>
      </div>
    );
  }

  return (
    <div
      ref={wrapperRef}
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: '16 / 9',
        background: '#000',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* Phóng nhẹ 16% để cắt sạch thanh tên kênh phía trên và "Video khác" phía dưới */}
      <div
        ref={hostRef}
        style={{
          position: 'absolute',
          inset: 0,
          transform: 'scale(1.16)',
          transformOrigin: 'center center',
          pointerEvents: 'none',
        }}
      />

      {/* Lớp bắt sự kiện bấm phát / tạm dừng ngay trên màn hình phim */}
      <div
        onClick={togglePlay}
        title={playing ? 'Tạm dừng' : 'Phát tiếp'}
        style={{
          position: 'absolute',
          inset: 0,
          bottom: 48,
          cursor: 'pointer',
          zIndex: 2,
        }}
      />

      {/* Thanh điều khiển tối giản chuẩn Mê Phim */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 48,
          padding: '0 14px',
          background: 'linear-gradient(to top, rgba(0,0,0,0.92), rgba(0,0,0,0.45), transparent)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          zIndex: 3,
        }}
      >
        <button
          type="button"
          onClick={togglePlay}
          style={{
            background: 'none',
            border: 'none',
            color: '#fff',
            fontSize: 16,
            cursor: 'pointer',
            padding: '4px 6px',
          }}
        >
          {playing ? '❚❚' : '▶'}
        </button>

        <span style={{ fontSize: 12, color: '#e4e4e7', minWidth: 86, fontVariantNumeric: 'tabular-nums' }}>
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        <input
          type="range"
          min={0}
          max={duration || 100}
          step={1}
          value={Math.min(currentTime, duration || 100)}
          onChange={handleSeek}
          style={{
            flex: 1,
            accentColor: '#e11d48',
            cursor: 'pointer',
            height: 4,
          }}
        />

        <button
          type="button"
          onClick={toggleMute}
          style={{
            background: 'none',
            border: 'none',
            color: '#fff',
            fontSize: 15,
            cursor: 'pointer',
            padding: '4px 6px',
          }}
        >
          {muted ? '🔇' : '🔊'}
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          title="Toàn màn hình"
          style={{
            background: 'none',
            border: 'none',
            color: '#fff',
            fontSize: 16,
            cursor: 'pointer',
            padding: '4px 6px',
          }}
        >
          ⛶
        </button>
      </div>
    </div>
  );
}

export default function Watch() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();

  const [movie, setMovie] = useState(null);
  const [stream, setStream] = useState(null);
  const [useFallbackIframe, setUseFallbackIframe] = useState(false);
  const [resumePrompt, setResumePrompt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const videoRef = useRef(null);
  const lastSavedRef = useRef(0);
  const epParam = searchParams.get('ep') || '';

  useEffect(() => {
    setError('');
    setMovie(null);
    api.get(`/api/movies/${id}`)
      .then((data) => {
        const movieData = data?.movie || data?.item || data;
        if (!movieData || typeof movieData !== 'object') {
          throw new Error('Dữ liệu phim không hợp lệ');
        }
        setMovie(movieData);
      })
      .catch((err) => setError(err.message || 'Không tìm thấy phim'));
  }, [id]);

  const episodesList = Array.isArray(movie?.episodes) ? movie.episodes : [];

  useEffect(() => {
    if (!movie) return;
    const firstEpId = episodesList[0]?.id ? String(episodesList[0].id) : '';
    const activeEpId = epParam || firstEpId;
    const query = activeEpId ? `?ep=${activeEpId}` : '';

    setLoading(true);
    setUseFallbackIframe(false);
    setResumePrompt(null);
    lastSavedRef.current = 0;

    api.get(`/api/movies/${id}/watch${query}`)
      .then((data) => {
        const streamData = data?.stream || data || {};
        setStream(streamData);
        if (user && streamData.resume > 5 && (!streamData.duration || streamData.resume < streamData.duration - 10)) {
          setResumePrompt({ resume: streamData.resume, epId: Number(activeEpId) || 0 });
        } else if (user) {
          api.put(`/api/me/history/${id}`, {
            progress: 0,
            duration: 0,
            episode_id: Number(activeEpId) || 0,
          }).catch(() => {});
        }
      })
      .catch((err) => setError(err.message || 'Không thể tải luồng phát video'))
      .finally(() => setLoading(false));
  }, [id, epParam, movie, user]);

  const resolved = resolveStreamSource(stream);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || resolved.mode !== 'native' || !resolved.url || useFallbackIframe) return;

    let hls = null;
    if (resolved.url.includes('.m3u8') && Hls.isSupported()) {
      hls = new Hls();
      hls.loadSource(resolved.url);
      hls.attachMedia(vid);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!resumePrompt) vid.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data.fatal && resolved.fallbackIframe) {
          setUseFallbackIframe(true);
        }
      });
    } else {
      vid.src = resolved.url;
      if (!resumePrompt) vid.play().catch(() => {});
    }

    return () => {
      if (hls) hls.destroy();
    };
  }, [resolved.mode, resolved.url, useFallbackIframe, resumePrompt]);

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!user || !vid || resumePrompt) return;
    const now = Math.floor(vid.currentTime);
    if (now > 0 && Math.abs(now - lastSavedRef.current) >= 5) {
      lastSavedRef.current = now;
      const activeEpId = epParam || (episodesList[0]?.id ? String(episodesList[0].id) : '');
      api.put(`/api/me/history/${id}`, {
        progress: vid.currentTime,
        duration: vid.duration || 0,
        episode_id: Number(activeEpId) || 0,
      }).catch(() => {});
    }
  };

  const handleResumeContinue = () => {
    const vid = videoRef.current;
    if (vid && resumePrompt) {
      vid.currentTime = resumePrompt.resume;
      lastSavedRef.current = Math.floor(resumePrompt.resume);
      vid.play().catch(() => {});
    }
    setResumePrompt(null);
  };

  const handleRestartFromBeginning = () => {
    const vid = videoRef.current;
    const activeEpId = epParam || (episodesList[0]?.id ? String(episodesList[0].id) : '');
    if (vid) {
      vid.currentTime = 0;
      vid.play().catch(() => {});
    }
    lastSavedRef.current = 0;
    setResumePrompt(null);
    if (user) {
      api.put(`/api/me/history/${id}`, {
        progress: 0,
        duration: vid?.duration || 0,
        episode_id: Number(activeEpId) || 0,
      }).catch(() => {});
    }
  };

  if (error) {
    return (
      <main className="page" style={{ maxWidth: 1050, margin: '0 auto', padding: 24 }}>
        <p style={{ color: '#f43f5e', marginBottom: 16 }}>{error}</p>
        <Link to="/" className="btn btn-ghost">← Về trang chủ</Link>
      </main>
    );
  }

  if (!movie) {
    return (
      <main className="page" style={{ maxWidth: 1050, margin: '0 auto', padding: 24 }}>
        <p>Đang tải trình phát phim...</p>
      </main>
    );
  }

  const activeEpId = epParam || (episodesList[0]?.id ? String(episodesList[0].id) : '');
  const currentEpisode = episodesList.find((e) => String(e.id) === activeEpId);
  const epLabel = currentEpisode ? `Tập ${String(currentEpisode.episode_number || 1).padStart(2, '0')}` : '';

  return (
    <main className="page" style={{ maxWidth: 1100, margin: '0 auto', padding: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <Link to={`/movie/${movie.id}`} style={{ color: '#a1a1aa', textDecoration: 'none' }}>
          ← Quay lại thông tin phim: <strong style={{ color: '#fff' }}>{movie.title}</strong>
          {epLabel ? ` — ${epLabel}` : ''}
        </Link>
      </div>

      {/* Khung trình phát video */}
      <div style={{ position: 'relative', width: '100%', background: '#000', borderRadius: 12, overflow: 'hidden' }}>
        {loading || !stream ? (
          <div style={{ aspectRatio: '16 / 9', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a1a1aa' }}>
            Đang kết nối luồng phát...
          </div>
        ) : resolved.mode === 'none' ? (
          <div style={{ aspectRatio: '16 / 9', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f43f5e' }}>
            Phim này chưa có đường dẫn phát video hợp lệ.
          </div>
        ) : resolved.mode === 'redirect' ? (
          <div style={{ aspectRatio: '16 / 9', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 }}>
            <p style={{ margin: 0, color: '#d4d4d8' }}>Bộ phim này được phát trực tiếp trên trang nguồn bên ngoài.</p>
            <a href={resolved.url} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
              Mở trang xem phim ngay ↗
            </a>
          </div>
        ) : resolved.mode === 'youtube' ? (
          <CleanYoutubePlayer
            key={`${resolved.videoId}-${resolved.listId}`}
            videoId={resolved.videoId}
            listId={resolved.listId}
            watchUrl={resolved.externalUrl}
            title={movie.title}
            onProgress={(cur, dur) => {
              if (!user) return;
              api.put(`/api/me/history/${id}`, {
                progress: cur,
                duration: dur || 0,
                episode_id: Number(activeEpId) || 0,
              }).catch(() => {});
            }}
          />
        ) : resolved.mode === 'iframe' || useFallbackIframe ? (
          <iframe
            key={resolved.fallbackIframe || resolved.url}
            src={resolved.fallbackIframe || resolved.url}
            title={movie.title}
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            style={{ width: '100%', aspectRatio: '16 / 9', border: 'none', display: 'block' }}
          />
        ) : (
          <>
            <video
              key={resolved.url}
              ref={videoRef}
              controls
              onTimeUpdate={handleTimeUpdate}
              style={{ width: '100%', aspectRatio: '16 / 9', display: 'block', background: '#000' }}
            />

            {user && resumePrompt && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(10, 10, 16, 0.86)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 10,
                }}
              >
                <div style={{ background: '#181522', padding: '24px 28px', borderRadius: 14, textAlign: 'center', maxWidth: 400, border: '1px solid #2e2940' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#e11d48', letterSpacing: 1, marginBottom: 8 }}>
                    TIẾP TỤC XEM ({user.name})
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>{movie.title}</div>
                  <div style={{ fontSize: 14, color: '#a1a1aa', marginBottom: 18 }}>
                    Bạn đã xem dở tới <strong style={{ color: '#fff' }}>{formatTime(resumePrompt.resume)}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                    <button type="button" className="btn btn-primary" onClick={handleResumeContinue}>
                      ▶ Xem tiếp
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={handleRestartFromBeginning}>
                      ↻ Xem từ đầu
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Dãy nút chọn tập */}
      {episodesList.length > 0 && (
        <section style={{ marginTop: 20, background: '#181522', padding: 18, borderRadius: 12 }}>
          <h3 style={{ marginTop: 0, marginBottom: 12, fontSize: 16 }}>
            Danh sách tập ({episodesList.length} tập)
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(58px, 1fr))', gap: 8 }}>
            {episodesList.map((ep) => {
              const isSelected = String(ep.id) === activeEpId;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => setSearchParams({ ep: ep.id })}
                  style={{
                    padding: '10px 0',
                    borderRadius: 6,
                    border: 'none',
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: isSelected ? '#e11d48' : '#2a2638',
                    color: '#fff',
                  }}
                >
                  {String(ep.episode_number || 1).padStart(2, '0')}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Tóm tắt nội dung */}
      <section style={{ marginTop: 20, background: '#181522', padding: 18, borderRadius: 12 }}>
        <h2 style={{ marginTop: 0, fontSize: 20 }}>{movie.title} ({movie.year})</h2>
        <p style={{ color: '#d4d4d8', lineHeight: 1.6, marginBottom: 0 }}>
          {movie.overview || 'Chưa có mô tả nội dung.'}
        </p>
      </section>
    </main>
  );
}