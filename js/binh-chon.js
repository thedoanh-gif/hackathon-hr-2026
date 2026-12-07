// Bình chọn Team ngày HR Day (Supabase).
// - Người bầu: chọn tên một lần (tên gắn với máy, mỗi máy một tên), chạm Team đã mở để bầu,
//   đổi phiếu được tới khi BTC đóng. Không hiện số phiếu. BTC gỡ khóa được nếu chọn nhầm.
// - BTC: mở bằng đường link …#btc-binh-chon, nhập mật khẩu, bật/tắt từng Team theo thứ tự trình bày.
// - Cấu hình: data/config.json → supabase_url, supabase_anon, thu_tu_trinh_bay.
// - Xem thử không cần Supabase: thêm ?demo-binh-chon vào đường link.
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ME_KEY = 'hk_binh_chon_me', PASS_KEY = 'hk_binh_chon_btc', MAY_KEY = 'hk_may';
const read = (k, s = localStorage) => { try { return JSON.parse(s.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v, s = localStorage) => { try { v == null ? s.removeItem(k) : s.setItem(k, JSON.stringify(v)); } catch {} };
const shortArea = m => String(m || '').replace(/ trang trại$/i, '');
const BGK = 0; // nhóm Ban giám khảo trong danh sách tên (team = 0)
// Vị trí 9 Team trong mạng lưới (% của khung), theo bố cục chòm sao ở mục Các Team.
const POS = { 1: [22, 30], 2: [44, 15], 3: [84, 28], 4: [16, 68], 5: [62, 58], 6: [37, 50], 7: [44, 85], 8: [82, 74], 9: [62, 34] };
const EDGES = [[1, 2], [2, 9], [9, 3], [1, 6], [6, 9], [6, 5], [5, 8], [3, 8], [4, 6], [4, 7], [7, 5], [2, 6], [9, 5]];

let api, teams = [], order = [], members = [], st = { open: {}, dong: false, cong_bo: false }, me = null, toastT, pending = null, adminFilter = 'all';
// Mã máy: chuỗi ngẫu nhiên lưu trên trình duyệt; server gắn tên với mã này.
function may() {
  let k = read(MAY_KEY);
  if (!k || String(k).length < 16) { k = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36) + Math.random().toString(36).slice(2)); write(MAY_KEY, k); }
  return k;
}

