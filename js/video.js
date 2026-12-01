// Video giới thiệu Team · Đoán chủ đề (4 đáp án) · Team ấn tượng nhất. Thêm ngày 30/11/2026.
// Video hiện trong bảng của từng Team (dưới danh sách thành viên) và ở mục Challenge.
// Link video, câu hỏi, đáp án và phiếu nằm trong Google Sheet (config.json > sheet_url). Xem HUONG-DAN-VIDEO.md.
// Trang công khai KHÔNG biết đáp án đúng cho tới khi BTC bật công bố trong Sheet.

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ID_KEY = 'hk_nguoi_choi'; // dùng chung với phần Dự đoán: nhập tên một lần

let teams = [], members = [], fallback = new Map(), API = '';
let V = null;          // trạng thái từ Google Sheet; null = chưa có
let status = 'loading'; // loading | ready | off
let me = null, mine = null, loadedAt = 0, openTeam = 0, idError = '', picked = '', guestName = '';

async function load(p) {
  const pre = window.__HK_DATA__?.[p]; if (pre) return structuredClone(pre);
  const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok) throw new Error(p); return r.json();
}

/* ---------- gọi Apps Script ---------- */
async function get(params = {}) {
  const q = new URLSearchParams(params).toString();
  const r = await fetch(API + (q ? (API.includes('?') ? '&' : '?') + q : ''), { redirect: 'follow' });
  const j = await r.json(); if (!j.ok) throw new Error(j.loi || 'Lỗi máy chủ'); return j;
}
async function post(body) {
  // text/plain để trình duyệt không gửi preflight (Apps Script không trả lời OPTIONS)
  const r = await fetch(API, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  return r.json();
}

/* ---------- nhận diện link video ---------- */
function media(link, poster) {
  const s = String(link || '').trim(); if (!s) return null;
  let u; try { u = new URL(s, location.href); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'drive.google.com' || host === 'docs.google.com') {
    const id = u.pathname.match(/\/d\/([\w-]{10,})/)?.[1] || u.searchParams.get('id')?.match(/^[\w-]{10,}$/)?.[0];
    if (id && !u.pathname.includes('/folders/')) return { kind: 'frame', src: `https://drive.google.com/file/d/${id}/preview`, open: `https://drive.google.com/file/d/${id}/view`, thumb: `https://drive.google.com/thumbnail?id=${id}&sz=w640` };
    return { kind: 'link', open: u.href };
  }
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'm.youtube.com') {
    const id = (host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') || u.pathname.match(/\/(?:shorts|embed)\/([\w-]+)/)?.[1] || '').match(/^[\w-]{6,}$/)?.[0];
    if (id) return { kind: 'frame', src: `https://www.youtube-nocookie.com/embed/${id}`, open: u.href, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
  }
  if (/\.(mp4|webm|m4v)$/i.test(u.pathname)) return { kind: 'file', src: u.href, open: u.href, thumb: poster || '' };
  return { kind: 'link', open: u.href };
}
const teamQ = so => V?.teams.find(t => t.so === so) || null;
function videoOf(so) {
  const f = fallback.get(so);
  return media(teamQ(so)?.link) || media(f?.src, f?.poster);
}

/* ---------- trạng thái ---------- */
const topicOpen = () => !!V && V.mo_doan_chu_de && !V.cong_bo_chu_de;
const likeOpen = () => !!V && V.mo_an_tuong && !V.cong_bo_an_tuong;
const anyOpen = () => topicOpen() || likeOpen();

async function refresh() {
  if (!API) { status = 'off'; renderAll(); return; }
  try {
    const s = await get();
    V = s.video || null; status = V ? 'ready' : 'off'; loadedAt = Date.now();
  } catch { if (!V) status = 'off'; }
  if (V && me && !mine) await fetchMine(me).then(r => { mine = r; }).catch(() => {});
  renderAll();
}
const fetchMine = who => get({ a: 'vmine', ten: who.ten, team: who.team || 0, ma: who.maV || '' });

/* ---------- nhận diện người tham gia ---------- */
// Danh sách tên chia theo Team; trong mỗi Team xếp theo tên gọi (chữ cuối) cho dễ tìm
const givenName = ten => ten.trim().split(/\s+/).pop();
const byName = (a, b) => givenName(a.ten).localeCompare(givenName(b.ten), 'vi') || a.ten.localeCompare(b.ten, 'vi');
const memberKey = m => `${m.team}|${m.ten}`;
function nameOptions() {
  const current = picked || (me ? memberKey(me) : '');
  const groups = teams.map(t => `<optgroup label="Team ${pad(t.so)} · ${esc(t.mang)}">${members.filter(m => m.team === t.so).sort(byName)
    .map(m => `<option value="${esc(memberKey(m))}"${memberKey(m) === current ? ' selected' : ''}>${esc(m.ten)}${m.don_vi ? ` · ${esc(m.don_vi)}` : ''}</option>`).join('')}</optgroup>`).join('');
  const guest = V.cho_khach ? `<optgroup label="Khác"><option value="khach"${current === 'khach' ? ' selected' : ''}>Tôi không thuộc Team nào</option></optgroup>` : '';
  return `<option value="" disabled${current ? '' : ' selected'}>Chọn tên của bạn…</option>${groups}${guest}`;
}
function identForm() {
  return `<form class="tv-id" data-tv-id autocomplete="off">
    <p class="tv-id__t">Bước 1: Chọn tên của bạn</p>
    <p class="tv-msg">Chọn xong mới đến phần đoán chủ đề và bình chọn.</p>
    <select name="who" required aria-label="Tên của bạn">${nameOptions()}</select>
    ${V.cho_khach ? `<input name="ten" aria-label="Họ và tên của khách" placeholder="Họ và tên của bạn" value="${esc(guestName)}"${picked === 'khach' ? ' required' : ' hidden'}>` : ''}
    ${V.can_ma ? `<input name="ma" required aria-label="Mã tham gia" placeholder="Mã tham gia (BTC gửi)">` : ''}
    <button class="btn btn--gold btn--sm" type="submit">Tiếp tục</button>
    <p class="tv-msg tv-msg--err" role="alert">${esc(idError)}</p>
  </form>`;
}
async function identify(form) {
  const f = new FormData(form), who = String(f.get('who') || '');
  const ma = String(f.get('ma') || me?.maV || '').trim();
  idError = ''; picked = who; guestName = String(f.get('ten') || '').trim();
  const m = members.find(x => memberKey(x) === who);
  if (!m && !(who === 'khach' && guestName)) { idError = 'Hãy chọn tên của bạn trong danh sách.'; return renderAll(); }
  const cand = { ...(me || {}), ten: m ? m.ten : guestName, team: m ? m.team : 0, maV: ma };
  const btn = form.querySelector('button'); btn.disabled = true; btn.textContent = 'Đang kiểm tra…';
  try { mine = await fetchMine(cand); }
  catch (e) { idError = e.message || 'Không kết nối được, thử lại nhé.'; return renderAll(); }
  // Sheet giữ tên và Team chuẩn
  me = { ...cand, ten: mine.ten, team: mine.team, ma: cand.team === me?.team ? me?.ma || '' : '' };
  try { localStorage.setItem(ID_KEY, JSON.stringify(me)); } catch {}
  renderAll();
}
function logout() {
  me = null; mine = null; idError = ''; picked = ''; guestName = '';
  try { localStorage.removeItem(ID_KEY); } catch {}
  renderAll();
}
const hello = () => mine ? `<p class="tv-who">Bạn đang tham gia với tên <b>${esc(mine.ten)}</b>${mine.team ? ` (Team ${pad(mine.team)})` : ' (khách)'}. <button type="button" class="tv-link" data-tv-logout>Không phải bạn?</button></p>` : '';

/* ---------- bảng của từng Team ---------- */
function playerHTML(so, m) {
  const title = `Video giới thiệu Team ${pad(so)}`;
  if (!m) return `<div class="tv-empty">Video của Team đang được cập nhật.</div>`;
  if (m.kind === 'link') return `<a class="btn btn--gold btn--sm" href="${esc(m.open)}" target="_blank" rel="noopener">Mở video của Team ↗</a>`;
  const body = m.kind === 'frame'
    ? `<iframe src="${esc(m.src)}" title="${title}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>`
    : `<video src="${esc(m.src)}" controls playsinline preload="metadata" aria-label="${title}"${m.thumb ? ` poster="${esc(m.thumb)}"` : ''}></video>`;
  return `<div class="tv-frame">${body}</div><a class="tv-link tv-open" href="${esc(m.open)}" target="_blank" rel="noopener">Xem video cỡ lớn ↗</a>`;
}

function topicHTML(so) {
  const q = teamQ(so); if (!q) return '';
  if (V.cong_bo_chu_de) {
    if (!q.dap_an) return '';
    const g = mine?.doan?.[so];
    return `<div class="tv-card"><p class="tv-card__h">Chủ đề của Team</p><p class="tv-answer">${esc(q.dap_an)}</p>
      ${g ? `<p class="tv-msg ${g === q.dap_an ? 'tv-msg--ok' : ''}">${g === q.dap_an ? 'Bạn đã đoán đúng.' : `Bạn đã chọn: ${esc(g)}`}</p>` : ''}</div>`;
  }
  const card = body => `<div class="tv-card"><p class="tv-card__h">Đoán chủ đề của Team</p>${body}</div>`;
  if (!V.mo_doan_chu_de) return card('<p class="tv-msg">Phần đoán chủ đề sắp mở.</p>');
  if (!q.lua_chon) return card('<p class="tv-msg">Câu hỏi của Team này đang được chuẩn bị.</p>');
  if (!mine) return ''; // chưa chọn tên thì chưa hiện câu hỏi
  if (mine.team === so) return card('<p class="tv-msg">Đây là Team của bạn nên bạn không tham gia đoán. Hãy xem video các Team khác nhé.</p>');
  const g = mine.doan?.[so];
  if (g) return card(`<p class="tv-msg tv-msg--ok">Đã ghi nhận. Bạn chọn: <b>${esc(g)}</b></p><p class="tv-msg">Đáp án sẽ được công bố sau.</p>`);
  if (!videoOf(so)) return card('<p class="tv-msg">Câu hỏi mở khi có video của Team.</p>');
  return card(`<form class="tv-quiz" data-tv-guess="${so}">
    <p class="tv-msg">Xem xong video, theo bạn Team này làm sản phẩm gì?</p>
    ${q.lua_chon.map((o, i) => `<label class="tv-opt"><input type="radio" name="chon" value="${esc(o)}" required><span><i>${'ABCD'[i]}</i>${esc(o)}</span></label>`).join('')}
    <button class="btn btn--gold btn--sm" type="submit">Gửi đáp án</button>
    <p class="tv-msg tv-msg--err" role="alert"></p></form>`);
}

function likeHTML(so) {
  if (!likeOpen() || !mine || mine.team === so || !videoOf(so)) return '';
  const c = mine.an_tuong;
  if (c) return `<p class="tv-liked ${c === so ? 'is-me' : ''}">${c === so ? '★ Bạn đã chọn Team này là ấn tượng nhất.' : `Bạn đã chọn Team ${pad(c)} là ấn tượng nhất.`}</p>`;
  return `<div class="tv-card"><button type="button" class="btn btn--sm tv-like" data-tv-like="${so}">★ Chọn là Team ấn tượng nhất</button>
    <p class="tv-msg">Mỗi người chỉ chọn một Team và không đổi được.</p></div>`;
}

function renderPanel(force) {
  const box = $('#p-video'); if (!box) return;
  const so = +box.dataset.tv; openTeam = so;
  if (!$('.tv__player', box)) box.innerHTML = `<p class="p-h">Video giới thiệu Team</p><div class="tv__player"></div><div class="tv__act"></div>`;
  const player = $('.tv__player', box), m = videoOf(so), key = `${so}|${m?.src || m?.open || ''}`;
  if (force || player.dataset.key !== key) { player.dataset.key = key; player.innerHTML = playerHTML(so, m); } // không dựng lại khi đang xem
  const act = status === 'loading' ? '<p class="tv-msg">Đang tải phần bình chọn…</p>'
    : !V ? ''
    : (anyOpen() && !mine ? identForm() : hello()) + topicHTML(so) + likeHTML(so);
  $('.tv__act', box).innerHTML = act;
}

/* ---------- mục Challenge: lưới video + tham gia ---------- */
function tileStatus(so) {
  if (!mine) return '';
  if (mine.team === so) return '<span class="chal__tag">Team của bạn</span>';
  const bits = [];
  if (mine.doan?.[so]) bits.push('<span class="chal__tag is-done">✓ Đã đoán</span>');
  else if (topicOpen() && teamQ(so)?.lua_chon) bits.push('<span class="chal__tag is-todo">Chưa đoán</span>');
  if (mine.an_tuong === so) bits.push('<span class="chal__tag is-like">★ Ấn tượng nhất</span>');
  return bits.join('');
}
function renderGrid() {
  const grid = $('#chal-grid'); if (!grid) return;
  const have = teams.filter(t => videoOf(t.so));
  $('#chal-count').textContent = `${have.length}/${teams.length} Team đã nộp`;
  const html = [...teams].sort((a, b) => !!videoOf(b.so) - !!videoOf(a.so) || a.so - b.so).map(t => {
    const m = videoOf(t.so), label = `<span class="chal__team"><b>Team ${pad(t.so)}</b>${esc(t.mang)}</span>`;
    if (!m) return `<div class="chal__tile is-wait">${label}<span class="chal__wait">Đang chờ video</span></div>`;
    return `<button type="button" class="chal__tile chal__tile--v" data-tv-open="${t.so}" aria-label="Xem video Team ${pad(t.so)}">
      <span class="chal__thumb">${m.thumb ? `<img src="${esc(m.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span class="chal__big">${pad(t.so)}</span>
      <span class="chal__play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></span></span>
      ${label}<span class="chal__tags">${tileStatus(t.so)}</span></button>`;
  }).join('');
  if (grid.dataset.html === html) return;
  grid.dataset.html = html; grid.innerHTML = html;
  grid.querySelectorAll('img').forEach(i => i.onerror = () => i.remove());
}

function renderPlay() {
  const box = $('#chal-play'); if (!box) return;
  if (!V) { box.hidden = true; return; }
  box.hidden = false;
  const published = V.cong_bo_chu_de || V.cong_bo_an_tuong;
  if (!anyOpen() && !published) { box.innerHTML = `<p class="tv-msg">Sắp mở: xem video, đoán chủ đề và chọn Team ấn tượng nhất.</p>`; return; }
  const others = teams.filter(t => t.so !== mine?.team && videoOf(t.so));
  const quizTeams = others.filter(t => teamQ(t.so)?.lua_chon);
  const done = quizTeams.filter(t => mine?.doan?.[t.so]).length;
  const rules = [topicOpen() ? 'Bấm vào video để xem rồi đoán chủ đề (4 đáp án).' : '', likeOpen() ? 'Chọn một Team bạn thấy ấn tượng nhất.' : '', anyOpen() ? 'Không chọn được cho Team của mình.' : ''].filter(Boolean).join(' ');

  let like = '';
  if (likeOpen() && mine) like = mine.an_tuong
    ? `<p class="tv-liked is-me">★ Bạn đã chọn <b>Team ${pad(mine.an_tuong)}</b> là ấn tượng nhất.</p>`
    : others.length ? `<div class="tv-pick"><p class="tv-card__h">Team bạn thấy ấn tượng nhất</p><div class="tv-pick__row">${others.map(t => `<button type="button" class="tv-chip" data-tv-like="${t.so}"><b>Team ${pad(t.so)}</b>${esc(t.mang)}</button>`).join('')}</div></div>` : '';

  const max = Math.max(1, ...(V.an_tuong || []).map(r => r.phieu));
  const results = `${V.an_tuong ? `<div class="tv-res"><p class="tv-card__h">Phiếu Team ấn tượng nhất</p>${[...V.an_tuong].sort((a, b) => b.phieu - a.phieu || a.so - b.so).map(r => `<div class="tv-bar"><span>Team ${pad(r.so)}</span><i style="--w:${r.phieu / max * 100}%"></i><b>${r.phieu}</b></div>`).join('')}</div>` : ''}
    ${V.bxh ? `<div class="tv-res"><p class="tv-card__h">Đoán chủ đề giỏi nhất</p>${V.bxh.length ? `<ol class="tv-lead">${V.bxh.slice(0, 10).map(r => `<li><span class="tv-lead__r">${r.hang}</span><span>${esc(r.ten)}${r.team ? ` <small>Team ${pad(r.team)}</small>` : ''}</span><b>${r.dung}/${r.tong}</b></li>`).join('')}</ol>` : '<p class="tv-msg">Chưa có lượt đoán.</p>'}</div>` : ''}`;

  box.innerHTML = `
    <div class="tv-top"><p class="tv-card__h">Xem video · Đoán chủ đề · Bình chọn</p><span class="tv-count"><b>${V.so_nguoi}</b> người đã tham gia</span></div>
    ${rules ? `<p class="tv-msg">${rules}</p>` : ''}
    ${anyOpen() && !mine ? identForm() : hello()}
    ${topicOpen() && mine && quizTeams.length ? `<p class="tv-progress">Bạn đã đoán <b>${done}/${quizTeams.length}</b> Team.</p>` : ''}
    ${like}
    ${published ? `<div class="tv-results">${results}</div>` : ''}`;
}

function renderAll() {
  // giữ nguyên ô đang gõ nếu người dùng đang nhập tên
  const typing = document.activeElement?.closest?.('[data-tv-id]');
  renderGrid();
  if (!typing || idError || mine) { renderPlay(); if (openTeam) renderPanel(); }
}

/* ---------- gửi lựa chọn ---------- */
async function send(body, el, msg) {
  el.disabled = true; const old = el.textContent; el.textContent = 'Đang gửi…';
  const r = await post({ ...body, ten: mine.ten, team: mine.team, ma: me?.maV || '' }).catch(() => ({ ok: false, loi: 'Không gửi được, kiểm tra mạng rồi thử lại.' }));
  if (!r.ok && !r.da_chon) { el.disabled = false; el.textContent = old; msg(r.loi || 'Không lưu được, thử lại nhé.'); return null; }
  return r;
}
async function guess(form) {
  const so = +form.dataset.tvGuess, chon = new FormData(form).get('chon');
  if (!chon || !confirm(`Gửi đáp án cho Team ${pad(so)}?\n\n${chon}\n\nMỗi Team chỉ trả lời một lần.`)) return;
  const r = await send({ a: 'doan_chu_de', team_doan: so, chon }, form.querySelector('button'), t => { form.querySelector('.tv-msg--err').textContent = t; });
  if (!r) return;
  mine = { ...mine, doan: { ...mine.doan, [so]: r.da_chon || chon } };
  renderAll(); refresh();
}
async function like(btn) {
  const so = +btn.dataset.tvLike;
  if (!confirm(`Chọn Team ${pad(so)} là Team ấn tượng nhất?\n\nMỗi người chỉ chọn một lần.`)) return;
  const r = await send({ a: 'an_tuong', team_chon: so }, btn, t => alert(t));
  if (!r) return;
  mine = { ...mine, an_tuong: r.da_chon || so };
  renderAll(); refresh();
}

function bind() {
  document.addEventListener('submit', e => {
    if (e.target.matches('[data-tv-id]')) { e.preventDefault(); identify(e.target); }
    if (e.target.matches('[data-tv-guess]')) { e.preventDefault(); guess(e.target); }
  });
  document.addEventListener('change', e => {
    if (!e.target.matches('[data-tv-id] select[name="who"]')) return;
    picked = e.target.value;
    const guest = e.target.form.querySelector('input[name="ten"]');
    if (guest) { guest.hidden = picked !== 'khach'; guest.required = !guest.hidden; }
  });
  document.addEventListener('click', e => {
    const open = e.target.closest('[data-tv-open]');
    if (open) {
      document.dispatchEvent(new CustomEvent('hk:open-team', { detail: { so: +open.dataset.tvOpen } }));
      requestAnimationFrame(() => { const body = $('#panel-body'), box = $('#p-video'); if (body && box) body.scrollTop = box.offsetTop - 12; });
      return;
    }
    const l = e.target.closest('[data-tv-like]'); if (l && mine) return like(l);
    if (e.target.closest('[data-tv-logout]')) logout();
  });
  document.addEventListener('hk:team', () => { renderPanel(true); if (API && Date.now() - loadedAt > 60000 && status !== 'loading') refresh(); });
  document.addEventListener('hk:team-close', () => { openTeam = 0; const p = $('#p-video .tv__player'); if (p) { p.innerHTML = ''; p.dataset.key = ''; } }); // dừng video
}

(async function () {
  bind(); // gắn ngay để bảng Team mở sớm vẫn có video
  let ch = {}, cfg = {};
  try { teams = (await load('data/teams.json')).doi || []; } catch (err) { console.warn('[video]', err); return; }
  try { ch = await load('data/challenge.json'); } catch {}
  try { cfg = await load('data/config.json'); } catch {}
  members = teams.flatMap(t => t.thanh_vien.map(m => ({ ten: m.ten, don_vi: m.don_vi, team: t.so })));
  fallback = new Map((ch.videos || []).map(v => [+v.team, v])); // dự phòng: link ghi thẳng trong data/challenge.json
  API = cfg.sheet_url || '';
  try { me = JSON.parse(localStorage.getItem(ID_KEY) || 'null'); if (me && !me.ten) me = null; if (me?.choices) me = null; } catch { me = null; }
  renderAll();
  await refresh();
})();
