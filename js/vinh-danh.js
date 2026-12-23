// Vinh danh kết quả Challenge #2 (07/12/2026).
// Tên người thắng nằm trong index.html (#vinh-danh). Video và ảnh lấy từ data/challenge.json > challenge2.ket_qua.
// Chưa có video/ảnh thì phần đó tự ẩn, nên trang luôn đăng được.

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function load(p) {
  const pre = window.__HK_DATA__?.[p]; if (pre) return structuredClone(pre);
  const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok) throw new Error(p); return r.json();
}

// Link YouTube / Google Drive / file .mp4 → khung phát
function player(link, poster) {
  const s = String(link || '').trim(); if (!s) return '';
  let u; try { u = new URL(s, location.href); } catch { return ''; }
  const host = u.hostname.replace(/^www\./, '');
  const frame = src => `<iframe src="${esc(src)}" title="Video công bố kết quả Challenge #2" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    const id = (host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') || u.pathname.match(/\/(?:shorts|embed|live)\/([\w-]+)/)?.[1] || '').match(/^[\w-]{6,}$/)?.[0];
    if (id) return frame(`https://www.youtube-nocookie.com/embed/${id}?rel=0`);
  }
  if (host === 'drive.google.com') {
    const id = u.pathname.match(/\/d\/([\w-]{10,})/)?.[1] || u.searchParams.get('id');
    if (id) return frame(`https://drive.google.com/file/d/${id}/preview`);
  }
  return `<video src="${esc(u.href)}" controls playsinline preload="metadata"${poster ? ` poster="${esc(poster)}"` : ''} aria-label="Video công bố kết quả Challenge #2"></video>`;
}

// Xem ảnh lớn, có nút trước/sau
let view = null, shots = [], at = 0;
function show(i) {
  at = (i + shots.length) % shots.length;
  const a = shots[at];
  view.querySelector('img').src = a.src; view.querySelector('img').alt = a.alt;
  view.querySelector('[data-n]').textContent = `${a.alt} · ${at + 1}/${shots.length}`;
}
function openView(i) {
  if (!view) {
    view = document.createElement('dialog'); view.className = 'win-view'; view.setAttribute('aria-label', 'Xem ảnh danh sách dự đoán');
    view.innerHTML = `<img alt=""><div class="win-view__bar"><span data-n></span><div>
      <button type="button" data-v="-1" aria-label="Ảnh trước">‹ Trước</button><button type="button" data-v="1" aria-label="Ảnh sau">Sau ›</button>
      <button type="button" data-v="x">Đóng ×</button></div></div>`;
    view.addEventListener('click', e => {
      const b = e.target.closest('[data-v]');
      if (b) return b.dataset.v === 'x' ? view.close() : show(at + +b.dataset.v);
      if (e.target === view) view.close();
    });
    view.addEventListener('keydown', e => { if (e.key === 'ArrowRight') show(at + 1); if (e.key === 'ArrowLeft') show(at - 1); });
    document.body.append(view);
  }
  view.querySelectorAll('[data-v="-1"],[data-v="1"]').forEach(b => { b.hidden = shots.length < 2; });
  show(i); view.showModal();
}

(async function () {
  const sec = $('#vinh-danh') || $('#quan-quan'); if (!sec) return;
  let ch = {}, teams = [];
  try { ch = await load('data/challenge.json'); } catch {}
  try { teams = (await load('data/teams.json')).doi || []; } catch {}

  // Thành viên Team thắng
  const ul = $('#win-members'), team = teams.find(t => t.so === +ul?.dataset.team);
  if (ul && team) ul.innerHTML = team.thanh_vien.map(m => `<li>${esc(m.ten)}<small>${esc(m.don_vi)}</small></li>`).join('');

  // Thành viên Team Quán quân HR Day (mục #quan-quan)
  const cu = $('#champ-members'), champ = teams.find(t => t.so === +cu?.dataset.team);
  if (cu && champ) cu.innerHTML = [...champ.thanh_vien].sort((a, b) => (b.ten === champ.doi_truong) - (a.ten === champ.doi_truong)) // đội trưởng lên đầu
    .map(m => `<li${m.ten === champ.doi_truong ? ' class="is-cap"' : ''}><b>${esc(m.ten)}</b><small>${m.ten === champ.doi_truong ? 'Đội trưởng · ' : ''}${esc(m.don_vi)}</small></li>`).join('');

  const kq = ch.challenge2?.ket_qua || {};
  const v = player(kq.video, kq.poster);
  if (v) { $('#win-player').innerHTML = v; $('#win-video').hidden = false; }

  shots = (kq.anh || []).map((a, i) => typeof a === 'string' ? { src: a, alt: `Danh sách dự đoán ${i + 1}` } : { src: a.src, alt: a.alt || `Danh sách dự đoán ${i + 1}` }).filter(a => a.src);
  if (shots.length) {
    $('#win-grid').innerHTML = shots.map((a, i) => `<button type="button" class="win__shot" data-shot="${i}" aria-label="Phóng to: ${esc(a.alt)}"><img src="${esc(a.src)}" alt="${esc(a.alt)}" loading="lazy"></button>`).join('');
    $('#win-grid').addEventListener('click', e => { const b = e.target.closest('[data-shot]'); if (b) openView(+b.dataset.shot); });
    $('#win-gal').hidden = false;
  }
  $('#win-media').hidden = !(v || shots.length);
})();
