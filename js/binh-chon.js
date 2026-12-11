// Chấm điểm của CBNV và BGK ngày HR Day (Supabase).
// - Vào trang: hộp "Bạn là ai?" chọn tên (BGK đầu danh sách), xác nhận. Tên gắn với máy: mỗi máy một tên.
// - 9 tab cho 9 Team; Team nào trình bày xong BTC mở thì chấm 3 tiêu chí (thang 1–10). Sửa được tới khi BTC đóng.
//   Không chấm Team mình. Không hiện điểm của người khác.
// - BTC: …#btc-binh-chon (mật khẩu), mở/khóa từng Team, xem ai đã vào/đã chấm, đăng xuất một người, làm lại từ đầu.
// - Cấu hình: data/config.json → supabase_url, supabase_anon, thu_tu_trinh_bay. Xem thử: ?demo-binh-chon
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const MEMO_KEY = 'hk_ghi_chu';
const GIO = { 2: '10:30', 1: '11:00', 6: '11:30', 3: '13:30', 5: '14:00', 4: '14:30', 8: '15:15', 9: '15:45', 7: '16:15' };
const ME_KEY = 'hk_binh_chon_me', PASS_KEY = 'hk_binh_chon_btc', MAY_KEY = 'hk_may', SKIP_KEY = 'hk_binh_chon_xem';
const read = (k, s = localStorage) => { try { return JSON.parse(s.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v, s = localStorage) => { try { v == null ? s.removeItem(k) : s.setItem(k, JSON.stringify(v)); } catch {} };
const shortArea = m => String(m || '').replace(/ trang trại$/i, '');
const BGK = 0; // nhóm Ban giám khảo (team = 0)
const hm = t => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const givenName = t => String(t).trim().split(/\s+/).pop();
const byName = (a, b) => givenName(a.ten).localeCompare(givenName(b.ten), 'vi') || a.ten.localeCompare(b.ten, 'vi');
const isAdminPage = () => location.hash === '#btc-binh-chon' || location.hash === '#quan-tri';
const DEF_CRIT = [{ k: 'tac_dong', ten: 'Mức độ tác động', w: 35, q: 'Đáng làm không?' }, { k: 'kha_thi', ten: 'Tính khả thi', w: 35, q: 'Làm được không?' }, { k: 'trinh_bay', ten: 'Trình bày thuyết phục', w: 30, q: 'Nghe xong muốn dùng thử ngay?' }];

let api, teams = [], order = [], members = [], crit = DEF_CRIT, scale = [], adminName = 'Nguyễn Thế Doanh';
let st = { open: {}, dong: false }, me = null, tab = null, draft = {}, saving = {}, saved = {}, err = {};
let modal = null, sig = '', toastT, saveT = {};

function may() {
  let k = read(MAY_KEY);
  if (!k || String(k).length < 16) { k = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36) + Math.random().toString(36).slice(2); write(MAY_KEY, k); }
  return k;
}
const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });

/* ---------- Kết nối ---------- */
function supabaseApi(url, key) {
  const H = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const NET = 'Không kết nối được máy chủ bình chọn. Kiểm tra mạng (wifi/4G) rồi tải lại trang.';
  const rpc = async (fn, args = {}) => {
    let r; try { r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(args) }); } catch { throw new Error(NET); }
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(j?.message || NET);
    return j;
  };
  const get = async path => { const r = await fetch(`${url}/rest/v1/${path}`, { headers: H }); if (!r.ok) throw new Error(NET); return r.json(); };
  return {
    rpc,
    async state() {
      const [ts, s, inf] = await Promise.all([get('hk_team_state?select=team,mo'), get('hk_settings?select=dong'), rpc('hk_team_info').catch(() => [])]);
      const open = {}, sp = {}; ts.forEach(t => { if (t.mo) open[t.team] = true; });
      (inf || []).forEach(i => { sp[i.team] = { ten: i.ten, mo_ta: i.mo_ta }; });
      return { open, dong: !!s[0]?.dong, sp };
    },
    async live(cb) {
      try {
        await loadScript('vendor/supabase/supabase.js?v=2.120.0');
        window.supabase.createClient(url, key).channel('hk-binh-chon')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'hk_team_state' }, cb)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'hk_settings' }, cb).subscribe();
      } catch { /* chỉ hỏi lại định kỳ */ }
    }
  };
}
const DEMO_SP = { // tên sản phẩm giả, chỉ cho bản xem thử
  2: { ten: 'Trợ lý Ngày công', mo_ta: 'Đối soát chấm công và tự nhắc ca thiếu', anh: 'media/ic/laptop.webp' },
  1: { ten: 'Lương Minh Bạch', mo_ta: 'Giải thích phiếu lương bằng chat', anh: 'media/ic/speech_balloon.webp' },
  6: { ten: 'Lộ trình Học 1-1', mo_ta: 'Gợi ý khoá học theo khung năng lực', anh: 'media/ic/light_bulb.webp' },
  3: { ten: 'Phúc lợi Một chạm', mo_ta: 'Tra cứu và đăng ký phúc lợi trên điện thoại' },
  8: { ten: 'Bạn đồng hành HRBP', mo_ta: 'Tổng hợp tín hiệu nhân sự cho quản lý mỗi tuần' } };