/* ---------- Kết nối ---------- */
function supabaseApi(url, key) {
  const H = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const rpc = async (fn, args = {}) => {
    let r; try { r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(args) }); }
    catch { throw new Error('Không kết nối được máy chủ bình chọn. Kiểm tra mạng (wifi/4G) rồi tải lại trang.'); }
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(j?.message || 'Không kết nối được máy chủ bình chọn.');
    return j;
  };
  const get = async path => { const r = await fetch(`${url}/rest/v1/${path}`, { headers: H }); if (!r.ok) throw new Error('Không tải được trạng thái.'); return r.json(); };
  return {
    rpc,
    async state() {
      const [ts, s] = await Promise.all([get('hk_team_state?select=team,mo'), get('hk_settings?select=dong,cong_bo')]);
      const open = {}; ts.forEach(t => { if (t.mo) open[t.team] = true; });
      return { open, dong: !!s[0]?.dong, cong_bo: !!s[0]?.cong_bo };
    },
    async live(onChange) { // realtime; nếu không được thì chỉ hỏi lại định kỳ
      try {
        await loadScript('vendor/supabase/supabase.js?v=2.120.0');
        const client = window.supabase.createClient(url, key);
        let ok = false;
        client.channel('hk-binh-chon')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'hk_team_state' }, onChange)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'hk_settings' }, onChange)
          .subscribe(s => { ok = s === 'SUBSCRIBED'; });
        return () => ok;
      } catch { return () => false; }
    }
  };
}
function demoApi() { // dữ liệu giả để xem thử giao diện
  const names = ['Nguyễn Văn A', 'Trần Thị B', 'Lê Văn C'];
  const mem = [{ id: 100, ten: 'Giám khảo 1', team: 0 }, { id: 101, ten: 'Giám khảo 2', team: 0 }]; let id = 1; for (let t = 1; t <= 9; t++) names.forEach(n => mem.push({ id: id++, ten: `${n} (T${t})`, team: t }));
  const open = { 2: true, 1: true, 6: true }, s = { dong: false, cong_bo: false }, votes = {};
  const who = (i, k) => { const m = mem.find(x => x.id === +i); if (!m) throw new Error('Không tìm thấy tên này.');
    if (m.may === k) return m; if (m.may) throw new Error('Tên này đã được chọn trên một máy khác. Nếu đó không phải bạn, hãy báo Ban tổ chức để gỡ khóa.');
    const o = mem.find(x => x.may === k); if (o) throw new Error(`Máy này đã chọn tên ${o.ten}. Mỗi máy chỉ dùng một tên.`);
    m.may = k; m.vao_luc = new Date().toISOString(); return m; };
  const adm = p => { if (p !== 'demo') throw new Error('Mật khẩu BTC chưa đúng.'); };
  let fire = () => {};
  const F = {
    hk_list_members2: () => mem.map(m => ({ id: m.id, ten: m.ten, team: m.team, da_chon: !!m.may })),
    hk_whoami: a => { const m = mem.find(x => x.may === a.p_may); return m ? { id: m.id, ten: m.ten, team: m.team, chon: votes[m.id]?.team ?? null } : null; },
    hk_admin_unlock: a => { adm(a.p_pass); const m = mem.find(x => x.id === a.p_member); if (m) { m.may = null; m.vao_luc = null; delete votes[m.id]; } return { ok: true }; },
    hk_login: a => { const m = who(a.p_member, a.p_ma); return { ok: true, id: m.id, ten: m.ten, team: m.team, chon: votes[m.id]?.team ?? null }; },
    hk_vote: a => { const m = who(a.p_member, a.p_ma); if (s.dong) throw new Error('Bình chọn đã đóng.'); if (!open[a.p_team]) throw new Error('Team này chưa mở bình chọn.'); if (a.p_team === m.team) throw new Error('Không bình chọn cho Team của mình.'); votes[m.id] = { team: a.p_team }; return { ok: true, chon: a.p_team, luc: new Date().toISOString() }; },
    hk_admin_set_team: a => { adm(a.p_pass); if (a.p_mo) open[a.p_team] = true; else delete open[a.p_team]; fire(); return { ok: true }; },
    hk_admin_set: a => { adm(a.p_pass); if (a.p_dong != null) s.dong = a.p_dong; if (a.p_cong_bo != null) s.cong_bo = a.p_cong_bo; fire(); return { ok: true }; },
    hk_admin_reset: a => { adm(a.p_pass); for (const k in votes) delete votes[k]; for (const k in open) delete open[k]; mem.forEach(m => { m.may = null; m.vao_luc = null; }); s.dong = s.cong_bo = false; fire(); return { ok: true }; },
    hk_admin_stats: a => { adm(a.p_pass); const ph = t => Object.values(votes).filter(v => v.team === t).length;
      return { tong: mem.length, da_vao: mem.filter(m => m.may).length, da_bau: Object.keys(votes).length, doi: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(t => ({ team: t, mo: !!open[t], phieu: ph(t) })),
        nguoi: mem.map(m => ({ id: m.id, ten: m.ten, team: m.team, vao_luc: m.vao_luc || null, da_bau: !!votes[m.id] })) }; }
  };
  return {
    rpc: async (fn, a) => { await new Promise(r => setTimeout(r, 150)); return JSON.parse(JSON.stringify(F[fn](a || {}))); },
    state: async () => ({ open: { ...open }, ...s }),
    live: async cb => { fire = cb; return () => true; }
  };
}
const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });

