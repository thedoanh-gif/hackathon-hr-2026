// Challenge #1 · Team Reveal
// Dữ liệu: data/challenge.json (video thông báo, hạn nộp). Lưới video các Team nằm ở video.js.

import { videoBar } from './vctl.js';

const $ = (s, r = document) => r.querySelector(s);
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
  const solo = () => document.querySelectorAll('video').forEach(o => { if (o !== v && !o.paused && !o.muted) o.pause(); });
  btn.onclick = () => { solo(); v.controls = true; card.classList.add('is-native'); v.muted = false; v.loop = false; start(); };
  videoBar(card, v, { sound: true, onSound: () => { solo(); start(); } });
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

(async function () {
  const sec = $('#challenge'); if (!sec) return;
  let ch = {};
  try { ch = await load('data/challenge.json'); } catch (err) { console.warn('[challenge]', err); }
  const vt = ch.video_thong_bao || {};
  const v = $('#chal-video');
  if (vt.src) { v.dataset.src = vt.src; v.dataset.srcMobile = vt.src_mobile || ''; v.poster = vt.poster || ''; v.dataset.posterMobile = vt.poster_mobile || ''; }
  wireVideo(v.closest('.vcard'), { autoplay: true });
  countdown(ch.han_nop || '2026-11-29T23:59:00+07:00');
})();