function demoApi() { // dữ liệu giả để xem thử
  const mem = [{ id: 100, ten: 'Giám khảo Một', team: 0 }, { id: 101, ten: 'Giám khảo Hai', team: 0 }, { id: 200, ten: 'Nguyễn Thế Doanh', team: 6, admin: true }]; let id = 1;
  for (let t = 1; t <= 9; t++) ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Văn Cường'].forEach(n => mem.push({ id: id++, ten: `${n} ${t}`, team: t }));
  mem.find(m => m.id === 4).pw = '1234'; // demo: 'Nguyễn Văn An 2' dùng mật khẩu 1234
  const open = { 2: true, 1: true, 6: true, 3: true, 8: true }, s = { dong: false }, sc = {};
  const who = (i, k) => { const m = mem.find(x => x.id === +i); if (!m) throw new Error('Không tìm thấy tên này.');
    if (m.admin || m.pw) { if ((m.adminMay || []).includes(k)) return m; throw new Error(m.admin ? 'Tên này cần mật khẩu quản trị.' : 'Tên này cần mật khẩu. Hãy đăng nhập lại.'); }
    if (m.may === k) return m; if (m.may) throw new Error('Tên này đã được chọn trên một máy khác. Nếu đó không phải bạn, hãy báo Ban tổ chức để gỡ khóa.');
    const o = mem.find(x => x.may === k); if (o) throw new Error(`Máy này đã chọn tên ${o.ten}. Mỗi máy chỉ dùng một tên.`);
    m.may = k; m.vao_luc = new Date().toISOString(); return m; };
  const adm = p => { if (p !== 'demo') throw new Error('Mật khẩu BTC chưa đúng.'); };
  let fire = () => {};
  const mine = m => { const d = {}; Object.entries(sc).forEach(([k, v]) => { const [mid, t] = k.split('|'); if (+mid === m.id) d[t] = v; }); return d; };
  const tb = (t, bgk) => { const v = Object.entries(sc).filter(([k]) => +k.split('|')[1] === t && (mem.find(m => m.id === +k.split('|')[0]).team === 0) === bgk).map(([, x]) => x.tac_dong * .35 + x.kha_thi * .35 + x.trinh_bay * .3); return [v.length, v.length ? Math.round(v.reduce((a, b) => a + b) / v.length * 100) / 100 : null]; };
  const F = {
    hk_list_members2: () => mem.map(m => ({ id: m.id, ten: m.ten, team: m.team, da_chon: !!m.may })),
    hk_list_members3: () => mem.map(m => ({ id: m.id, ten: m.ten, team: m.team, da_chon: !!m.may && !m.pw, co_mk: !!(m.pw || m.admin) })),
    hk_pw_login: a => { const m = mem.find(x => x.id === a.p_member); if (!m?.pw) throw new Error('Tên này chưa có mật khẩu.'); if (a.p_pw !== m.pw) throw new Error('Mật khẩu chưa đúng.');
      mem.forEach(x => { if (x.may === a.p_may) x.may = null; }); m.adminMay = (m.adminMay || []).concat(a.p_may); m.vao_luc = m.vao_luc || new Date().toISOString(); return { ok: true, id: m.id, ten: m.ten, team: m.team }; },
    hk_logout: a => { mem.forEach(x => { x.adminMay = (x.adminMay || []).filter(k => k !== a.p_may); }); return { ok: true }; },
    hk_whoami: a => { const m = mem.find(x => x.may === a.p_may || (x.adminMay || []).includes(a.p_may)); return m ? { id: m.id, ten: m.ten, team: m.team, la_admin: !!m.admin, diem: mine(m) } : null; },
    hk_admin_login: a => { adm(a.p_pass); const m = mem.find(x => x.id === a.p_member); m.adminMay = (m.adminMay || []).concat(a.p_may); return { ok: true, id: m.id, ten: m.ten, team: m.team }; },
    hk_login: a => { const m = who(a.p_member, a.p_ma); return { ok: true, id: m.id, ten: m.ten, team: m.team }; },
    hk_score: a => { const m = who(a.p_member, a.p_ma); if (s.dong) throw new Error('Bình chọn đã đóng.'); if (!open[a.p_team]) throw new Error('Team này chưa mở chấm điểm.'); if (a.p_team === m.team) throw new Error('Không chấm cho Team của mình.');
      sc[`${m.id}|${a.p_team}`] = { tac_dong: a.p_tac_dong, kha_thi: a.p_kha_thi, trinh_bay: a.p_trinh_bay }; return { ok: true, luc: new Date().toISOString() }; },
    hk_admin_team_info: a => { adm(a.p_pass); return Object.entries(DEMO_SP).map(([t, v]) => ({ team: +t, ten: v.ten, mo_ta: v.mo_ta })); },
    hk_admin_set_info: a => { adm(a.p_pass); DEMO_SP[a.p_team] = { ten: (a.p_ten || '').trim(), mo_ta: (a.p_mo_ta || '').trim() }; fire(); return { ok: true }; },
    hk_admin_set_team: a => { adm(a.p_pass); if (a.p_mo) open[a.p_team] = true; else delete open[a.p_team]; fire(); return { ok: true }; },
    hk_admin_set: a => { adm(a.p_pass); if (a.p_dong != null) s.dong = a.p_dong; fire(); return { ok: true }; },
    hk_admin_unlock2: a => { adm(a.p_pass); const m = mem.find(x => x.id === a.p_member); if (m) { m.may = null; m.vao_luc = null; if (!a.p_giu_diem) Object.keys(sc).forEach(k => { if (+k.split('|')[0] === m.id) delete sc[k]; }); } return { ok: true }; },
    hk_admin_unlock: a => { adm(a.p_pass); const m = mem.find(x => x.id === a.p_member); if (m) { m.may = null; m.vao_luc = null; Object.keys(sc).forEach(k => { if (+k.split('|')[0] === m.id) delete sc[k]; }); } return { ok: true }; },
    hk_admin_reset: a => { adm(a.p_pass); Object.keys(sc).forEach(k => delete sc[k]); Object.keys(open).forEach(k => delete open[k]); mem.forEach(m => { m.may = null; m.vao_luc = null; }); s.dong = false; fire(); return { ok: true }; },
    hk_admin_stats: a => { adm(a.p_pass);
      return { tong: mem.length, da_vao: mem.filter(m => m.may).length, da_cham: new Set(Object.keys(sc).map(k => k.split('|')[0])).size,
        doi: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(t => { const [bp, bt] = tb(t, true), [cp, ct] = tb(t, false); return { team: t, mo: !!open[t], bgk_phieu: bp, bgk_tb: bt, cbnv_phieu: cp, cbnv_tb: ct }; }),
        nguoi: mem.map(m => ({ id: m.id, ten: m.ten, team: m.team, vao_luc: m.vao_luc || null, co_mk: !!(m.pw || m.admin), so_team: Object.keys(mine(m)).length })) }; }
  };
  return { rpc: async (fn, a) => { await new Promise(r => setTimeout(r, 120)); return JSON.parse(JSON.stringify(F[fn](a || {}))); }, state: async () => ({ open: { ...open }, dong: s.dong, sp: Object.fromEntries(Object.keys(open).map(t => [t, DEMO_SP[t]]).filter(x => x[1]?.ten)) }), live: async cb => { fire = cb; } };
}

