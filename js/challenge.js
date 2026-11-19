// Challenge #1 · Team Reveal
// Dữ liệu: data/challenge.json (video thông báo + video các Team), data/teams.json (số Team, mảng).

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const MOBILE = matchMedia('(max-width: 640px)').matches;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function load(p) {
  const pre = window.__HK_DATA__?.[p]; if (pre) return structuredClone(pre);
  const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok) throw new Error(p); return r.json();
}

// video: tự chạy không tiếng khi cuộn tới; bấm nút để nghe có tiếng
function wireVideo(card, { autoplay = false } = {}) {
  const v = card.querySelector('video'), btn = card.querySelector('.vcard__play');
  if (MOBILE && v.dataset.posterMobile) v.poster = v.dataset.posterMobile;
  if (!v.dataset.src) { btn.hidden = true; return; }
  const start = () => {
    if (!v.src) v.src = MOBILE && v.dataset.srcMobile ? v.dataset.srcMobile : v.dataset.src;
    v.play().then(() => card.classList.add('is-playing')).catch(() => {});
  };
  btn.onclick = () => {
    document.querySelectorAll('video').forEach(o => { if (o !== v && !o.paused && !o.muted) o.pause(); });
    v.controls = true; v.muted = false; v.loop = false; start();
  };
  if (!autoplay || REDUCED) return;
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting) { if (v.muted) start(); } else if (!v.paused) v.pause();
  }, { threshold: .5 }).observe(v);
}

function countdown(deadline) {
  const el = $('#chal-left'); if (!el) return;
  const end = new Date(deadline).getTime();
  const tick = () => {
    let ms = end - Date.now();
    if (ms <= 0) { el.textContent = 'Đã hết hạn nộp'; el.classList.add('is-over'); return; }
    const d = Math.floor(ms / 864e5); ms -= d * 864e5;
    const h = Math.floor(ms / 36e5);
    el.textContent = d > 0 ? `Còn ${d} ngày ${h} giờ` : `Còn ${h} giờ · nộp ngay!`;
  };
  tick(); setInterval(tick, 60e3);
}

function renderGrid(teams, videos) {
  const grid = $('#chal-grid'); if (!grid) return;
  const byTeam = new Map(videos.map(v => [+v.team, v]));
  const done = byTeam.size;
  $('#chal-count').textContent = `${done}/${teams.length} Team đã nộp`;
  const order = [...teams].sort((x, y) => (byTeam.has(y.so) - byTeam.has(x.so)) || x.so - y.so); // Team đã nộp lên trước
  grid.innerHTML = order.map(t => {
    const v = byTeam.get(t.so);
    const label = `<span class="chal__team"><b>Team ${pad(t.so)}</b>${esc(t.mang)}</span>`;
    if (!v) return `<div class="chal__tile is-wait">${label}<span class="chal__wait">Đang chờ video</span></div>`;
    return `<div class="chal__tile">
      <div class="vcard vcard--s">
        <video playsinline preload="none" aria-label="Video Team Reveal của Team ${pad(t.so)}" data-src="${esc(v.src)}"${v.poster ? ` poster="${esc(v.poster)}"` : ''}></video>
        <button class="vcard__play" type="button" aria-label="Phát video Team ${pad(t.so)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></button>
      </div>${label}</div>`;
  }).join('');
  grid.querySelectorAll('.vcard').forEach(c => wireVideo(c));
}

(async function () {
  const sec = $('#challenge'); if (!sec) return;
  let ch = {}, teams = [];
  try { ch = await load('data/challenge.json'); } catch (err) { console.warn('[challenge]', err); }
  try { teams = (await load('data/teams.json')).doi || []; } catch {}
  const vt = ch.video_thong_bao || {};
  const v = $('#chal-video');
  if (vt.src) { v.dataset.src = vt.src; v.dataset.srcMobile = vt.src_mobile || ''; v.poster = vt.poster || ''; v.dataset.posterMobile = vt.poster_mobile || ''; }
  wireVideo(v.closest('.vcard'), { autoplay: true });
  countdown(ch.han_nop || '2026-11-29T23:59:00+07:00');
  renderGrid(teams, ch.videos || []);
})();