/* ---------- Khởi động ---------- */
async function init() {
  const sec = $('#binh-chon'); if (!sec) return;
  const box = $('#bc-app');
  const [cfg, td] = await Promise.all([
    fetch('data/config.json', { cache: 'no-store' }).then(r => r.json()).catch(() => ({})),
    fetch('data/teams.json', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}))
  ]);
  teams = (td.doi || []).map(t => ({ so: t.so, mang: shortArea(t.mang) }));
  order = cfg.thu_tu_trinh_bay || teams.map(t => t.so);
  const demo = /[?&]demo-binh-chon/.test(location.search);
  if (demo) api = demoApi();
  else if (cfg.supabase_url && cfg.supabase_anon) api = supabaseApi(cfg.supabase_url.replace(/\/+$/, ''), cfg.supabase_anon);
  else { box.innerHTML = `<p class="bc-wait">Bình chọn mở tại HR Day 15/12 cho thành viên các Team.</p>`; bindAdmin(); return; }
  me = read(ME_KEY);
  try { members = await api.rpc('hk_list_members2'); } catch (e) { box.innerHTML = `<p class="bc-wait">${esc(e.message)}</p>`; return; }
  await refresh(true);
  api.rpc('hk_whoami', { p_may: may() }).then(r => { me = r || null; write(ME_KEY, me); render(); }).catch(() => {});
  const isLive = await api.live(() => refresh());
  setInterval(() => { if (!document.hidden) refresh(); }, 4000);
  void isLive;
  bindAdmin();
}
async function refresh(first) {
  try {
    const prev = st.open; st = await api.state();
    if (!me) members = await api.rpc('hk_list_members2').catch(() => members);
    if (!first) { const nw = Object.keys(st.open).map(Number).filter(t => !prev[t]); if (nw.length) toast(`Team ${nw.map(pad).join(', ')} vừa mở bình chọn`); }
    render(); adminRefresh();
  } catch { /* giữ trạng thái cũ, lần sau thử lại */ }
}