/* ---------- Khởi động ---------- */
async function init() {
  const box = $('#bc-app'); if (!box) return;
  const [cfg, td, pg] = await Promise.all(['data/config.json', 'data/teams.json', 'data/program.json'].map(u => fetch(u, { cache: 'no-store' }).then(r => r.json()).catch(() => ({}))));
  teams = (td.doi || []).map(t => ({ so: t.so, mang: shortArea(t.mang) }));
  order = cfg.thu_tu_trinh_bay || teams.map(t => t.so);
  if (cfg.quan_tri_vien) adminName = cfg.quan_tri_vien;
  const keyOf = c => ({ tac_dong: 'tac_dong', kha_thi: 'kha_thi', trinh_bay: 'trinh_bay' }[c.icon]);
  if (Array.isArray(pg.tieu_chi) && pg.tieu_chi.every(keyOf)) crit = pg.tieu_chi.map(c => ({ k: keyOf(c), ten: c.ten, w: c.ty_trong, q: c.cau_hoi, td: c.tieu_de, mt: c.mo_ta, gy: c.goi_y || [] }));
  scale = Array.isArray(pg.thang_diem) ? pg.thang_diem : [];
  if (/[?&]demo-binh-chon/.test(location.search)) api = demoApi();
  else if (cfg.supabase_url && cfg.supabase_anon) api = supabaseApi(cfg.supabase_url.replace(/\/+$/, ''), cfg.supabase_anon);
  else { box.innerHTML = `<p class="bc-wait">Chấm điểm mở tại HR Day 15/12.</p>`; return; }
  me = read(ME_KEY);
  bindAdmin();
  try { members = await listMembers(); }
  catch (e) { box.innerHTML = `<p class="bc-wait">${esc(e.message)}</p>`; return; }
  try { st = await api.state(); } catch {}
  try { me = await api.rpc('hk_whoami', { p_may: may() }); } catch {}
  write(ME_KEY, me);
  pickTab(); render(true); maybeAsk(); drawSolo();
  box.addEventListener('click', onClick);
  box.addEventListener('input', e => { const m = e.target.closest?.('.bc-memo__in'); if (m) return onMemo(m); onSlide(e, false); });
  box.addEventListener('change', e => onSlide(e, true));
  api.live(() => refresh());
  setInterval(() => { if (!document.hidden) refresh(); }, 5000);
  addEventListener('hashchange', maybeAsk);
}
async function refresh() {
  try {
    const prev = st.open; st = await api.state();
    const nw = order.filter(t => st.open[t] && !prev[t]);
    if (nw.length) { toast(`Team ${nw.map(pad).join(', ')} vừa mở chấm điểm`); if (!tab || !st.open[tab]) tab = nw[0]; }
    render(); adminRefresh();
  } catch {}
}

/* ---------- Hộp "Bạn là ai?" khi mở trang ---------- */
const listMembers = () => api.rpc('hk_list_members3').catch(() => api.rpc('hk_list_members2'));
const hasPw = id => !!members.find(x => x.id === id)?.co_mk;
function maybeAsk() { if (!me && !read(SKIP_KEY) && !isAdminPage() && !modal) openModal(); }
async function openModal() {
  modal = { step: 'chon', pick: null, err: '', busy: false };
  const el = document.createElement('div'); el.className = 'bc-modal'; el.id = 'bc-modal';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'bc-m-t');
  document.body.appendChild(el); el.addEventListener('click', onModal); el.addEventListener('change', onModal); el.addEventListener('submit', onModal);
  drawModal();
  listMembers().then(x => { members = x; if (modal?.step === 'chon' && !el.contains(document.activeElement)) drawModal(); }).catch(() => {});
}
function closeModal() { $('#bc-modal')?.remove(); modal = null; }
function nameOptions() {
  const groups = [BGK, ...teams.map(t => t.so)].map(so => {
    const list = members.filter(m => m.team === so); if (!list.length) return '';
    if (so !== BGK) list.sort(byName);
    const label = so === BGK ? 'Ban giám khảo' : `Team ${pad(so)} · ${teams.find(t => t.so === so)?.mang || ''}`;
    return `<optgroup label="${esc(label)}">${list.map(m => `<option value="${m.id}"${m.da_chon ? ' disabled' : ''}${modal?.pick === m.id ? ' selected' : ''}>${esc(m.ten)}${m.da_chon ? ' (đã vào)' : ''}</option>`).join('')}</optgroup>`;
  }).join('');
  return `<option value="" disabled${modal?.pick ? '' : ' selected'}>Chọn tên của bạn…</option>${groups}`;
}
function drawModal() {
  const el = $('#bc-modal'); if (!el || !modal) return;
  const m = members.find(x => x.id === modal.pick);
  const sub = m ? (m.team === BGK ? 'Ban giám khảo' : `Team ${pad(m.team)} · ${teams.find(t => t.so === m.team)?.mang || ''}`) : '';
  el.innerHTML = modal.step === 'chon'
    ? `<form class="bc-modal__box" data-m="pick">
        <p class="bc-modal__k">HR Day Hackathon 2026</p>
        <p class="bc-modal__name" id="bc-m-t">Bạn là ai?</p>
        <p class="bc-modal__txt">Chọn tên của bạn để chấm điểm các Team tại HR Day.</p>
        <select id="bc-name" aria-label="Tên của bạn" required>${nameOptions()}</select>
        <button class="btn btn--gold" type="submit">Tiếp tục</button>
        <p class="bc-msg" role="alert">${esc(modal.err)}</p>
        <button type="button" class="bc-link bc-modal__skip" data-m="skip">Tôi chỉ xem, không chấm điểm</button>
      </form>`
    : `<form class="bc-modal__box" data-m="ok">
        <p class="bc-modal__k">Xác nhận tên của bạn</p>
        <p class="bc-modal__name" id="bc-m-t">${esc(m?.ten)}</p>
        <p class="bc-modal__team">${esc(sub)}</p>
        ${m?.ten === adminName
          ? `<p class="bc-modal__txt">Tên quản trị viên: nhập mật khẩu để đăng nhập. Bạn đăng nhập được trên nhiều máy bằng mật khẩu này.</p>
             <input type="password" id="bc-apw" class="bc-modal__in" placeholder="Mật khẩu quản trị" autocomplete="current-password" required>`
          : m?.co_mk
          ? `<p class="bc-modal__txt">Nhập <b>mật khẩu</b> Ban tổ chức đã gửi qua email. Bạn đăng nhập được trên nhiều máy (điện thoại, máy tính) bằng mật khẩu này.</p>
             <input type="password" id="bc-pw" class="bc-modal__in" placeholder="Mật khẩu" autocomplete="current-password" required>`
          : `<p class="bc-modal__txt">Tên này sẽ được <b>đăng nhập và ghi nhớ trên máy của bạn</b>, dùng để chấm điểm trong HR Hackathon. Mỗi máy chỉ dùng một tên, và tên này sẽ không đăng nhập được trên máy khác.</p>`}
        <div class="bc-modal__act"><button class="btn" type="button" data-m="back">Chọn lại</button><button class="btn btn--gold" type="submit"${modal.busy ? ' disabled' : ''}>${modal.busy ? 'Đang xác nhận…' : 'Xác nhận'}</button></div>
        <p class="bc-msg" role="alert">${esc(modal.err)}</p>
      </form>`;
  (el.querySelector('select') || el.querySelector('#bc-apw') || el.querySelector('#bc-pw') || el.querySelector('button[type=submit]'))?.focus();
}
async function onModal(e) {
  const t = e.target;
  if (e.type === 'change' && t.id === 'bc-name') { modal.pick = +t.value; modal.err = ''; modal.step = 'xac_nhan'; return drawModal(); }
  if (e.type === 'click') {
    const a = t.closest('[data-m]')?.dataset.m;
    if (a === 'skip') { write(SKIP_KEY, true); closeModal(); render(true); }
    if (a === 'back') { modal.step = 'chon'; modal.err = ''; drawModal(); }
    return;
  }
  if (e.type !== 'submit') return;
  e.preventDefault();
  if (modal.step === 'chon') { const v = +$('#bc-name').value; if (!v) { modal.err = 'Hãy chọn tên của bạn.'; return drawModal(); } modal.pick = v; modal.step = 'xac_nhan'; return drawModal(); }
  const apw = $('#bc-apw')?.value || '';
  const isAdm = members.find(x => x.id === modal.pick)?.ten === adminName;
  if (isAdm && !apw) { modal.err = 'Nhập mật khẩu quản trị.'; return drawModal(); }
  const usePw = !isAdm && hasPw(modal.pick), pw = $('#bc-pw')?.value || '';
  if (usePw && !pw) { modal.err = 'Nhập mật khẩu của bạn.'; return drawModal(); }
  modal.busy = true; modal.err = ''; drawModal();
  try {
    const r = isAdm ? await api.rpc('hk_admin_login', { p_pass: apw, p_member: modal.pick, p_may: may() })
      : usePw ? await api.rpc('hk_pw_login', { p_member: modal.pick, p_pw: pw, p_may: may() })
      : await api.rpc('hk_login', { p_member: modal.pick, p_ma: may() });
    if (isAdm) write(PASS_KEY, apw);
    me = { id: r.id, ten: r.ten, team: r.team, diem: {} };
    try { me = (await api.rpc('hk_whoami', { p_may: may() })) || me; } catch {}
    write(ME_KEY, me); write(SKIP_KEY, null); closeModal(); pickTab(); render(true);
    toast(`Xin chào ${givenName(me.ten)}! ${isAdm || usePw ? 'Bạn đã đăng nhập.' : 'Tên đã được ghi nhớ trên máy này.'}`);
  } catch (err) {
    modal.busy = false; modal.err = err.message; if (!/mật khẩu/i.test(err.message)) { modal.step = 'chon'; modal.pick = null; } drawModal();
    listMembers().then(x => { members = x; if (modal && !$('#bc-modal').contains(document.activeElement)) drawModal(); }).catch(() => {});
  }
}

