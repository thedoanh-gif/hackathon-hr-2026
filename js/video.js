// Video giới thiệu Team · Đoán chủ đề (4 đáp án) · Team ấn tượng nhất. Thêm ngày 30/11/2026.
// Video hiện trong bảng của từng Team (xem và đoán chủ đề ở đó); ở mục Challenge chọn Team ấn tượng trên thẻ.
// Link video, câu hỏi, đáp án và phiếu nằm trong Google Sheet (config.json > sheet_url). Xem HUONG-DAN-VIDEO.md.
// Trang công khai KHÔNG biết đáp án đúng cho tới khi BTC bật công bố trong Sheet.

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ID_KEY = 'hk_nguoi_choi';      // dùng chung với phần Dự đoán: chọn tên một lần
const CHOICE_KEY = 'hk_video_phieu';  // lựa chọn đã gửi, để lần mở sau hiện đúng ngay
const OPEN_KEY = 'hk_binh_chon_mo';   // lần trước phần bình chọn có mở không
const SKIP_KEY = 'hk_chi_xem';        // đã chọn "chỉ xem" trong lần truy cập này

let teams = [], members = [], fallback = new Map(), API = '';
let V = null;          // trạng thái từ Google Sheet; null = chưa có
let status = 'loading'; // loading | ready | off
let me = null, mine = null, loadedAt = 0, openTeam = 0;
let idError = '', picked = '', guestName = '', typedCode = '', checking = false, skipped = false;
let sent = { doan: {}, an_tuong: 0, du_doan: 0 }, syncing = '', modal = null, vote = null;
let winTeam = 0;      // Team thắng Challenge #2 (data/challenge.json > challenge2.ket_qua.team_thang)

const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const drop = k => { try { localStorage.removeItem(k); } catch {} };
const skipStore = v => { try { if (v === undefined) return sessionStorage.getItem(SKIP_KEY) === '1'; v ? sessionStorage.setItem(SKIP_KEY, '1') : sessionStorage.removeItem(SKIP_KEY); } catch {} return false; };
// Chỉ ghi lại khi nội dung đổi, và giữ đáp án đang chọn dở khi phải vẽ lại (vd. vừa gửi câu của Team khác)
const paint = (el, html) => {
  if (el.__html === html) return;
  const keep = [...el.querySelectorAll('[data-tv-guess] input:checked')].map(i => [i.form.dataset.tvGuess, i.value]);
  el.__html = html; el.innerHTML = html;
  keep.forEach(([so, v]) => el.querySelectorAll(`[data-tv-guess="${so}"] input`).forEach(i => { if (i.value === v) i.checked = true; }));
};

async function load(p) {
  const pre = window.__HK_DATA__?.[p]; if (pre) return structuredClone(pre);
  const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok) throw new Error(p); return r.json();
}

