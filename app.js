const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ready = CONFIG.SUPABASE_URL && CONFIG.SUPABASE_KEY;
const db = ready ? supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY) : null;
const ROLES = ['Student', 'Faculty', 'Worker', 'Supervisor', 'Admin'];
const qrLocation = new URLSearchParams(location.search).get('loc') || '';
let me = null, tickets = [], users = [], tab = qrLocation ? 'Report' : 'Tickets';

// Supabase error ko throw karo taaki user ko dikhe
const ok = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
const email = (id) => `${id.trim().toLowerCase()}@${CONFIG.EMAIL_DOMAIN}`;
const isLate = (t) => t.status !== 'Verified' && Date.now() - new Date(t.created_at) > CONFIG.SLA_HOURS[t.priority] * 36e5;
const signed = async (bucket, path) => (await db.storage.from(bucket).createSignedUrl(path, 3600)).data?.signedUrl;

async function load() {
  const { data: { session } } = await db.auth.getSession();
  me = null;
  if (session) me = await ok(db.from('profiles').select('*').eq('id', session.user.id).single());
  if (me?.status === 'approved') {
    users = await ok(db.from('profiles').select('*').order('name'));
    tickets = await ok(db.from('tickets').select('*, logs(*)').order('id', { ascending: false }));
    await Promise.all(tickets.filter((t) => t.photo).map(async (t) => { t.url = await signed('proofs', t.photo); }));
    if (me.role === 'Admin') await Promise.all(users.filter((u) => u.status === 'pending').map(async (u) => { u.card = await signed('cards', u.id + '.jpg'); }));
  }
  render();
}

function home() {
  return `<section class="hero"><h2>Report a campus problem and see it through until it is really fixed</h2>
  <ol><li>A student or faculty member reports the problem.</li><li>A supervisor assigns a worker.</li><li>The worker fixes it and uploads a photo.</li><li>The reporter confirms the fix, or reopens it.</li></ol></section>
  <div class="auth"><form class="card" id="login"><h2>Log in</h2>
  <input name="login" placeholder="College / staff ID" required><input name="password" type="password" placeholder="Password" required><button class="primary">Log in</button></form>
  <form class="card" id="register"><h2>Register</h2><select name="role">${ROLES.slice(0, 4).map((r) => `<option>${r}</option>`).join('')}</select>
  <input name="name" placeholder="Full name" required maxlength="40"><input name="login" placeholder="ID number on your card" required maxlength="20" pattern="[A-Za-z0-9_\\-]+" title="Letters, numbers, - and _ only">
  <input name="password" type="password" placeholder="Password (8+ characters)" minlength="8" required><button>Register</button></form></div>`;
}

function actions(t) {
  const b = (act, label) => `<button data-act="${act}" data-id="${t.id}">${label}</button>`;
  let html = '';
  if (['Supervisor', 'Admin'].includes(me.role) && ['Reported', 'Assigned', 'Reopened'].includes(t.status))
    html = `<select id="w${t.id}">${users.filter((u) => u.role === 'Worker' && u.status === 'approved').map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>
    <select id="p${t.id}">${Object.keys(CONFIG.SLA_HOURS).map((p) => `<option ${p === t.priority ? 'selected' : ''}>${p}</option>`).join('')}</select>${b('assign', 'Assign')}`;
  if (me.role === 'Worker' && t.worker === me.id && ['Assigned', 'Reopened'].includes(t.status)) html = b('start', 'Start work');
  if (me.role === 'Worker' && t.worker === me.id && t.status === 'In progress')
    html = `<input id="n${t.id}" placeholder="What did you fix?"><label>Proof photo <input id="f${t.id}" type="file" accept="image/*"></label>${b('resolve', 'Mark resolved')}`;
  if (t.reporter === me.id && t.status === 'Resolved') html += b('verify', 'Yes, it is fixed') + b('reopen', 'Not fixed, reopen');
  if (me.role === 'Admin' || (t.reporter === me.id && t.status === 'Reported')) html += b('delete', 'Delete');
  return `<div class="row">${html}</div>`;
}

const card = (t) => `<article class="card"><h3>#${t.id} ${esc(t.title)}</h3>
  <p><span class="tag">${t.status}</span> ${isLate(t) ? '<span class="tag late">Overdue</span>' : ''}<br>
  ${esc(t.category)}, ${esc(t.location)}. Priority: ${t.priority}. Worker: ${esc(users.find((u) => u.id === t.worker)?.name || '-')}</p>
  ${t.url ? `<img src="${esc(t.url)}" alt="Proof of work">` : ''}
  <details><summary>History</summary>${t.logs.sort((a, b) => a.id - b.id).map((l) => `<div>${new Date(l.at).toLocaleString()}: ${esc(l.text)}</div>`).join('')}</details>${actions(t)}</article>`;

const reportForm = () => `<form class="card" id="report"><h2>Report a problem</h2><input name="title" placeholder="Problem" required minlength="3" maxlength="120">
  <select name="category">${CONFIG.CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
  <input name="location" placeholder="Building and room" value="${esc(qrLocation)}" required minlength="2" maxlength="120"><button class="primary">Submit report</button></form>`;