/* ---------- Chấm điểm ---------- */
const canScore = so => !!me && !!st.open[so] && !st.dong && me.team !== so;
const myScore = so => draft[so] || me?.diem?.[so] || null;
const total = d => d && crit.every(c => d[c.k]) ? Math.round(crit.reduce((s, c) => s + d[c.k] * c.w, 0) / crit.reduce((s, c) => s + c.w, 0) * 10) / 10 : null;
function pickTab() {
  if (tab && teams.some(t => t.so === tab)) return;
  tab = order.find(so => canScore(so) && !me?.diem?.[so]) || order.find(so => st.open[so]) || order[0];
}
function navAdmin() {
  const host = $('.nav__in'); if (!host) return;
  let a = $('#bc-admbtn');
  const show = !!(me?.la_admin && read(PASS_KEY));
  if (show && !a) { a = document.createElement('a'); a.id = 'bc-admbtn'; a.className = 'btn btn--sm bc-admbtn'; a.href = '#quan-tri'; a.textContent = 'Quản trị'; host.insertBefore(a, host.querySelector('.btn--gold')); }
  if (a) a.hidden = !show;
}
function render(force) {
  navAdmin();
  const box = $('#bc-app'); if (!box) return;
  const s = JSON.stringify([st, me?.id, me?.team, tab, Object.keys(me?.diem || {})]);
  if (!force && s === sig) return; // không vẽ lại khi không có gì đổi
  sig = s;
  const area = so => teams.find(t => t.so === so)?.mang || '';
  const others = order.filter(so => me?.team !== so);
  const done = others.filter(so => me?.diem?.[so]).length, openCount = order.filter(so => st.open[so]).length;
  const tabs = order.map((so, i) => {
    const d = me?.diem?.[so], mine = me && me.team === so, op = !!st.open[so];
    const lbl = mine ? 'Team bạn' : d ? `✓ ${total(d)}` : op ? (st.dong ? 'Đã đóng' : 'Chấm ngay') : 'Chờ';
    return `<button type="button" role="tab" class="bc-tab${tab === so ? ' is-on' : ''}${op ? ' is-open' : ''}${d ? ' is-done' : ''}${mine ? ' is-mine' : ''}" data-tab="${so}" aria-selected="${tab === so}" aria-label="Thứ tự ${i + 1}, Team ${pad(so)} ${esc(area(so))}">
      <b>${pad(so)} <em>${esc(area(so))}</em></b><span>${lbl}</span></button>`;
  }).join('');
  const head = me
    ? `<div class="bc-me"><span class="bc-me__av">${esc(givenName(me.ten).slice(0, 2).toUpperCase())}</span><div><b>${esc(me.ten)}</b><span>${me.team === BGK ? 'Ban giám khảo' : `Team ${pad(me.team)} · ${esc(area(me.team))}`}</span></div>
       <div class="bc-me__p"><b>${done}/${others.length}</b><span>Team đã chấm</span></div>${me.la_admin || hasPw(me.id) ? '<button type="button" class="bc-link" data-act="logout">Đăng xuất</button>' : '<button type="button" class="bc-link" data-act="wrong">Chọn nhầm tên?</button>'}</div>`
    : `<div class="bc-me bc-me--guest"><div><b>Bạn đang xem</b><span>Chọn tên để chấm điểm các Team.</span></div><button type="button" class="btn btn--gold btn--sm" data-act="ask">Chọn tên</button></div>`;
  box.innerHTML = `${head}
    <p class="bc-status">${st.dong ? 'Chấm điểm đã đóng. Cảm ơn bạn đã tham gia.' : openCount ? `Đã mở <b>${openCount}/${order.length}</b> Team · theo thứ tự trình bày` : 'Chưa có Team nào mở. Team nào trình bày xong sẽ được mở để chấm.'}</p>
    <div class="bc-tabs" role="tablist" aria-label="9 Team">${tabs}</div>
    <div class="bc-work"><div class="bc-panel" role="tabpanel">${panel(tab)}</div><aside class="bc-cmp" aria-label="Điểm bạn đã chấm">${compare()}</aside></div>
    <div class="bc-toast" role="status" aria-live="polite"></div>`;
  drawSolo();
}
function panel(so) {
  const area = teams.find(t => t.so === so)?.mang || '';
  const sp = st.open[so] && st.sp?.[so];
  const title = `<div class="bc-panel__h bc-panel__h--big"><small>Team</small><div class="bc-ttl"><h3>${pad(so)} <span>${esc(area)}</span></h3>${sp ? `<b class="bc-ttl__sp">${esc(sp.ten)}</b>` : ''}</div></div>`;
  const g = GIO[so] || '', ca = !g ? '' : g < '12' ? 'sang' : g < '15' ? 'chieu' : 'chieu2';
  const caTen = { sang: 'Buổi sáng', chieu: 'Buổi chiều', chieu2: 'Chiều, sau teabreak' }[ca] || '';
  const card = sp ? `<div class="bc-sp bc-sp--${ca}">${sp.mo_ta ? `<i class="bc-sp__d">${esc(sp.mo_ta)}</i>` : ''}${g ? `<span class="bc-sp__g bc-sp__g--${ca}">Trình bày lúc <b>${g}</b> · ${caTen}</span>` : ''}</div>` : '';
  if (me && me.team === so) return `${title}<p class="bc-note">Đây là Team của bạn. Bạn chấm các Team còn lại nhé.</p>`;
  if (!st.open[so]) return `${title}<p class="bc-note">Mở chấm điểm sau khi Team ${pad(so)} trình bày (thứ ${order.indexOf(so) + 1}).</p>`;
  const d = myScore(so) || {}, can = canScore(so);
  const rows = crit.map(c => `<fieldset class="bc-crit"${can ? '' : ' disabled'}>
      <legend><span class="bc-tip" tabindex="0" role="button" aria-describedby="bc-tip-${c.k}-${so}"><b>${esc(c.ten)}</b> <small>${c.w}%</small>${c.mt || c.gy?.length ? '<i class="bc-tip__i" aria-hidden="true">i</i>' : ''}
        ${c.mt || c.gy?.length ? `<span class="bc-tip__box" role="tooltip" id="bc-tip-${c.k}-${so}">${c.td ? `<b>${esc(c.td)}</b>` : ''}${c.mt ? `<span>${esc(c.mt)}</span>` : ''}${c.gy?.length ? `<ul>${c.gy.map(g => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}</span>` : ''}</span><output class="bc-val">${d[c.k] || '–'}</output></legend>
      <div class="bc-sl"><input type="range" min="1" max="10" step="1" value="${d[c.k] || 5}" class="bc-range${d[c.k] ? '' : ' is-unset'}" data-team="${so}" data-k="${c.k}" style="--p:${((d[c.k] || 5) - 1) / 9 * 100}%" aria-label="${esc(c.ten)}, thang 1 đến 10"></div>
      <div class="bc-ticks" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<span>${i + 1}</span>`).join('')}</div>
    </fieldset>`).join('');
  const sc = scale.length ? `<p class="bc-scale-g">${scale.map(x => `<span><b>${x.tu}–${x.den}</b> ${esc(x.ten)}</span>`).join('')}</p>` : '';
  const memo = me ? `<label class="bc-memo"><span>Ghi chú riêng <small>chỉ mình bạn thấy, để lúc xem lại dễ nhớ</small></span><input type="text" maxlength="120" class="bc-memo__in" data-team="${so}" value="${esc(memos()[so] || '')}" placeholder="VD: demo mượt, nhưng khó áp dụng ở trang trại"></label>` : '';
  return `${title}${card}${sc}${rows}${memo}<div class="bc-sum" data-so="${so}">${sumHtml(so)}</div>`;
}
const memos = () => read(MEMO_KEY) || {};
function sumHtml(so) {
  const d = myScore(so) || {}, t = total(d);
  const status = !me ? 'Chọn tên để chấm điểm.' : st.dong ? 'Đã đóng, điểm của bạn đã được chốt.' : err[so] ? esc(err[so]) : saving[so] ? 'Đang lưu…' : saved[so] ? `Đã lưu lúc ${saved[so]}. Bạn sửa được tới khi BTC đóng.` : t ? 'Đã lưu.' : 'Kéo đủ 3 thanh, điểm sẽ tự lưu.';
  return `<span class="bc-sum__t">${t ? `Điểm của bạn: <b>${t}</b>` : ''}</span><span class="bc-sum__s${err[so] ? ' is-err' : ''}" role="status">${status}</span>`;
}
// Biểu đồ so sánh điểm của chính người chấm giữa các Team
function compare() {
  const area = so => teams.find(t => t.so === so)?.mang || '';
  const best = Math.max(0, ...order.map(so => total(myScore(so)) || 0));
  const list = order.filter(so => me?.team !== so).map((so, i) => ({ so, i, t: total(myScore(so)) }))
    .sort((a, b) => (b.t ?? -1) - (a.t ?? -1) || a.i - b.i); // điểm cao lên đầu, chưa chấm giữ thứ tự trình bày
  const rows = list.map(({ so, t }) => {
    const d = myScore(so), part = d && !t, top = t && t === best;
    const segs = crit.map(c => `<i style="width:${d?.[c.k] ? d[c.k] * c.w / 10 : 0}%" class="c-${c.k}"></i>`).join('');
    return `<button type="button" class="bc-bar${tab === so ? ' is-on' : ''}${st.open[so] ? '' : ' is-wait'}" data-tab="${so}">
      <span class="bc-bar__n">${pad(so)}</span><span class="bc-bar__a">${esc(area(so))}</span>
      <span class="bc-bar__track">${segs}</span><span class="bc-bar__v">${t ?? (part ? '…' : '—')}</span><span class="bc-bar__s" aria-label="${top ? 'Điểm cao nhất' : ''}">${top ? '★' : ''}</span></button>`;
  }).join('');
  return `<p class="bc-cmp__t">Điểm bạn đã chấm</p>
    <div class="bc-cmp__l">${crit.map(c => `<span><i class="c-${c.k}"></i>${esc({ tac_dong: 'Tác động', kha_thi: 'Khả thi', trinh_bay: 'Trình bày' }[c.k] || c.ten)}</span>`).join('')}</div>
    <div class="bc-cmp__rows">${rows}</div>
    <p class="bc-cmp__n">${best ? 'Xếp từ cao xuống thấp, ★ là Team bạn chấm cao nhất. Chạm vào một Team để xem lại hoặc sửa.' : 'Chấm xong Team nào, thanh điểm của Team đó hiện ở đây để bạn so sánh.'}</p>`;
}
function onClick(e) {
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'ask') { write(SKIP_KEY, null); return openModal(); }
  if (a === 'logout') { if (!confirm('Đăng xuất tên này khỏi máy? Điểm đã chấm vẫn được giữ.')) return; api.rpc('hk_logout', { p_may: may() }).catch(() => {}); if (me?.la_admin) write(PASS_KEY, null); me = null; write(ME_KEY, null); tab = null; navAdmin(); render(true); return openModal(); }
  if (a === 'wrong') return toast('Tên đã gắn với máy này. Nếu chọn nhầm, hãy báo Ban tổ chức để gỡ khóa.');
  const tb = e.target.closest('[data-tab]'); if (tb) { tab = +tb.dataset.tab; return render(true); }
  const tp = e.target.closest('.bc-tip'), tips = () => document.querySelectorAll('.bc-tip.is-on');
  if (tp) { const on = !tp.classList.contains('is-on'); tips().forEach(x => x.classList.remove('is-on')); tp.classList.toggle('is-on', on); return; }
  tips().forEach(x => x.classList.remove('is-on'));
  const r = e.target.closest('.bc-range'); if (r && r.classList.contains('is-unset')) onSlide(e, true);
}
// kéo thanh điểm: cập nhật số, biểu đồ; thả tay thì lưu (khi đủ 3 tiêu chí)
function onSlide(e, commit) {
  const r = e.target.closest?.('.bc-range'); if (!r) return;
  if (!me) { toast('Chọn tên để chấm điểm.'); return openModal(); }
  const so = +r.dataset.team; if (!canScore(so)) return;
  const v = +r.value;
  draft[so] = { ...(myScore(so) || {}), [r.dataset.k]: v }; err[so] = ''; saved[so] = '';
  r.classList.remove('is-unset'); r.style.setProperty('--p', `${(v - 1) / 9 * 100}%`);
  r.closest('fieldset').querySelector('.bc-val').textContent = v;
  sums(so); const c = $('.bc-cmp'); if (c) c.innerHTML = compare();
  syncSliders(r);
  if (commit && crit.every(c => draft[so][c.k])) { clearTimeout(saveT[so]); saveT[so] = setTimeout(() => save(so), 400); }
}
async function save(so) {
  const d = draft[so]; if (!d) return;
  saving[so] = true; sums(so);
  try {
    const r = await api.rpc('hk_score', { p_member: me.id, p_ma: may(), p_team: so, p_tac_dong: d.tac_dong, p_kha_thi: d.kha_thi, p_trinh_bay: d.trinh_bay });
    me.diem = { ...(me.diem || {}), [so]: d }; write(ME_KEY, me); saved[so] = hm(r.luc || Date.now());
    if (draft[so] === d) delete draft[so];
  } catch (e2) {
    err[so] = e2.message;
    if (/máy khác|thiết bị|không tìm thấy/i.test(e2.message)) { me = null; write(ME_KEY, null); }
  }
  saving[so] = false;
  sums(so); if (tab === so && !$('.bc-range:active')) { sig = ''; render(); } else render();
  drawSolo();
}
const sums = so => document.querySelectorAll(`.bc-sum[data-so="${so}"]`).forEach(x => { x.innerHTML = sumHtml(so); });
// hai nơi chấm (mục Bình chọn và ô Team) cùng một Team: kéo bên này, bên kia chạy theo
function syncSliders(r) {
  document.querySelectorAll(`.bc-range[data-team="${r.dataset.team}"][data-k="${r.dataset.k}"]`).forEach(x => {
    if (x === r) return; x.value = r.value; x.classList.remove('is-unset'); x.style.setProperty('--p', r.style.getPropertyValue('--p'));
    const o = x.closest('fieldset')?.querySelector('.bc-val'); if (o) o.textContent = r.value; });
}
/* ---------- chấm ngay trong ô Team (bấm vào Team ở chòm sao) ---------- */
let soloSo = 0;
function drawSolo(so = soloSo) {
  const host = document.getElementById('p-score'); if (!host || !so || +host.dataset.so !== so) return;
  if (host.contains(document.activeElement) && document.activeElement.matches('input')) return; // đang kéo/gõ thì thôi
  soloSo = so;
  // ô "Chủ đề" (đang mờ, bí mật) trong ô Team: hiện chủ đề thật khi BTC đã mở chấm Team này
  const fog = document.querySelector('#panel-body .fog'), sp = st.open[so] && st.sp?.[so];
  if (fog) {
    if (fog.dataset.lock == null) fog.dataset.lock = fog.innerHTML;
    fog.classList.toggle('is-open', !!sp);
    fog.innerHTML = sp ? `<span>Chủ đề</span><b class="fog__open">${esc(sp.ten)}</b>${sp.mo_ta ? `<i class="fog__d">${esc(sp.mo_ta)}</i>` : ''}` : fog.dataset.lock;
  }
  const head = '<p class="p-h">Chấm điểm</p>';
  if (!api) { host.innerHTML = ''; return; }
  host.innerHTML = `${head}<div class="bc-solo">${panel(so)}</div>${me ? '' : ''}<a class="bc-solo__more" href="#binh-chon">Xem điểm bạn đã chấm cả 9 Team →</a>`;
  if (!host.dataset.bound) {
    host.dataset.bound = '1';
    host.addEventListener('click', onClick);
    host.addEventListener('input', e => { const m = e.target.closest?.('.bc-memo__in'); if (m) return onMemo(m); onSlide(e, false); });
    host.addEventListener('change', e => onSlide(e, true));
    host.addEventListener('click', e => { if (e.target.closest('.bc-solo__more')) document.dispatchEvent(new Event('hk:close-panel')); });
  }
}
document.addEventListener('hk:team', e => { soloSo = +e.detail?.so || 0; drawSolo(); });
function onMemo(m) {
  const o = memos(); o[m.dataset.team] = m.value.trim(); write(MEMO_KEY, o);
  document.querySelectorAll(`.bc-memo__in[data-team="${m.dataset.team}"]`).forEach(x => { if (x !== m) x.value = m.value; });
}
function toast(t) {
  const el = $('.bc-toast'); if (!el) return;
  el.textContent = t; el.classList.add('in'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('in'), 3500);
}