/* ---------- Giao diện người bầu ---------- */
function nodeState(so) {
  const mine = me && me.team === so, chosen = me && me.chon === so, open = !!st.open[so] && !st.dong;
  return { mine, chosen, open, can: !!me && open && !mine && !chosen };
}
function render() {
  const box = $('#bc-app'); if (!box) return;
  const openCount = order.filter(so => st.open[so]).length;
  const area = so => teams.find(t => t.so === so)?.mang || '';
  const statusLine = st.dong ? 'Bình chọn đã đóng. Cảm ơn bạn đã tham gia.'
    : openCount ? `Đã mở <b>${openCount}/${order.length}</b> Team · theo thứ tự trình bày` : 'Chưa có Team nào mở. Team nào trình bày xong sẽ được mở.';
  const pills = order.map((so, i) => `<span class="bc-pill ${st.open[so] ? 'is-open' : ''}" title="Lượt ${i + 1}">${pad(so)}</span>`).join('');
  const sub = so => { const s = nodeState(so); return s.mine ? 'Team của bạn' : s.chosen ? 'Phiếu của bạn' : st.open[so] ? area(so) : `Lượt ${order.indexOf(so) + 1}`; };
  const cls = so => { const s = nodeState(so); return [s.chosen && 'is-chosen', s.mine && 'is-mine', st.open[so] && 'is-open', s.can && 'can'].filter(Boolean).join(' '); };
  const lines = EDGES.map(([a, b]) => { const g = me?.chon === a || me?.chon === b;
    return `<line x1="${POS[a][0]}" y1="${POS[a][1]}" x2="${POS[b][0]}" y2="${POS[b][1]}" class="${g ? 'is-gold' : ''}"/>`; }).join('');
  const nodes = teams.map(t => `<button type="button" class="bc-node ${cls(t.so)}" style="left:${POS[t.so][0]}%;top:${POS[t.so][1]}%" data-team="${t.so}" ${nodeState(t.so).can ? '' : 'aria-disabled="true"'} aria-label="Team ${pad(t.so)}, ${esc(sub(t.so))}">
      <span class="bc-node__n">${pad(t.so)}</span><span class="bc-node__s">${esc(sub(t.so))}</span></button>`).join('');
  const rows = order.map(so => { const s = nodeState(so);
    return `<button type="button" class="bc-row ${cls(so)}" data-team="${so}" ${s.can ? '' : 'aria-disabled="true"'}>
      <span class="bc-row__n">${pad(so)}</span><span class="bc-row__a">${esc(area(so))}</span>
      <span class="bc-row__s">${s.mine ? 'Team của bạn' : s.chosen ? 'Đã bầu' : st.open[so] ? (st.dong ? 'Đã đóng' : 'Bầu') : 'Chờ trình bày'}</span></button>`; }).join('');
  const myTeam = me?.chon ? `Team ${pad(me.chon)} <small>· ${esc(area(me.chon))}</small>` : 'Chưa bầu';
  box.innerHTML = `
    <div class="bc-grid">
      <div class="bc-side">
        ${me ? `<div class="bc-me"><span class="bc-me__av">${esc(initials(me.ten))}</span><div><b>${esc(me.ten)}</b><span>${me.team === BGK ? 'Ban giám khảo' : `Team ${pad(me.team)} · ${esc(area(me.team))}`}</span></div><button type="button" class="bc-link" data-act="wrong">Chọn nhầm tên?</button></div>
          <div class="bc-vote"><span class="bc-vote__k">Phiếu của bạn</span><p class="bc-vote__v">${myTeam}</p><span class="bc-vote__h">${st.dong ? 'Phiếu đã được chốt.' : me.chon ? 'Muốn đổi, chạm vào Team khác đang mở.' : 'Chạm vào một Team đang sáng để bầu.'}</span></div>`
        : loginForm()}
        <div class="bc-status"><p>${statusLine}</p><div class="bc-pills">${pills}</div></div>
      </div>
      <div class="bc-net" aria-label="Mạng lưới 9 Team">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>${nodes}
        <ul class="bc-legend"><li><i class="l-open"></i>Đã mở, chạm để bầu</li><li><i class="l-gold"></i>Phiếu của bạn</li><li><i class="l-wait"></i>Chờ trình bày</li><li><i class="l-mine"></i>Team của bạn</li></ul>
      </div>
      <div class="bc-list">${rows}</div>
    </div>
    <div class="bc-toast" role="status" aria-live="polite"></div>${pending ? confirmBox() : ''}`;
  box.onclick = onClick;
  const f = $('#bc-login'); if (f) { f.onsubmit = onLogin; $('#bc-name').onchange = onLogin; }
  const c = $('#bc-confirm'); if (c) { c.onsubmit = onConfirm; c.querySelector('button[type=submit]').focus(); }
}
const initials = n => String(n).replace(/[^\p{L}\s]/gu, '').trim().split(/\s+/).slice(-2).map(w => w[0]).join('').toUpperCase();
const nameOptions = () => `<option value="">Chọn tên của bạn</option>` + [BGK, ...teams.map(t => t.so)].map(so => {
  const list = members.filter(m => m.team === so); if (!list.length) return '';
  const label = so === BGK ? 'Ban giám khảo' : `Team ${pad(so)} · ${teams.find(t => t.so === so)?.mang || ''}`;
  return `<optgroup label="${esc(label)}">${list.map(m => `<option value="${m.id}" ${m.da_chon ? 'disabled' : ''}>${esc(m.ten)}${m.da_chon ? ' (đã vào)' : ''}</option>`).join('')}</optgroup>`;
}).join('');
function loginForm() {
  return `<form class="bc-login" id="bc-login">
    <p class="bc-login__t">Bạn là ai?</p>
    <label>Họ tên<select id="bc-name" required>${nameOptions()}</select></label>
    <button class="btn btn--gold" type="submit">Tiếp tục</button>
    <p class="bc-login__n">Mỗi máy chỉ dùng được một tên. Chọn đúng tên của bạn nhé.</p>
    <p class="bc-msg" role="alert"></p>
  </form>`;
}
function confirmBox() {
  const area = teams.find(t => t.so === pending.team)?.mang || '';
  return `<div class="bc-modal" role="dialog" aria-modal="true" aria-labelledby="bc-cf-t"><form class="bc-modal__box" id="bc-confirm">
    <p class="bc-modal__k">Xác nhận tên của bạn</p>
    <p class="bc-modal__name" id="bc-cf-t">${esc(pending.ten)}</p>
    <p class="bc-modal__team">${pending.team === BGK ? 'Ban giám khảo' : `Team ${pad(pending.team)} · ${esc(area)}`}</p>
    <p class="bc-modal__txt">Tên này sẽ được <b>đăng nhập và ghi nhớ trên máy của bạn</b>, dùng để bình chọn trong HR Hackathon. Mỗi máy chỉ dùng một tên, và tên này sẽ không đăng nhập được trên máy khác.</p>
    <div class="bc-modal__act"><button class="btn" type="button" data-act="back">Chọn lại</button><button class="btn btn--gold" type="submit">Xác nhận</button></div>
    <p class="bc-msg" role="alert"></p>
  </form></div>`;
}
function onLogin(e) {
  e.preventDefault();
  const id = +$('#bc-name').value, msg = $('.bc-msg');
  const m = members.find(x => x.id === id);
  if (!m) { if (e.type === 'submit') msg.textContent = 'Chọn tên của bạn.'; return; }
  pending = m; render();
}
async function onConfirm(e) {
  e.preventDefault();
  const msg = $('.bc-msg'), btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true; msg.textContent = '';
  try {
    const r = await api.rpc('hk_login', { p_member: pending.id, p_ma: may() });
    me = { id: r.id, ten: r.ten, team: r.team, chon: r.chon }; write(ME_KEY, me); pending = null; render();
  } catch (err) {
    msg.textContent = err.message; btn.disabled = false;
    api.rpc('hk_list_members2').then(x => { members = x; }).catch(() => {});
  }
}
async function onClick(e) {
  if (e.target.closest('[data-act="wrong"]')) { toast('Tên đã gắn với máy này. Nếu chọn nhầm, hãy báo Ban tổ chức để gỡ khóa.'); return; }
  if (e.target.closest('[data-act="back"]')) { pending = null; render(); return; }
  const b = e.target.closest('[data-team]'); if (!b) return;
  const so = +b.dataset.team, s = nodeState(so);
  if (!me) { toast('Chọn tên của bạn trước khi bầu.'); $('#bc-name')?.focus(); return; }
  if (s.mine) { toast('Không bình chọn cho Team của mình.'); return; }
  if (!st.open[so]) { toast(`Team ${pad(so)} chưa trình bày, chưa mở bình chọn.`); return; }
  if (!s.can) return;
  const old = me.chon; me = { ...me, chon: so }; render();
  try { await api.rpc('hk_vote', { p_member: me.id, p_ma: may(), p_team: so }); write(ME_KEY, me); toast(old ? `Đã đổi phiếu sang Team ${pad(so)}` : `Đã bầu Team ${pad(so)}`); }
  catch (err) {
    me = { ...me, chon: old }; toast(err.message);
    if (/máy khác|thiết bị/i.test(err.message)) { me = null; write(ME_KEY, null); api.rpc('hk_list_members2').then(x => { members = x; render(); }).catch(() => {}); }
    render(); refresh();
  }
}
function toast(t) {
  const el = $('.bc-toast'); if (!el) return;
  el.textContent = t; el.classList.add('in'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('in'), 3500);
}