/* ---------- gọi Apps Script ---------- */
async function get(params = {}) {
  const q = new URLSearchParams(params).toString();
  const r = await fetch(API + (q ? (API.includes('?') ? '&' : '?') + q : ''), { redirect: 'follow' });
  const j = await r.json(); if (!j.ok) throw Object.assign(new Error(j.loi || 'Lỗi máy chủ'), { server: true }); return j;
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
const topicOpen = () => !!V && V.mo_doan_chu_de && !V.cong_bo_chu_de && !V.het_han;
const likeOpen = () => !!V && V.mo_an_tuong && !V.cong_bo_an_tuong && !V.het_han;
const anyOpen = () => topicOpen() || likeOpen();

async function refresh() {
  if (!API) { status = 'off'; renderAll(); return; }
  const again = loadedAt > 0; // lần đầu, lựa chọn cũ đã được tải song song
  try {
    const s = await get();
    V = s.video || null; status = V ? 'ready' : 'off'; loadedAt = Date.now();
    write(OPEN_KEY, anyOpen());
  } catch { if (!V) status = 'off'; }
  renderAll();
  if (again) await sync();
}
const fetchMine = who => get({ a: 'vmine', ten: who.ten, team: who.team || 0, ma: who.maV || '' });

/* ---------- nhận diện người tham gia ---------- */
// Danh sách tên chia theo Team; trong mỗi Team xếp theo tên gọi (chữ cuối) cho dễ tìm
const givenName = ten => ten.trim().split(/\s+/).pop();
const byName = (a, b) => givenName(a.ten).localeCompare(givenName(b.ten), 'vi') || a.ten.localeCompare(b.ten, 'vi');
const memberKey = m => `${m.team}|${m.ten}`;
function nameOptions() {
  const current = picked;
  const groups = teams.map(t => `<optgroup label="Team ${pad(t.so)} · ${esc(t.mang)}">${members.filter(m => m.team === t.so).sort(byName)
    .map(m => `<option value="${esc(memberKey(m))}"${memberKey(m) === current ? ' selected' : ''}>${esc(m.ten)}${m.don_vi ? ` · ${esc(m.don_vi)}` : ''}</option>`).join('')}</optgroup>`).join('');
  const guest = V?.cho_khach ? `<optgroup label="Khác"><option value="khach"${current === 'khach' ? ' selected' : ''}>Tôi không thuộc Team nào</option></optgroup>` : '';
  return `<option value="" disabled${current ? '' : ' selected'}>Chọn tên của bạn…</option>${groups}${guest}`;
}
function identForm() {
  return `<form class="tv-id" data-tv-id autocomplete="off">
    <p class="tv-id__t" id="tv-modal-t">Bạn là ai?</p>
    <p class="tv-msg">Chọn tên của bạn để đoán chủ đề và bình chọn Team. Tên được lưu trên máy này.</p>
    <select name="who" required aria-label="Tên của bạn">${nameOptions()}</select>
    ${V?.cho_khach ? `<input name="ten" aria-label="Họ và tên của khách" placeholder="Họ và tên của bạn" value="${esc(guestName)}"${picked === 'khach' ? ' required' : ' hidden'}>` : ''}
    ${V?.can_ma ? `<input name="ma" required aria-label="Mã tham gia" placeholder="Mã tham gia (BTC gửi)" value="${esc(typedCode)}">` : ''}
    <button class="btn btn--gold" type="submit"${checking ? ' disabled' : ''}>${checking ? 'Đang kiểm tra…' : 'Xác nhận'}</button>
    <p class="tv-msg tv-msg--err" role="alert">${esc(idError)}</p>
    <button type="button" class="tv-link tv-id__skip" data-tv-skip>Tôi chỉ xem, không bình chọn</button>
  </form>`;
}
const norm = s => String(s || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const personKey = p => `${p.team || 0}|${norm(p.ten)}`;
const announce = () => document.dispatchEvent(new CustomEvent('hk:identity', { detail: { from: 'video' } }));
function use(person) {
  me = person; write(ID_KEY, me); sent = { doan: {}, an_tuong: 0, du_doan: 0 };
  const saved = read(CHOICE_KEY), old = saved?.k === personKey(me) ? saved : null;
  mine = { ten: me.ten, team: me.team, doan: old?.doan || {}, an_tuong: old?.an_tuong || 0, du_doan: old?.du_doan || 0 };
}
const keepChoices = () => { if (mine) write(CHOICE_KEY, { k: personKey(mine), doan: mine.doan, an_tuong: mine.an_tuong, du_doan: mine.du_doan }); };
function accept(r) { // câu trả lời của Sheet là chuẩn, cộng thêm lựa chọn vừa gửi trong lúc chờ
  mine = { ...r, doan: { ...r.doan, ...sent.doan }, an_tuong: r.an_tuong || sent.an_tuong, du_doan: (r.an_tuong ? r.du_doan : sent.du_doan) || 0 };
  me = { ...me, ten: r.ten, team: r.team }; write(ID_KEY, me); keepChoices();
}
// Tên đã lưu trên máy (chọn ở đây hoặc nhập ở phần Dự đoán): vào thẳng, không hỏi lại
function restore() {
  const s = read(ID_KEY); if (!s?.ten || s.choices) return;
  const hits = members.filter(m => norm(m.ten) === norm(s.ten));
  const m = hits.find(h => h.team === s.team) || (hits.length === 1 ? hits[0] : null);
  if (!m && hits.length) return; // trùng tên mà chưa rõ Team: chọn lại
  use({ ...s, ten: m ? m.ten : s.ten, team: m ? m.team : 0 });
}
// Tải lựa chọn đã gửi, chạy ngầm để không phải chờ
async function sync() {
  if (!me || !API) return;
  const key = personKey(me); if (syncing === key) return; syncing = key;
  try {
    const r = await fetchMine(me);
    if (me && personKey(me) === key) { accept(r); renderAll(); }
  } catch (e) {
    if (e.server && me && personKey(me) === key) { forget(); idError = e.message; announce(); renderAll(); }
  } finally { if (syncing === key) syncing = ''; }
}
async function identify(form) {
  if (checking) return;
  const f = new FormData(form), who = String(f.get('who') || '');
  picked = who; guestName = String(f.get('ten') || '').trim(); typedCode = String(f.get('ma') || '').trim();
  const m = members.find(x => memberKey(x) === who);
  if (!m && !(who === 'khach' && guestName)) { idError = 'Hãy chọn tên của bạn trong danh sách.'; return renderAll(); }
  const person = { ten: m ? m.ten : guestName, team: m ? m.team : 0, maV: typedCode, ma: '' };
  idError = '';
  if (V?.can_ma) { // có mã tham gia: kiểm tra mã xong mới cho vào
    checking = true; renderAll();
    try { const r = await fetchMine(person); use(person); accept(r); announce(); }
    catch (e) { idError = e.server ? e.message : 'Không kết nối được, thử lại nhé.'; }
    checking = false; return renderAll();
  }
  use(person); announce(); renderAll(); sync();
}
function forget() {
  me = null; mine = null; idError = ''; picked = ''; guestName = ''; typedCode = ''; skipped = false;
  sent = { doan: {}, an_tuong: 0, du_doan: 0 }; drop(ID_KEY); drop(CHOICE_KEY); skipStore(false);
  if (modal) modal.dataset.key = '';
}
function logout() { forget(); announce(); renderAll(); }
function skip() { skipped = true; skipStore(true); renderAll(); }
function askName() { skipped = false; skipStore(false); renderModal(); }

/* ---------- hộp chọn tên khi mở trang ---------- */
const otherPage = () => /^#(quan-tri|cham-diem)/.test(location.hash); // quản trị, chấm điểm: không hỏi tên
const needName = () => !!API && !mine && !skipped && !otherPage() && (V ? anyOpen() : status !== 'off' && read(OPEN_KEY) !== false);
function renderModal() {
  if (!members.length) return;
  if (!needName()) { if (modal?.open) modal.close(); return; }
  if (!modal) {
    modal = newDialog('tv-modal', 'tv-modal-t');
    modal.addEventListener('cancel', e => { e.preventDefault(); skip(); });
    modal.addEventListener('close', () => { if (!modal.open && needName()) skip(); }); // bấm Esc hai lần
  }
  const key = JSON.stringify([!!V?.can_ma, !!V?.cho_khach, idError, checking]);
  if (modal.dataset.key !== key) { modal.dataset.key = key; modal.innerHTML = identForm(); }
  if (!modal.open) modal.showModal();
}
function newDialog(cls, label) {
  const d = document.createElement('dialog'); d.className = cls; d.setAttribute('aria-labelledby', label);
  document.body.append(d); return d;
}
const namePrompt = () => `<div class="tv-card tv-ask"><p class="tv-msg">Chọn tên của bạn để đoán chủ đề và bình chọn.</p><button type="button" class="btn btn--gold btn--sm" data-tv-pickname>Chọn tên</button></div>`;
const hello = () => mine ? `<p class="tv-who">Bạn đang tham gia với tên <b>${esc(mine.ten)}</b>${mine.team ? ` (Team ${pad(mine.team)})` : ' (khách)'}. <button type="button" class="tv-link" data-tv-logout>Không phải bạn?</button></p>` : '';

/* ---------- bảng của từng Team ---------- */
function playerHTML(m, title, empty, linkText) {
  if (!m) return `<div class="tv-empty">${empty}</div>`;
  if (m.kind === 'link') return `<a class="btn btn--gold btn--sm" href="${esc(m.open)}" target="_blank" rel="noopener">${linkText} ↗</a>`;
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
  if (V.het_han) { const g = mine?.doan?.[so]; return card(g ? `<p class="tv-msg tv-msg--ok">Đã ghi nhận. Bạn chọn: <b>${esc(g)}</b></p><p class="tv-msg">Đã hết hạn. Đáp án sẽ được công bố sau.</p>` : '<p class="tv-msg">Đã hết hạn bình chọn.</p>'); }
  if (!V.mo_doan_chu_de) return card('<p class="tv-msg">Phần đoán chủ đề sắp mở.</p>');
  if (!q.lua_chon) return card('<p class="tv-msg">Câu hỏi của Team này đang được chuẩn bị.</p>');
  if (!mine) return ''; // chưa chọn tên thì chưa hiện câu hỏi
  if (mine.team === so) return card('<p class="tv-msg">Đây là Team của bạn nên bạn không tham gia đoán. Hãy xem video các Team khác nhé.</p>');
  const g = mine.doan?.[so];
  if (g) return card(`<p class="tv-msg tv-msg--ok">Đã ghi nhận. Bạn chọn: <b>${esc(g)}</b></p><p class="tv-msg">Đáp án sẽ được công bố sau.</p>`);
  if (!videoOf(so)) return card('<p class="tv-msg">Câu hỏi mở khi có video của Team.</p>');
  return card(quizForm(so, q, '<p class="tv-msg">Xem xong video, theo bạn Team này làm sản phẩm gì?</p>'));
}
// Biểu mẫu 4 đáp án trong bảng của Team
const quizForm = (so, q, intro = '') => `<form class="tv-quiz" data-tv-guess="${so}">
    ${intro}
    ${q.lua_chon.map((o, i) => `<label class="tv-opt"><input type="radio" name="chon" value="${esc(o)}" required><span><i>${'ABCD'[i]}</i>${esc(o)}</span></label>`).join('')}
    <button class="btn btn--gold btn--sm" type="submit">Gửi đáp án</button>
    <p class="tv-msg tv-msg--err" role="alert"></p></form>`;

function likeHTML(so) {
  const c = mine?.an_tuong;
  if (!mine || (!c && (!likeOpen() || mine.team === so || !videoOf(so)))) return '';
  if (c) return `<p class="tv-liked ${c === so ? 'is-me' : ''}">${c === so ? '★ Bạn đã chọn Team này là ấn tượng nhất.' : `Bạn đã chọn Team ${pad(c)} là ấn tượng nhất.`}${mine.du_doan ? ` Bạn đoán có ${mine.du_doan} người chọn Team đó.` : ''}</p>`;
  return `<div class="tv-card"><button type="button" class="btn btn--sm tv-like" data-tv-like="${so}">★ Chọn là Team ấn tượng nhất</button>
    <p class="tv-msg">Chọn một Team và đoán số người chọn giống bạn. Gửi rồi không đổi được.</p></div>`;
}

function renderPanel(force) {
  const box = $('#p-video'); if (!box) return;
  const so = +box.dataset.tv; openTeam = so;
  if (!$('.tv__player', box)) box.innerHTML = `<p class="p-h">Video giới thiệu Team</p><div class="tv__player"></div><div class="tv__act"></div>`;
  const player = $('.tv__player', box), m = videoOf(so), key = `${so}|${m?.src || m?.open || ''}`;
  if (force || player.dataset.key !== key) { player.dataset.key = key; player.innerHTML = playerHTML(m, `Video giới thiệu Team ${pad(so)}`, 'Video của Team đang được cập nhật.', 'Mở video của Team'); } // không dựng lại khi đang xem
  const act = status === 'loading' ? '<p class="tv-msg">Đang tải phần bình chọn…</p>'
    : !V ? ''
    : (anyOpen() && !mine ? namePrompt() : hello()) + topicHTML(so) + likeHTML(so);
  paint($('.tv__act', box), act);
}

/* ---------- mục Challenge: lưới video, chọn Team ấn tượng ngay trên thẻ ---------- */
function tileStatus(so) {
  if (!mine) return '';
  if (mine.team === so) return '<span class="chal__tag">Team của bạn</span>';
  if (mine.doan?.[so]) return '<span class="chal__tag is-done">✓ Đã đoán</span>';
  return topicOpen() && teamQ(so)?.lua_chon ? '<span class="chal__tag is-todo">Chưa đoán</span>' : '';
}
// Nút chọn ấn tượng: ẩn với Team của mình và sau khi đã chọn; chưa chọn tên thì bấm vào sẽ hỏi tên
function likeButton(so) {
  if (mine?.an_tuong === so) return `<span class="chal__liked">★ Ấn tượng nhất của bạn</span>${mine.du_doan ? `<span class="chal__guess">Bạn đoán: <b>${mine.du_doan}</b> người chọn</span>` : ''}`;
  if (!likeOpen() || mine?.an_tuong || (mine && mine.team === so)) return '';
  return `<button type="button" class="chal__like" data-tv-like="${so}" aria-label="Chọn Team ${pad(so)} là ấn tượng nhất">☆ Chọn ấn tượng nhất</button>`;
}
function renderGrid() {
  const grid = $('#chal-grid'); if (!grid) return;
  const have = teams.filter(t => videoOf(t.so));
  $('#chal-count').textContent = `${have.length}/${teams.length} Team đã nộp`;
  const html = [...teams].sort((a, b) => !!videoOf(b.so) - !!videoOf(a.so) || (b.so === winTeam) - (a.so === winTeam) || a.so - b.so).map(t => {
    const m = videoOf(t.so), label = `<span class="chal__team"><b>Team ${pad(t.so)}</b>${esc(t.mang)}</span>`;
    if (!m) return `<div class="chal__tile is-wait">${label}<span class="chal__wait">Đang chờ video</span></div>`;
    const liked = mine?.an_tuong === t.so, win = t.so === winTeam;
    return `<article class="chal__tile chal__tile--v${liked ? ' is-liked' : ''}${win ? ' is-win' : ''}">
      <button type="button" class="chal__open" data-tv-open="${t.so}" aria-label="Xem video Team ${pad(t.so)}">
      <span class="chal__thumb">${m.thumb ? `<img src="${esc(m.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span class="chal__big">${pad(t.so)}</span>
      <span class="chal__play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></span>
      ${liked ? '<span class="chal__star" aria-hidden="true">★</span>' : ''}${win ? '<span class="chal__win">🏆 Video ấn tượng nhất</span>' : ''}</span>
      ${label}</button>${win ? '<a class="chal__winlink" href="#vinh-danh">Xem vinh danh Challenge #2 →</a>' : ''}
      <div class="chal__foot">${tileStatus(t.so)}${likeButton(t.so)}</div></article>`;
  }).join('');
  if (grid.dataset.html === html) return;
  grid.dataset.html = html; grid.innerHTML = html;
  grid.querySelectorAll('img').forEach(i => i.onerror = () => i.remove());
}

// Dòng phía trên lưới video: đang tham gia với tên nào, bấm vào đâu
function renderWho() {
  const box = $('#chal-who'); if (!box) return;
  if (!V || !anyOpen()) { paint(box, ''); return; }
  const hint = [topicOpen() ? 'Bấm vào video để xem và đoán chủ đề.' : '', likeOpen() && !mine?.an_tuong ? 'Bấm ☆ dưới một video để chọn Team ấn tượng nhất và đoán số người chọn giống bạn.' : '', 'Không chọn được cho Team của mình.'].filter(Boolean).join(' ');
  paint(box, `<p class="tv-msg">${hint}</p>${mine ? hello() : namePrompt()}`);
}

// "12h00 Thứ Sáu, 04/12/2026", luôn theo giờ Việt Nam
function dueText(iso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${+p.hour}h${p.minute} ${p.weekday}, ${p.day}/${p.month}/${p.year}`;
}
function timeLeft() {
  const ms = Date.parse(V?.han) - Date.now(); if (!(ms > 0)) return '';
  const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60;
  return d ? `Còn ${d} ngày ${h} giờ` : h ? `Còn ${h} giờ ${m} phút` : `Còn ${m || 1} phút`;
}
// Trang để mở lâu: cập nhật đếm ngược; vừa qua hạn thì hỏi lại máy chủ để đóng phần bình chọn
let askedAtDue = false;
function tick() {
  if (!V?.han || V.het_han) return;
  if (!askedAtDue && Date.now() > Date.parse(V.han)) { askedAtDue = true; refresh(); } else renderPlay();
}

// Challenge 2: dòng số người tham gia; bảng kết quả dưới lưới video khi BTC công bố
function renderPlay() {
  const count = $('#c2-count'), box = $('#chal-play');
  const published = !!V && (V.cong_bo_chu_de || V.cong_bo_an_tuong);
  if (count) count.textContent = !V ? '' : anyOpen() ? [timeLeft(), `${V.so_nguoi} người đã tham gia`].filter(Boolean).join(' · ') : published ? 'Đã đóng, xem kết quả bên dưới' : V.het_han ? `Đã hết hạn · ${V.so_nguoi} người đã tham gia` : 'Phần đoán và bình chọn sắp mở';
  const due = $('#c2-due'); if (due && V?.han) due.textContent = dueText(V.han); // hạn lấy theo Google Sheet
  if (!box) return;
  box.hidden = !published; if (!published) return;
  const max = Math.max(1, ...(V.an_tuong || []).map(r => r.phieu));
  const prize = V.giai_binh_chon;
  const results = `${V.an_tuong ? `<div class="tv-res"><p class="tv-card__h">Phiếu Team ấn tượng nhất</p>${[...V.an_tuong].sort((a, b) => b.phieu - a.phieu || a.so - b.so).map(r => `<div class="tv-bar"><span>Team ${pad(r.so)}</span><i style="--w:${r.phieu / max * 100}%"></i><b>${r.phieu}</b></div>`).join('')}</div>` : ''}
    ${V.bxh ? `<div class="tv-res"><p class="tv-card__h">Đoán chủ đề giỏi nhất</p>${V.bxh.length ? `<ol class="tv-lead">${V.bxh.slice(0, 10).map(r => `<li><span class="tv-lead__r">${r.hang}</span><span>${esc(r.ten)}${r.team ? ` <small>Team ${pad(r.team)}</small>` : ''}</span><b>${r.dung}/${r.tong}</b></li>`).join('')}</ol>` : '<p class="tv-msg">Chưa có lượt đoán.</p>'}</div>` : ''}
    ${prize ? `<div class="tv-res"><p class="tv-card__h">Bình chọn đúng, đoán gần nhất</p>${prize.length ? `<ol class="tv-lead">${prize.map(r => `<li><span class="tv-lead__r">${r.hang}</span><span>${esc(r.ten)}${r.team ? ` <small>Team ${pad(r.team)}</small>` : ''}<small class="tv-lead__d">Chọn Team ${pad(r.chon)} · đoán ${r.du_doan}, thực tế ${r.thuc_te}</small></span></li>`).join('')}</ol>` : '<p class="tv-msg">Chưa có ai chọn đúng và gửi số dự đoán.</p>'}</div>` : ''}`;
  paint(box, `<div class="tv-results">${results}</div>`);
}

// Video của Challenge 2: điền link vào data/challenge.json > challenge2.video
function setupC2(c) {
  const box = $('#c2-video'), m = media(c?.video, c?.poster);
  if (box && m) box.innerHTML = playerHTML(m, 'Video Challenge #2', '', 'Mở video Challenge #2');
}

function renderAll() { renderGrid(); renderWho(); renderPlay(); if (openTeam) renderPanel(); renderModal(); }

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
  if (!r || !mine) return;
  sent.doan[so] = r.da_chon || chon;
  mine = { ...mine, doan: { ...mine.doan, [so]: sent.doan[so] } }; keepChoices();
  renderAll(); refresh();
}
// Chọn Team ấn tượng: nhập luôn số người mình đoán cũng chọn Team đó, rồi mới gửi
function openVote(so) {
  if (!vote) vote = newDialog('tv-modal tv-vote', 'tv-vote-t');
  const max = V?.cho_khach ? 999 : members.filter(m => m.team !== so).length; // không ai chọn được Team mình
  vote.innerHTML = `<form class="tv-voteform" data-tv-vote="${so}" novalidate>
    <p class="tv-id__t" id="tv-vote-t">★ Team ${pad(so)} ấn tượng nhất</p>
    <p class="tv-vote__crit">Tiêu chí tham khảo: Sáng tạo · Chất lượng truyền tải · Rõ ràng · Độ khó</p>
    <label for="tv-du">Bạn đoán có bao nhiêu người chọn Team này (tính cả bạn)?</label>
    <input id="tv-du" name="du_doan" type="number" inputmode="numeric" min="1" max="${max}" step="1" placeholder="Nhập số người, từ 1 đến ${max}" autofocus>
    <p class="tv-msg">Thưởng cho người chọn đúng Team được bình chọn nhiều nhất và đoán gần số này nhất. Mỗi người chỉ gửi một lần, không đổi được.</p>
    <p class="tv-msg tv-msg--err" role="alert"></p>
    <button class="btn btn--gold" type="submit">Gửi bình chọn</button>
    <button type="button" class="tv-link" data-tv-cancel>Huỷ</button></form>`;
  vote.showModal();
}
async function like(form) {
  const so = +form.dataset.tvVote, input = form.elements.du_doan, du = Number(input.value), max = +input.max;
  const err = t => { form.querySelector('.tv-msg--err').textContent = t; };
  if (!mine) return vote.close();
  if (!(Number.isInteger(du) && du >= 1 && du <= max)) { err(`Hãy nhập một số nguyên từ 1 đến ${max}.`); return input.focus(); }
  err('');
  const r = await send({ a: 'an_tuong', team_chon: so, du_doan: du }, form.querySelector('[type="submit"]'), err);
  if (!r || !mine) return;
  sent.an_tuong = r.da_chon || so; sent.du_doan = r.da_chon ? r.du_doan || 0 : du;
  mine = { ...mine, an_tuong: sent.an_tuong, du_doan: sent.du_doan }; keepChoices();
  if (form.isConnected) vote.close();
  renderAll(); refresh();
}

function bind() {
  document.addEventListener('submit', e => {
    if (e.target.matches('[data-tv-id]')) { e.preventDefault(); identify(e.target); }
    if (e.target.matches('[data-tv-guess]')) { e.preventDefault(); guess(e.target); }
    if (e.target.matches('[data-tv-vote]')) { e.preventDefault(); like(e.target); }
  });
  document.addEventListener('change', e => {
    if (!e.target.matches('[data-tv-id] select[name="who"]')) return;
    picked = e.target.value;
    const guest = e.target.form.querySelector('input[name="ten"]');
    if (guest) { guest.hidden = picked !== 'khach'; guest.required = !guest.hidden; }
  });
  document.addEventListener('input', e => {
    if (!e.target.closest?.('[data-tv-id]')) return;
    if (e.target.name === 'ten') guestName = e.target.value;
    if (e.target.name === 'ma') typedCode = e.target.value;
  });
  addEventListener('hashchange', renderModal);
  // Phần Dự đoán nhập hoặc đổi tên thì phần video theo luôn
  document.addEventListener('hk:identity', e => {
    if (e.detail?.from === 'video' || !members.length) return;
    if (!read(ID_KEY)) { forget(); } else { restore(); sync(); }
    renderAll();
  });
  document.addEventListener('click', e => {
    const open = e.target.closest('[data-tv-open]');
    if (open) {
      document.dispatchEvent(new CustomEvent('hk:open-team', { detail: { so: +open.dataset.tvOpen } }));
      requestAnimationFrame(() => { const body = $('#panel-body'), box = $('#p-video'); if (body && box) body.scrollTop = box.offsetTop - 12; });
      return;
    }
    const l = e.target.closest('[data-tv-like]'); if (l) return mine ? openVote(+l.dataset.tvLike) : askName();
    if (e.target.closest('[data-tv-cancel]')) return vote.close();
    if (e.target.closest('[data-tv-logout]')) return logout();
    if (e.target.closest('[data-tv-skip]')) return skip();
    if (e.target.closest('[data-tv-pickname]')) askName();
  });
  document.addEventListener('hk:team', () => { renderPanel(true); if (API && Date.now() - loadedAt > 60000 && status !== 'loading') refresh(); });
  document.addEventListener('hk:team-close', () => { openTeam = 0; const p = $('#p-video .tv__player'); if (p) { p.innerHTML = ''; p.dataset.key = ''; } }); // dừng video
}

(async function () {
  bind(); // gắn ngay để bảng Team mở sớm vẫn có video
  let ch = {}, cfg = {};
  try { teams = (await load('data/teams.json')).doi || []; } catch (err) { console.warn('[video]', err); return; }
  try { ch = await load('data/challenge.json'); } catch {}
  setupC2(ch.challenge2);
  winTeam = +ch.challenge2?.ket_qua?.team_thang || 0;
  try { cfg = await load('data/config.json'); } catch {}
  members = teams.flatMap(t => t.thanh_vien.map(m => ({ ten: m.ten, don_vi: m.don_vi, team: t.so })));
  fallback = new Map((ch.videos || []).map(v => [+v.team, v])); // dự phòng: link ghi thẳng trong data/challenge.json
  API = cfg.sheet_url || '';
  skipped = skipStore();
  restore();
  renderAll(); // hộp chọn tên hiện ngay, không chờ máy chủ
  sync();
  await refresh();
  setInterval(tick, 30e3);
})();