/* ---------- Bảng điều khiển BTC: …#btc-binh-chon ---------- */
let adm = null, adminFilter = 'all';
function bindAdmin() { const go = () => { if (location.hash === '#btc-binh-chon') location.hash = '#quan-tri'; }; addEventListener('hashchange', go); go(); }
// gắn bảng điều khiển vào tab "Bình chọn" của trang quản trị (#quan-tri, js/btc.js)
function mountAdmin(host) {
  if (!api) { host.innerHTML = '<p class="muted">Đang kết nối máy chủ bình chọn…</p>'; return setTimeout(() => host.isConnected && mountAdmin(host), 600); }
  host.innerHTML = '<div class="bc-adm bc-adm--in"></div>';
  const el = host.firstChild;
  adm = { el, pass: read(PASS_KEY), stats: null, inline: true };
  el.onclick = onAdminClick; el.onsubmit = onAdminSubmit;
  drawAdmin(); adminRefresh();
}
window.hkBinhChon = { mountAdmin, ready: () => !!api };
function openAdmin() {
  if (adm || !api) return;
  closeModal();
  const el = document.createElement('div'); el.className = 'bc-adm'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Điều khiển chấm điểm');
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  adm = { el, pass: read(PASS_KEY), stats: null };
  el.onclick = onAdminClick; el.onsubmit = onAdminSubmit;
  drawAdmin(); adminRefresh();
}
function closeAdmin() { adm?.el.remove(); adm = null; document.body.style.overflow = ''; if (isAdminPage()) history.replaceState(null, '', location.pathname + location.search); }
async function adminRefresh() {
  if (adm && !adm.el.isConnected) { adm = null; return; }
  if (!adm?.pass) return;
  try { adm.stats = await api.rpc('hk_admin_stats', { p_pass: adm.pass }); adm.err = ''; adm.info = Object.fromEntries((await api.rpc('hk_admin_team_info', { p_pass: adm.pass }).catch(() => [])).map(i => [i.team, i])); }
  catch (e) { if (/mật khẩu/i.test(e.message)) { adm.pass = null; write(PASS_KEY, null); navAdmin(); } adm.err = e.message; }
  const ae = document.activeElement; // chỉ hoãn vẽ lại khi đang gõ/tick trong bảng
  if (!adm.unlock && adm.edit == null && !(adm.el.contains(ae) && ae.matches('input, select, textarea'))) drawAdmin();
}
function drawAdmin() {
  if (!adm) return;
  const head = adm.inline ? '' : `<div class="bc-adm__top"><div><p class="bc-adm__k">Quản trị · chỉ BTC</p><h2>Điều khiển chấm điểm HR Day</h2></div><button type="button" class="bc-adm__x" data-a="close" aria-label="Đóng">✕</button></div>`;
  if (!adm.pass) { adm.el.innerHTML = `<div class="bc-adm__in">${head}<form class="bc-adm__login"><label>Mật khẩu BTC<input type="password" id="bc-pass" required autocomplete="current-password"></label><button class="btn btn--gold" type="submit">Vào</button><p class="bc-msg" role="alert">${esc(adm.err || '')}</p></form></div>`; $('#bc-pass', adm.el)?.focus(); return; }
  const s = adm.stats; if (!s) { adm.el.innerHTML = `<div class="bc-adm__in">${head}<p>Đang tải…</p></div>`; return; }
  const by = {}; (s.doi || []).forEach(d => by[d.team] = d);
  const area = so => teams.find(t => t.so === so)?.mang || '';
  const cell = (n, tb) => n ? `${n} phiếu · <b>${tb}</b>` : '—';
  const rows = order.map((so, i) => { const d = by[so] || {}; return `<tr><td>${i + 1}</td><td><b>Team ${pad(so)}</b><br><small>${esc(area(so))}</small></td>
    <td><button type="button" class="bc-sw ${d.mo ? 'on' : ''}" data-a="team" data-team="${so}" ${st.dong ? 'disabled' : ''} aria-pressed="${!!d.mo}"><i></i>${d.mo ? 'Đang mở' : 'Khóa'}</button></td>
    <td class="bc-inf">${adm.edit === so
      ? `<input class="bc-inf__t" data-f="ten" maxlength="60" placeholder="Tên chủ đề / sản phẩm" value="${esc(adm.info?.[so]?.ten || '')}"><input class="bc-inf__d" data-f="mo_ta" maxlength="120" placeholder="Một câu mô tả" value="${esc(adm.info?.[so]?.mo_ta || '')}"><span><button type="button" class="bc-f" data-a="inf-no">Hủy</button><button type="button" class="bc-unlock" data-a="inf-ok" data-team="${so}">Lưu</button></span>`
      : adm.info?.[so]?.ten ? `<b>${esc(adm.info[so].ten)}</b><i>${esc(adm.info[so].mo_ta || '')}</i><button type="button" class="bc-link" data-a="inf" data-team="${so}">Sửa</button>` : `<button type="button" class="bc-link" data-a="inf" data-team="${so}">+ Thêm chủ đề</button>`}</td>
    <td>${cell(d.bgk_phieu, d.bgk_tb)}</td><td>${cell(d.cbnv_phieu, d.cbnv_tb)}</td></tr>`; }).join('');
  // bảng xếp hạng realtime: BGK 60% + CBNV 40% (thiếu một bên thì tạm tính theo bên còn lại)
  const num = v => v == null || v === '' ? null : Number(v);
  const rk = order.map(so => { const d = by[so] || {}, b = d.bgk_phieu ? num(d.bgk_tb) : null, c = d.cbnv_phieu ? num(d.cbnv_tb) : null;
    const t = b != null && c != null ? b * .6 + c * .4 : b ?? c; return { so, d, b, c, t: t == null ? null : Math.round(t * 100) / 100, du: b != null && c != null }; })
    .sort((x, y) => (y.t ?? -1) - (x.t ?? -1) || (y.b ?? -1) - (x.b ?? -1) || order.indexOf(x.so) - order.indexOf(y.so)); // bằng điểm: ưu tiên điểm BGK
  const topT = rk[0]?.t;
  const rank = rk.map((r, i) => `<tr class="${r.t == null ? 'is-none' : ''}"><td class="bc-rk__n">${r.t == null ? '' : i + 1}</td>
    <td><b>Team ${pad(r.so)}</b> <small>${esc(area(r.so))}</small></td>
    <td class="num">${r.b != null ? r.b.toFixed(2) : '—'}<small>${r.d.bgk_phieu ? ` · ${r.d.bgk_phieu}` : ''}</small></td>
    <td class="num">${r.c != null ? r.c.toFixed(2) : '—'}<small>${r.d.cbnv_phieu ? ` · ${r.d.cbnv_phieu}` : ''}</small></td>
    <td class="bc-rk__bar"><i style="width:${(r.t || 0) * 10}%"></i></td>
    <td class="num bc-rk__t">${r.t != null ? (r.t * 10).toFixed(1) : '—'}${r.t != null && !r.du ? '<small title="Mới có điểm một bên">tạm</small>' : ''}${r.t != null && r.t === topT ? ' <span class="bc-rk__s">★</span>' : ''}</td></tr>`).join('');
  const ppl = (s.nguoi || []).filter(m => adminFilter === 'all' || (adminFilter === 'chua_vao' && !m.vao_luc) || (adminFilter === 'chua_cham' && m.vao_luc && !m.so_team));
  const people = ppl.map(m => `<tr><td>${m.team === BGK ? 'BGK' : `Team ${pad(m.team)}`}</td><td>${esc(m.ten)}</td>
    <td>${m.so_team ? `<span class="bc-tag ok">Đã chấm ${m.so_team} Team</span>` : m.vao_luc ? '<span class="bc-tag in">Đã vào</span>' : '<span class="bc-tag">Chưa vào</span>'}</td>
    <td>${m.vao_luc ? hm(m.vao_luc) : '—'}</td>
    <td class="num">${!m.vao_luc ? '' : adm.unlock === m.id
      ? `<div class="bc-unl"><label><input type="checkbox" data-a="keep" ${adm.keep ? 'checked' : ''}> Giữ điểm đã chấm</label>
         <div><button type="button" class="bc-f" data-a="unlock-no">Hủy</button><button type="button" class="bc-unlock" data-a="unlock-ok" data-id="${m.id}">${m.co_mk ? 'Đăng xuất mọi máy' : 'Gỡ khóa'}</button></div></div>`
      : `<button type="button" class="bc-unlock" data-a="unlock" data-id="${m.id}" title="${m.co_mk ? 'Chỉ cần khi nghi bị lộ mật khẩu' : 'Khi đổi máy hoặc chọn nhầm tên'}">${m.co_mk ? 'Đăng xuất' : 'Gỡ khóa'}</button>`}</td></tr>`).join('');
  const f = (k, t) => `<button type="button" class="bc-f ${adminFilter === k ? 'on' : ''}" data-a="filter" data-f="${k}">${t}</button>`;
  adm.el.innerHTML = `<div class="bc-adm__in">${head}
    <div class="bc-adm__kpi"><div><span>Đã vào</span><b>${s.da_vao}<small>/${s.tong} người</small></b></div><div><span>Đã chấm</span><b>${s.da_cham}<small>/${s.tong} người</small></b></div><div><span>Đang mở</span><b>${(s.doi || []).filter(d => d.mo).length}<small>/9 Team</small></b></div><div><span>Trạng thái</span><b class="sm">${st.dong ? 'Đã đóng' : 'Đang nhận điểm'}</b></div></div>
    <section class="bc-rk"><div class="bc-ppl__h"><h3>Bảng xếp hạng <span class="bc-live">● Trực tiếp</span></h3></div>
      <table class="bc-adm__t"><thead><tr><th>#</th><th>Team</th><th class="num">BGK 60%</th><th class="num">CBNV 40%</th><th></th><th class="num">Chung cuộc /100</th></tr></thead><tbody>${rank}</tbody></table>
      <p class="bc-ppl__n">Tự cập nhật mỗi vài giây. Số nhỏ cạnh điểm là số phiếu. "tạm" = Team mới có điểm của một bên (BGK hoặc CBNV), tổng đang tính theo bên đó.</p></section>
    <div class="bc-adm__body">
      <div><table class="bc-adm__t"><thead><tr><th>TT</th><th>Team</th><th>Chấm điểm</th><th>Chủ đề <small>(hiện cho người chấm khi mở Team)</small></th><th>BGK (TB /10)</th><th>CBNV (TB /10)</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="bc-ppl__n">Điểm một phiếu = ${crit.map(c => `${c.w}% ${c.ten.toLowerCase()}`).join(' + ')}. Chỉ BTC thấy bảng này.</p></div>
      <div class="bc-adm__side">
        <div class="bc-card"><b>Kết thúc chấm điểm</b><p>Đóng để chốt: không ai chấm hay sửa được nữa. Bảng xếp hạng ở trên vẫn giữ nguyên.</p>
          <button type="button" class="btn ${st.dong ? '' : 'btn--gold'}" data-a="dong">${st.dong ? 'Mở lại' : 'Đóng chấm điểm'}</button></div>
        <div class="bc-card bc-card--soft"><b>Sau khi chạy thử</b><p>Làm lại từ đầu: xóa toàn bộ điểm đã chấm và khóa lại 9 Team. Mọi người vẫn giữ đăng nhập, không phải nhập lại mật khẩu. Chủ đề đã nhập vẫn được giữ.</p><button type="button" class="btn" data-a="reset">Làm lại từ đầu</button></div>
        <p class="bc-msg" role="alert">${esc(adm.err || '')}</p>
      </div>
    </div>
    <section class="bc-ppl">
      <div class="bc-ppl__h"><h3>Người tham gia</h3><div class="bc-fs">${f('all', 'Tất cả')}${f('chua_vao', 'Chưa vào')}${f('chua_cham', 'Đã vào, chưa chấm')}</div></div>
      <p class="bc-ppl__n">Người có mật khẩu đăng nhập được trên bao nhiêu máy cũng được và máy tự nhớ đăng nhập, nên thường không cần làm gì. Chỉ bấm "Đăng xuất" khi nghi bị lộ mật khẩu: mọi máy đang đăng nhập tên đó sẽ bị thoát (giữ tick để giữ điểm; bỏ tick nếu bị mạo danh để xóa điểm dưới tên đó).</p>
      <table class="bc-adm__t"><thead><tr><th>Nhóm</th><th>Họ tên</th><th>Trạng thái</th><th>Vào lúc</th><th></th></tr></thead><tbody>${people || '<tr><td colspan="5">Không có ai.</td></tr>'}</tbody></table>
    </section></div>`;
}
async function onAdminSubmit(e) {
  e.preventDefault(); const p = $('#bc-pass', adm.el)?.value; if (!p) return;
  adm.pass = p; write(PASS_KEY, p); adm.err = ''; drawAdmin(); adminRefresh();
}
async function onAdminClick(e) {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, P = adm.pass;
  if (a === 'close') return closeAdmin();
  if (a === 'filter') { adminFilter = b.dataset.f; return drawAdmin(); }
  if (a === 'unlock') { adm.unlock = +b.dataset.id; adm.keep = true; return drawAdmin(); }
  if (a === 'unlock-no') { adm.unlock = null; return drawAdmin(); }
  if (a === 'keep') { adm.keep = b.checked; return; }
  if (a === 'inf') { adm.edit = +b.dataset.team; drawAdmin(); return adm.el.querySelector('.bc-inf__t')?.focus(); }
  if (a === 'inf-no') { adm.edit = null; return drawAdmin(); }
  b.disabled = true;
  try {
    if (a === 'team') { const so = +b.dataset.team; await api.rpc('hk_admin_set_team', { p_pass: P, p_team: so, p_mo: !(adm.stats?.doi || []).find(d => d.team === so)?.mo }); }
    if (a === 'dong') { if (!st.dong && !confirm('Đóng chấm điểm? Điểm sẽ được chốt.')) { b.disabled = false; return; } await api.rpc('hk_admin_set', { p_pass: P, p_dong: !st.dong, p_cong_bo: null }); }
    if (a === 'inf-ok') { const td = b.closest('td'); await api.rpc('hk_admin_set_info', { p_pass: P, p_team: +b.dataset.team, p_ten: td.querySelector('.bc-inf__t').value, p_mo_ta: td.querySelector('.bc-inf__d').value }); adm.edit = null; refresh(); }
    if (a === 'unlock-ok') { await api.rpc('hk_admin_unlock2', { p_pass: P, p_member: +b.dataset.id, p_giu_diem: !!adm.keep }); adm.unlock = null; }
    if (a === 'reset') { if (prompt('Làm lại từ đầu: xóa toàn bộ điểm đã chấm và khóa lại 9 Team (mọi người vẫn giữ đăng nhập). Gõ LAMLAI để xác nhận.') !== 'LAMLAI') { b.disabled = false; return; } await api.rpc('hk_admin_reset', { p_pass: P }); }
  } catch (err2) { adm.err = err2.message; }
  await refresh(); drawAdmin();
}

init();