/* ---------- Bảng điều khiển BTC: …#btc-binh-chon ---------- */
let adm = null;
function bindAdmin() { const go = () => { if (location.hash === '#btc-binh-chon') openAdmin(); }; addEventListener('hashchange', go); go(); }
function openAdmin() {
  if (adm || !api) return;
  const el = document.createElement('div'); el.className = 'bc-adm'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Điều khiển bình chọn');
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  adm = { el, pass: read(PASS_KEY, sessionStorage), stats: null };
  el.onclick = onAdminClick; el.onsubmit = onAdminSubmit;
  drawAdmin(); adminRefresh();
}
function closeAdmin() { adm?.el.remove(); adm = null; document.body.style.overflow = ''; if (location.hash === '#btc-binh-chon') history.replaceState(null, '', location.pathname + location.search); }
async function adminRefresh() {
  if (!adm?.pass) return;
  try { adm.stats = await api.rpc('hk_admin_stats', { p_pass: adm.pass }); adm.err = ''; }
  catch (e) { if (/mật khẩu/i.test(e.message)) { adm.pass = null; write(PASS_KEY, null, sessionStorage); } adm.err = e.message; }
  drawAdmin();
}
function drawAdmin() {
  if (!adm) return;
  const head = `<div class="bc-adm__top"><div><p class="bc-adm__k">Quản trị · chỉ BTC</p><h2>Điều khiển bình chọn HR Day</h2></div><button type="button" class="bc-adm__x" data-a="close" aria-label="Đóng">✕</button></div>`;
  if (!adm.pass) { adm.el.innerHTML = `<div class="bc-adm__in">${head}<form class="bc-adm__login"><label>Mật khẩu BTC<input type="password" id="bc-pass" required autocomplete="current-password"></label><button class="btn btn--gold" type="submit">Vào</button><p class="bc-msg" role="alert">${esc(adm.err || '')}</p></form></div>`; $('#bc-pass', adm.el)?.focus(); return; }
  const s = adm.stats; if (!s) { adm.el.innerHTML = `<div class="bc-adm__in">${head}<p>Đang tải…</p></div>`; return; }
  const by = {}; (s.doi || []).forEach(d => by[d.team] = d);
  const area = so => teams.find(t => t.so === so)?.mang || '';
  const rows = order.map((so, i) => { const d = by[so] || {}; return `<tr><td>${i + 1}</td><td><b>Team ${pad(so)}</b></td><td>${esc(area(so))}</td>
    <td><button type="button" class="bc-sw ${d.mo ? 'on' : ''}" data-a="team" data-team="${so}" ${st.dong ? 'disabled' : ''} aria-pressed="${!!d.mo}"><i></i>${d.mo ? 'Đang mở' : 'Khóa'}</button></td><td class="num">${d.mo || d.phieu ? d.phieu : '—'}</td></tr>`; }).join('');
  const hm = t => t ? new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '';
  const ppl = (s.nguoi || []).filter(m => adminFilter === 'all' || (adminFilter === 'chua_vao' && !m.vao_luc) || (adminFilter === 'chua_bau' && m.vao_luc && !m.da_bau));
  const people = ppl.map(m => `<tr><td>${m.team === BGK ? 'BGK' : `Team ${pad(m.team)}`}</td><td>${esc(m.ten)}</td>
    <td>${m.da_bau ? '<span class="bc-tag ok">Đã bầu</span>' : m.vao_luc ? '<span class="bc-tag in">Đã vào</span>' : '<span class="bc-tag">Chưa vào</span>'}</td>
    <td>${m.vao_luc ? hm(m.vao_luc) : '—'}</td>
    <td class="num">${m.vao_luc ? `<button type="button" class="bc-unlock" data-a="unlock" data-id="${m.id}" data-ten="${esc(m.ten)}">Gỡ khóa</button>` : ''}</td></tr>`).join('');
  const f = (k, t) => `<button type="button" class="bc-f ${adminFilter === k ? 'on' : ''}" data-a="filter" data-f="${k}">${t}</button>`;
  adm.el.innerHTML = `<div class="bc-adm__in">${head}
    <div class="bc-adm__kpi"><div><span>Đã vào</span><b>${s.da_vao}<small>/${s.tong} người</small></b></div><div><span>Đã bầu</span><b>${s.da_bau}<small>/${s.tong} người</small></b></div><div><span>Đang mở</span><b>${(s.doi || []).filter(d => d.mo).length}<small>/9 Team</small></b></div><div><span>Trạng thái</span><b class="sm">${st.dong ? 'Đã đóng' : 'Đang nhận phiếu'}${st.cong_bo ? ' · Đã công bố' : ''}</b></div></div>
    <div class="bc-adm__body">
      <table class="bc-adm__t"><thead><tr><th>Lượt</th><th>Team</th><th>Mảng</th><th>Bình chọn</th><th class="num">Số phiếu</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="bc-adm__side">
        <div class="bc-card"><b>Kết thúc bình chọn</b><p>Sau khi đóng, phiếu cuối cùng của mỗi người được chốt.</p>
          <button type="button" class="btn ${st.dong ? '' : 'btn--gold'}" data-a="dong">${st.dong ? 'Mở lại bình chọn' : 'Đóng bình chọn'}</button></div>
        <div class="bc-card bc-card--soft"><b>Sau khi chạy thử</b><p>Làm lại từ đầu: bỏ toàn bộ phiếu, khóa lại 9 Team và gỡ khóa tên trên mọi máy.</p><button type="button" class="btn" data-a="reset">Làm lại từ đầu</button></div>
        <p class="bc-msg" role="alert">${esc(adm.err || '')}</p>
      </div>
    </div>
    <section class="bc-ppl">
      <div class="bc-ppl__h"><h3>Người tham gia</h3><div class="bc-fs">${f('all', 'Tất cả')}${f('chua_vao', 'Chưa vào')}${f('chua_bau', 'Đã vào, chưa bầu')}</div></div>
      <p class="bc-ppl__n">Gỡ khóa khi ai đó chọn nhầm tên hoặc đổi máy. Phiếu hiện tại của người đó sẽ không còn được tính, họ chọn lại tên và bầu lại.</p>
      <table class="bc-adm__t"><thead><tr><th>Team</th><th>Họ tên</th><th>Trạng thái</th><th>Vào lúc</th><th></th></tr></thead><tbody>${people || '<tr><td colspan="5">Không có ai.</td></tr>'}</tbody></table>
    </section></div>`;
}
async function onAdminSubmit(e) {
  e.preventDefault(); const p = $('#bc-pass', adm.el)?.value; if (!p) return;
  adm.pass = p; write(PASS_KEY, p, sessionStorage); adm.err = ''; drawAdmin(); adminRefresh();
}
async function onAdminClick(e) {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, P = adm.pass;
  if (a === 'close') return closeAdmin();
  if (a === 'filter') { adminFilter = b.dataset.f; return drawAdmin(); }
  b.disabled = true;
  try {
    if (a === 'team') { const so = +b.dataset.team; await api.rpc('hk_admin_set_team', { p_pass: P, p_team: so, p_mo: !(adm.stats?.doi || []).find(d => d.team === so)?.mo }); }
    if (a === 'dong') { if (!st.dong && !confirm('Đóng bình chọn? Phiếu sẽ được chốt.')) { b.disabled = false; return; } await api.rpc('hk_admin_set', { p_pass: P, p_dong: !st.dong, p_cong_bo: null }); }
    if (a === 'cong_bo') await api.rpc('hk_admin_set', { p_pass: P, p_dong: null, p_cong_bo: !st.cong_bo });
    if (a === 'unlock') { if (!confirm(`Gỡ khóa ${b.dataset.ten}? Phiếu hiện tại của người này sẽ không còn được tính.`)) { b.disabled = false; return; } await api.rpc('hk_admin_unlock', { p_pass: P, p_member: +b.dataset.id }); }
    if (a === 'reset') { if (prompt('Làm lại từ đầu: bỏ toàn bộ phiếu và gỡ khóa tên trên mọi máy. Gõ LAMLAI để xác nhận.') !== 'LAMLAI') { b.disabled = false; return; } await api.rpc('hk_admin_reset', { p_pass: P }); }
  } catch (err) { adm.err = err.message; }
  await refresh();
}

init();