function analytics() {
  const done = tickets.filter((t) => t.status === 'Verified');
  const avg = done.length ? Math.round(done.reduce((s, t) => s + (new Date(t.closed_at) - new Date(t.created_at)) / 36e5, 0) / done.length) : '-';
  const stats = [['Total reports', tickets.length], ['Verified fixed', done.length], ['Overdue', tickets.filter(isLate).length], ['Avg hours to verify', avg], ['Times reopened', tickets.reduce((s, t) => s + t.reopened, 0)]];
  const bars = (key) => { const n = {}; tickets.forEach((t) => { n[t[key]] = (n[t[key]] || 0) + 1; });
    return `<div class="card"><h3>By ${key}</h3>${Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div>${esc(k)}: ${v}<meter max="${tickets.length}" value="${v}"></meter></div>`).join('')}</div>`; };
  return `<div class="stats">${stats.map(([k, v]) => `<div class="card">${k}<b>${v}</b></div>`).join('')}</div>${['status', 'category', 'location'].map(bars).join('')}`;
}

const usersPage = () => users.filter((u) => u.id !== me.id).sort((a, b) => (b.status === 'pending') - (a.status === 'pending')).map((u) => `<article class="card"><h3>${esc(u.name)}</h3>
  <p>${esc(u.login)}, ${u.status}</p>${u.card ? `<img src="${esc(u.card)}" alt="ID card">` : u.status === 'pending' ? '<p>ID card not uploaded yet.</p>' : ''}
  <div class="row"><select id="r${u.id}">${ROLES.map((r) => `<option ${r === u.role ? 'selected' : ''}>${r}</option>`).join('')}</select>
  <button data-uid="${u.id}" data-status="approved">Approve / save role</button><button data-uid="${u.id}" data-status="rejected">Block</button></div></article>`).join('') || '<p>No other users yet.</p>';

function render() {
  $('who').innerHTML = me ? `${esc(me.name)} (${me.role}) <button data-act="logout">Log out</button>` : '';
  $('nav').innerHTML = '';
  if (!me) return void ($('view').innerHTML = home());
  if (me.status !== 'approved') return void ($('view').innerHTML = me.status === 'rejected' ? '<p class="card">Your account is blocked. Contact the admin.</p>'
    : '<form class="card" id="idcard"><h2>Waiting for approval</h2><p>Upload a photo of your ID card so the admin can check it. Already uploaded? Just wait.</p><input name="card" type="file" accept="image/*" required><button class="primary">Upload ID card</button></form>');
  const tabs = ['Tickets'];
  if (['Student', 'Faculty', 'Admin'].includes(me.role)) tabs.push('Report');
  if (['Supervisor', 'Admin'].includes(me.role)) tabs.push('Analytics');
  if (me.role === 'Admin') tabs.push('Users');
  if (!tabs.includes(tab)) tab = 'Tickets';
  $('nav').innerHTML = tabs.map((x) => `<button data-tab="${x}" class="${x === tab ? 'on' : ''}">${x}</button>`).join('') + '<button data-act="refresh">Refresh</button>';
  $('view').innerHTML = tab === 'Report' ? reportForm() : tab === 'Users' ? usersPage() : tab === 'Analytics' ? analytics()
    : tickets.map(card).join('') || '<p>No tickets yet.</p>';
}

// Photo chhoti karke JPEG banao
async function shrink(file) {
  const img = await createImageBitmap(file);
  const c = document.createElement('canvas');
  const k = Math.min(1, 1000 / img.width);
  c.width = img.width * k; c.height = img.height * k;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((done) => c.toBlob(done, 'image/jpeg', 0.7));
}
const upload = async (bucket, path, file) => ok(db.storage.from(bucket).upload(path, await shrink(file), { contentType: 'image/jpeg' }));

// Double click roko aur har error dikhao
async function run(button, job) {
  if (button) button.disabled = true;
  try { await job(); } catch (e) { alert(e.message || 'Something went wrong. Try again.'); }
  if (button) button.disabled = false;
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('button');
  if (!el) return;
  const { tab: next, act, id, uid, status } = el.dataset;
  if (next) { tab = next; return render(); }
  if (!act && !uid) return;
  run(el, async () => {
    if (act === 'logout') await db.auth.signOut();
    else if (uid) {
      await ok(db.rpc('set_user', { u: uid, new_status: status, new_role: $('r' + uid).value }));
      await db.storage.from('cards').remove([uid + '.jpg']); // check ke baad ID photo delete
    } else if (act === 'delete') {
      if (!confirm('Delete this report?')) return;
      await ok(db.from('tickets').delete().eq('id', id));
    } else if (act !== 'refresh') {
      const args = { t_id: Number(id), action: act };
      if (act === 'assign') { args.arg1 = $('w' + id).value || null; args.arg2 = $('p' + id).value; }
      if (act === 'resolve') {
        const note = $('n' + id).value.trim(), file = $('f' + id).files[0];
        if (!note || !file) throw new Error('Add a note and a proof photo.');
        args.arg1 = note; args.arg2 = `${me.id}/${id}-${Date.now()}.jpg`;
        await upload('proofs', args.arg2, file);
      }
      await ok(db.rpc('act', args));
    }
    await load();
  });
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target, d = Object.fromEntries(new FormData(form));
  run(e.submitter, async () => {
    if (form.id === 'login') await ok(db.auth.signInWithPassword({ email: email(d.login), password: d.password }));
    else if (form.id === 'register') await ok(db.auth.signUp({ email: email(d.login), password: d.password, options: { data: { name: d.name.trim(), role: d.role } } }));
    else if (form.id === 'idcard') { await upload('cards', me.id + '.jpg', d.card); alert('Uploaded. The admin will check it.'); }
    else { await ok(db.from('tickets').insert({ title: d.title.trim(), category: d.category, location: d.location.trim() })); tab = 'Tickets'; }
    await load();
  });
});

if (ready) load().catch((e) => { $('view').textContent = 'Could not connect: ' + e.message; });
else $('view').innerHTML = '<p class="card">Setup needed: put your Supabase URL and key in config.js (see README).</p>';
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
