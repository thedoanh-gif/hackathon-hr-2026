// Thanh nút nhỏ cho video tự chạy (không có thanh điều khiển gốc): tắt/bật tiếng + toàn màn hình.
// Dùng lại: import { videoBar } from './vctl.js'; videoBar(khungChứaVideo, video, { sound: true })
// sound: false khi file video không có tiếng (khi đó chỉ hiện nút toàn màn hình).

const ICON = {
  off: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5m0-5l-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>',
  on: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>',
  full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  exit: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;

export function videoBar(box, v, { sound = true, onSound } = {}) {
  const bar = document.createElement('div');
  bar.className = 'vbar';
  bar.innerHTML = (sound ? `<button type="button" class="vbar__btn" data-vb="sound"></button>` : '')
    + `<button type="button" class="vbar__btn" data-vb="full"></button>`;
  box.appendChild(bar);
  const bSound = bar.querySelector('[data-vb="sound"]'), bFull = bar.querySelector('[data-vb="full"]');

  const paint = () => {
    if (bSound) {
      bSound.innerHTML = svg(v.muted ? 'off' : 'on');
      bSound.setAttribute('aria-label', v.muted ? 'Bật tiếng' : 'Tắt tiếng'); bSound.title = bSound.getAttribute('aria-label');
    }
    const on = fsEl() === box;
    bFull.innerHTML = svg(on ? 'exit' : 'full');
    bFull.setAttribute('aria-label', on ? 'Thoát toàn màn hình' : 'Xem toàn màn hình'); bFull.title = bFull.getAttribute('aria-label');
  };

  bSound && (bSound.onclick = () => {
    v.muted = !v.muted;
    if (!v.muted) { onSound?.(); if (v.paused) v.play().catch(() => {}); }
  });
  bFull.onclick = () => {
    if (fsEl()) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    const req = box.requestFullscreen || box.webkitRequestFullscreen;
    if (req) return Promise.resolve(req.call(box)).catch(() => v.webkitEnterFullscreen?.());
    v.webkitEnterFullscreen?.(); // iPhone: chỉ cho chính thẻ video toàn màn hình (dùng khung phát của iOS)
  };
  v.addEventListener('volumechange', paint);
  document.addEventListener('fullscreenchange', paint);
  document.addEventListener('webkitfullscreenchange', paint);
  paint();
  return bar;
}
