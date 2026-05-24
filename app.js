/* ============================================================
   JobTracker – App Logic v3
   Auth · Hero Dashboard · Timeline · IndexedDB docs (view-only)
============================================================ */

// ── Constants ───────────────────────────────────────────────
const STORAGE_KEY  = 'jobtracker_v1';
const AUTH_KEY     = 'jobtracker_auth';
const SESSION_KEY  = 'jobtracker_session';
const DB_NAME      = 'jobtracker_docs';
const DB_STORE     = 'files';
const ACTIVE_STATUSES = ['Applied','Under Review','Phone Screen','Interview','Technical Assessment','Final Round'];

// ── State ───────────────────────────────────────────────────
let applications    = [];
let editingId       = null;
let deletingId      = null;
let activeFilter    = '';
let currentDrawerId = null;
let currentUser     = null;
let db              = null;

// Pending files chosen in the Add modal (not yet saved to IDB)
let pendingCv    = null;  // File object or null
let pendingCover = null;  // File object or null

// ── IndexedDB ───────────────────────────────────────────────
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = e => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains(DB_STORE)) d.createObjectStore(DB_STORE);
    };
    req.onsuccess = e => { db = e.target.result; resolve(db); };
    req.onerror   = e => reject(e.target.error);
  });
}
function dbPut(key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).put(value, key);
    tx.oncomplete = resolve;
    tx.onerror    = e => reject(e.target.error);
  });
}
function dbGet(key) {
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(DB_STORE, 'readonly');
    const req = tx.objectStore(DB_STORE).get(key);
    req.onsuccess = e => resolve(e.target.result);
    req.onerror   = e => reject(e.target.error);
  });
}
function dbDelete(key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).delete(key);
    tx.oncomplete = resolve;
    tx.onerror    = e => reject(e.target.error);
  });
}

// ── Auth helpers ─────────────────────────────────────────────
function getAccounts() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY)) || {}; }
  catch { return {}; }
}
function saveAccounts(accounts) {
  localStorage.setItem(AUTH_KEY, JSON.stringify(accounts));
}
function hashPassword(pw) {
  // Simple non-cryptographic hash — good enough for local single-device storage
  let h = 0;
  for (let i = 0; i < pw.length; i++) h = (Math.imul(31, h) + pw.charCodeAt(i)) | 0;
  return h.toString(16);
}
function setSession(username) {
  sessionStorage.setItem(SESSION_KEY, username);
  currentUser = username;
}
function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
  currentUser = null;
}
function getSession() {
  return sessionStorage.getItem(SESSION_KEY);
}

// ── Auth DOM ─────────────────────────────────────────────────
const loginScreen    = document.getElementById('login-screen');
const registerScreen = document.getElementById('register-screen');
const appShell       = document.getElementById('app-shell');

const loginForm      = document.getElementById('login-form');
const loginError     = document.getElementById('login-error');
const lUsername      = document.getElementById('l-username');
const lPassword      = document.getElementById('l-password');
const pwToggle       = document.getElementById('pw-toggle');

const registerForm   = document.getElementById('register-form');
const regError       = document.getElementById('reg-error');
const rUsername      = document.getElementById('r-username');
const rPassword      = document.getElementById('r-password');
const rConfirm       = document.getElementById('r-confirm');
const pwToggleReg    = document.getElementById('pw-toggle-reg');

const showRegisterBtn = document.getElementById('show-register-btn');
const showLoginBtn    = document.getElementById('show-login-btn');
const logoutBtn       = document.getElementById('logout-btn');
const userChip        = document.getElementById('user-chip');

// Toggle password visibility
pwToggle.addEventListener('click', () => {
  lPassword.type = lPassword.type === 'password' ? 'text' : 'password';
});
pwToggleReg.addEventListener('click', () => {
  rPassword.type = rPassword.type === 'password' ? 'text' : 'password';
});

showRegisterBtn.addEventListener('click', () => {
  loginScreen.style.display    = 'none';
  registerScreen.style.display = 'flex';
});
showLoginBtn.addEventListener('click', () => {
  registerScreen.style.display = 'none';
  loginScreen.style.display    = 'flex';
});

loginForm.addEventListener('submit', e => {
  e.preventDefault();
  const u = lUsername.value.trim();
  const p = lPassword.value;
  if (!u || !p) { showAuthError(loginError, 'Please fill in both fields.'); return; }

  const accounts = getAccounts();
  if (!accounts[u]) { showAuthError(loginError, 'No account found with that username.'); return; }
  if (accounts[u].hash !== hashPassword(p)) { showAuthError(loginError, 'Incorrect password.'); return; }

  loginError.style.display = 'none';
  setSession(u);
  bootApp();
});

registerForm.addEventListener('submit', e => {
  e.preventDefault();
  const u = rUsername.value.trim();
  const p = rPassword.value;
  const c = rConfirm.value;

  if (!u || !p) { showAuthError(regError, 'Please fill in all fields.'); return; }
  if (u.length < 3) { showAuthError(regError, 'Username must be at least 3 characters.'); return; }
  if (p.length < 6) { showAuthError(regError, 'Password must be at least 6 characters.'); return; }
  if (p !== c) { showAuthError(regError, 'Passwords do not match.'); return; }

  const accounts = getAccounts();
  if (accounts[u]) { showAuthError(regError, 'That username is already taken.'); return; }

  accounts[u] = { hash: hashPassword(p) };
  saveAccounts(accounts);
  regError.style.display = 'none';
  setSession(u);
  bootApp();
});

logoutBtn.addEventListener('click', () => {
  clearSession();
  applications = [];
  loginScreen.style.display    = 'flex';
  registerScreen.style.display = 'none';
  appShell.style.display       = 'none';
  lUsername.value = '';
  lPassword.value = '';
});

function showAuthError(el, msg) {
  el.textContent     = msg;
  el.style.display   = 'block';
}

// ── Storage (per-user) ───────────────────────────────────────
function storageKey() { return `${STORAGE_KEY}_${currentUser}`; }
function loadFromStorage() {
  try { return JSON.parse(localStorage.getItem(storageKey())) || seedData(); }
  catch { return seedData(); }
}
function saveToStorage() {
  localStorage.setItem(storageKey(), JSON.stringify(applications));
}

function seedData() {
  return [
    {
      id: uid(), company: 'Stripe', title: 'Frontend Engineer',
      date: '2026-04-01', type: 'LinkedIn', status: 'Interview',
      summary: "Build and maintain Stripe's customer-facing dashboard. Requires React, TypeScript, and GraphQL experience.",
      timeline: [
        { status: 'Applied',      date: '2026-04-01', note: 'Applied via LinkedIn Easy Apply' },
        { status: 'Phone Screen', date: '2026-04-05', note: 'Recruiter reached out' },
        { status: 'Interview',    date: '2026-04-09', note: 'Technical interview scheduled for April 14' },
      ],
      docs: {}
    },
    {
      id: uid(), company: 'Vercel', title: 'Staff Software Engineer',
      date: '2026-04-03', type: 'Company Website', status: 'Phone Screen',
      summary: 'Work on Next.js infrastructure, deploy pipeline tooling, and edge runtime features.',
      timeline: [
        { status: 'Applied',      date: '2026-04-03', note: '' },
        { status: 'Phone Screen', date: '2026-04-07', note: 'HR call booked for Apr 10' },
      ],
      docs: {}
    },
    {
      id: uid(), company: 'Linear', title: 'Product Engineer',
      date: '2026-04-05', type: 'Referral', status: 'Applied',
      summary: 'Full-stack role owning features end-to-end. Strong emphasis on product taste and engineering quality.',
      timeline: [{ status: 'Applied', date: '2026-04-05', note: 'Referred by a friend' }],
      docs: {}
    },
    {
      id: uid(), company: 'Notion', title: 'Senior UX Engineer',
      date: '2026-03-28', type: 'Indeed', status: 'Rejected',
      summary: 'Design-system-focused engineering role working closely with the design team on component architecture.',
      timeline: [
        { status: 'Applied',  date: '2026-03-28', note: '' },
        { status: 'Rejected', date: '2026-04-02', note: 'Rejection email received' },
      ],
      docs: {}
    }
  ];
}

// ── Utilities ────────────────────────────────────────────────
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function statusClass(s) { return 'status--' + s.replace(/\s+/g, '-'); }
function formatDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return new Date(+y, +m - 1, +d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function todayISO() { return new Date().toISOString().slice(0, 10); }
function initials(c) { return c.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); }
function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

// ── App DOM refs ─────────────────────────────────────────────
const openModalBtn  = document.getElementById('open-modal-btn');
const modalOverlay  = document.getElementById('modal-overlay');
const modalCloseBtn = document.getElementById('modal-close-btn');
const cancelBtn     = document.getElementById('cancel-btn');
const appForm       = document.getElementById('app-form');
const modalTitle    = document.getElementById('modal-title');
const submitBtn     = document.getElementById('submit-btn');
const nextStepBtn   = document.getElementById('next-step-btn');
const prevStepBtn   = document.getElementById('prev-step-btn');
const formPage1     = document.getElementById('form-page-1');
const formPage2     = document.getElementById('form-page-2');
const formSteps     = document.querySelectorAll('.form-step');

const drawerOverlay  = document.getElementById('drawer-overlay');
const drawerCloseBtn = document.getElementById('drawer-close-btn');
const drawerEditBtn  = document.getElementById('drawer-edit-btn');
const drawerDeleteBtn= document.getElementById('drawer-delete-btn');

const confirmOverlay  = document.getElementById('confirm-overlay');
const confirmCloseBtn = document.getElementById('confirm-close-btn');
const confirmCancelBtn= document.getElementById('confirm-cancel-btn');
const confirmDeleteBtn= document.getElementById('confirm-delete-btn');

const searchInput    = document.getElementById('search-input');
const filterStatus   = document.getElementById('filter-status');
const filterType     = document.getElementById('filter-type');
const clearFiltersBtn= document.getElementById('clear-filters-btn');
const sortSelect     = document.getElementById('sort-select');
const container      = document.getElementById('applications-container');
const emptyState     = document.getElementById('empty-state');
const statsRow       = document.getElementById('stats-row');
const resultsCount   = document.getElementById('results-count');

const fId      = document.getElementById('form-id');
const fCompany = document.getElementById('f-company');
const fTitle   = document.getElementById('f-title');
const fDate    = document.getElementById('f-date');
const fType    = document.getElementById('f-type');
const fStatus  = document.getElementById('f-status');
const fSummary = document.getElementById('f-summary');
const fCvInput    = document.getElementById('f-cv-input');
const fCoverInput = document.getElementById('f-cover-input');
const fCvName     = document.getElementById('f-cv-name');
const fCoverName  = document.getElementById('f-cover-name');

const suStatus = document.getElementById('su-status');
const suDate   = document.getElementById('su-date');
const suNote   = document.getElementById('su-note');
const suSave   = document.getElementById('su-save-btn');

// ── Hero Dashboard ───────────────────────────────────────────
function renderHero() {
  document.getElementById('hero-greeting-text').textContent = `${greeting()}, ${currentUser}`;

  const total    = applications.length;
  const active   = applications.filter(a => ACTIVE_STATUSES.includes(a.status)).length;
  const offers   = applications.filter(a => a.status === 'Offer Received' || a.status === 'Accepted').length;
  const rejected = applications.filter(a => a.status === 'Rejected').length;

  const kpis = [
    { num: total,    label: 'Total' },
    { num: active,   label: 'Active' },
    { num: offers,   label: 'Offers' },
    { num: rejected, label: 'Rejected' },
  ];

  const kpiEl = document.getElementById('hero-kpis');
  kpiEl.innerHTML = kpis.map((k, i) =>
    `<div class="hero-kpi${i > 0 ? '' : ''}">
       <span class="hero-kpi__num">${k.num}</span>
       <span class="hero-kpi__label">${k.label}</span>
     </div>`
  ).join('');

  // Progress: active / total (excluding withdrawn/rejected)
  const inPlay = total - rejected - applications.filter(a => a.status === 'Withdrawn').length;
  const pct = inPlay > 0 ? Math.round((active / inPlay) * 100) : 0;
  document.getElementById('hero-progress-pct').textContent = `${pct}% in progress`;
  requestAnimationFrame(() => {
    document.getElementById('hero-progress-fill').style.width = `${pct}%`;
  });

  // Funnel steps
  const funnel = ['Applied','Interview','Final Round','Offer Received','Accepted'];
  const funnelEl = document.getElementById('hero-funnel');
  funnelEl.innerHTML = funnel.map(s => {
    const n = applications.filter(a => a.status === s).length;
    return n > 0 ? `<span class="hero-funnel-step">${s}: ${n}</span>` : '';
  }).join('');
}

// ── Filtered list ────────────────────────────────────────────
function getFiltered() {
  const q    = searchInput.value.trim().toLowerCase();
  const stat = filterStatus.value;
  const type = filterType.value;
  const sort = sortSelect.value;

  let list = applications.filter(a => {
    const matchQ = !q || a.company.toLowerCase().includes(q) || a.title.toLowerCase().includes(q);
    const matchS = !stat || a.status === stat;
    const matchT = !type || a.type === type;
    let matchF   = true;
    if      (activeFilter === '_active')       matchF = ACTIVE_STATUSES.includes(a.status);
    else if (activeFilter === 'Offer Received') matchF = a.status === 'Offer Received' || a.status === 'Accepted';
    else if (activeFilter)                      matchF = a.status === activeFilter;
    return matchQ && matchS && matchT && matchF;
  });

  list.sort((a, b) => {
    if (sort === 'date-desc') return b.date.localeCompare(a.date);
    if (sort === 'date-asc')  return a.date.localeCompare(b.date);
    if (sort === 'company')   return a.company.localeCompare(b.company);
    if (sort === 'status')    return a.status.localeCompare(b.status);
    return 0;
  });
  return list;
}

// ── Render cards ─────────────────────────────────────────────
function render() {
  const list = getFiltered();
  resultsCount.textContent = list.length === 0 ? 'No results'
    : `${list.length} application${list.length !== 1 ? 's' : ''}`;

  container.innerHTML = '';
  emptyState.style.display = list.length === 0 ? 'flex' : 'none';
  list.forEach((app, i) => {
    const card = buildCard(app);
    card.style.animationDelay = `${i * 35}ms`;
    container.appendChild(card);
  });

  renderStats();
  renderHero();
}

function buildCard(app) {
  const hasDocs = app.docs && (app.docs.cv || app.docs.cover);
  const card = document.createElement('div');
  card.className = 'app-card';
  card.dataset.id = app.id;

  card.innerHTML = `
    <div class="app-card__logo">${initials(app.company)}</div>
    <div class="app-card__info">
      <div class="app-card__company">${esc(app.company)}</div>
      <div class="app-card__title">${esc(app.title)}</div>
      <div class="app-card__meta">
        <span class="status-badge ${statusClass(app.status)}">${esc(app.status)}</span>
        <span class="app-card__type-badge">${esc(app.type)}</span>
        ${hasDocs ? `<span class="app-card__doc-indicator">
          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          docs
        </span>` : ''}
      </div>
    </div>
    <div class="app-card__date">${formatDate(app.date)}</div>
  `;
  card.addEventListener('click', () => openDrawer(app.id));
  return card;
}

// ── Stats row ────────────────────────────────────────────────
function renderStats() {
  const total    = applications.length;
  const active   = applications.filter(a => ACTIVE_STATUSES.includes(a.status)).length;
  const offers   = applications.filter(a => a.status === 'Offer Received' || a.status === 'Accepted').length;
  const rejected = applications.filter(a => a.status === 'Rejected').length;

  const cards = [
    { key: '',               label: 'Total',    num: total,    cls: 'stat-card--total'    },
    { key: '_active',        label: 'Active',   num: active,   cls: 'stat-card--active'   },
    { key: 'Offer Received', label: 'Offers',   num: offers,   cls: 'stat-card--offer'    },
    { key: 'Rejected',       label: 'Rejected', num: rejected, cls: 'stat-card--rejected' },
  ];

  statsRow.innerHTML = '';
  cards.forEach(c => {
    const el = document.createElement('div');
    el.className = `stat-card ${c.cls}${activeFilter === c.key ? ' active' : ''}`;
    el.innerHTML = `<span class="stat-num">${c.num}</span><span class="stat-label">${c.label}</span>`;
    el.addEventListener('click', () => { activeFilter = activeFilter === c.key ? '' : c.key; render(); });
    statsRow.appendChild(el);
  });
}

// ── Modal – multi-step ───────────────────────────────────────
function setFormStep(step) {
  formPage1.style.display = step === 1 ? '' : 'none';
  formPage2.style.display = step === 2 ? '' : 'none';
  formSteps.forEach(s => {
    const n = +s.dataset.step;
    s.classList.toggle('active', n === step);
    s.classList.toggle('done',   n < step);
  });
}

function openModal(id = null) {
  editingId    = id;
  pendingCv    = null;
  pendingCover = null;
  fCvName.textContent    = '';
  fCoverName.textContent = '';

  modalTitle.textContent = id ? 'Edit Application' : 'New Application';
  submitBtn.textContent  = id ? 'Save Changes' : 'Save Application';
  clearForm();
  setFormStep(1);

  if (id) {
    const app = applications.find(a => a.id === id);
    if (!app) return;
    fId.value      = app.id;
    fCompany.value = app.company;
    fTitle.value   = app.title;
    fDate.value    = app.date;
    fType.value    = app.type;
    fStatus.value  = app.status;
    fSummary.value = app.summary || '';
    // If editing, reflect existing docs
    if (app.docs?.cv)    fCvName.textContent    = app.docs.cv.name;
    if (app.docs?.cover) fCoverName.textContent = app.docs.cover.name;
  } else {
    fDate.value = todayISO();
  }

  modalOverlay.classList.add('open');
  fCompany.focus();
}

function closeModal() {
  modalOverlay.classList.remove('open');
  editingId = null;
  clearForm();
}

function clearForm() {
  appForm.querySelectorAll('input:not([type=file]), select, textarea').forEach(el => {
    el.value = '';
    el.classList.remove('invalid');
  });
  fCvInput.value    = '';
  fCoverInput.value = '';
  fCvName.textContent    = '';
  fCoverName.textContent = '';
}

function validateStep1() {
  let ok = true;
  [fCompany, fTitle, fDate, fType, fStatus].forEach(el => {
    if (!el.value.trim()) { el.classList.add('invalid'); ok = false; }
    else el.classList.remove('invalid');
  });
  return ok;
}

nextStepBtn.addEventListener('click', () => {
  if (!validateStep1()) return;
  setFormStep(2);
});
prevStepBtn.addEventListener('click', () => setFormStep(1));

// File pickers in the modal
fCvInput.addEventListener('change', e => {
  const f = e.target.files[0];
  pendingCv = f || null;
  fCvName.textContent = f ? f.name : '';
});
fCoverInput.addEventListener('change', e => {
  const f = e.target.files[0];
  pendingCover = f || null;
  fCoverName.textContent = f ? f.name : '';
});

appForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (!validateStep1()) { setFormStep(1); return; }

  const wasEditing = !!editingId;
  const existingApp = editingId ? applications.find(a => a.id === editingId) : null;
  const oldStatus   = existingApp ? existingApp.status : null;
  const newStatus   = fStatus.value;

  const data = {
    id:       fId.value || uid(),
    company:  fCompany.value.trim(),
    title:    fTitle.value.trim(),
    date:     fDate.value,
    type:     fType.value,
    status:   newStatus,
    summary:  fSummary.value.trim(),
    timeline: existingApp ? (existingApp.timeline || []) : [],
    docs:     existingApp ? { ...(existingApp.docs || {}) } : {},
  };

  // Timeline
  if (!wasEditing) {
    data.timeline = [{ status: newStatus, date: data.date, note: 'Application submitted' }];
  } else if (oldStatus && oldStatus !== newStatus) {
    data.timeline = [...data.timeline, { status: newStatus, date: todayISO(), note: `Updated from ${oldStatus}` }];
  }

  // Save pending docs to IndexedDB (only if new files chosen)
  if (pendingCv) {
    await dbPut(`${data.id}_cv`, pendingCv);
    data.docs.cv = { name: pendingCv.name };
  }
  if (pendingCover) {
    await dbPut(`${data.id}_cover`, pendingCover);
    data.docs.cover = { name: pendingCover.name };
  }

  if (wasEditing) {
    const idx = applications.findIndex(a => a.id === editingId);
    if (idx !== -1) applications[idx] = data;
  } else {
    applications.unshift(data);
  }

  saveToStorage();
  closeModal();
  render();
  if (wasEditing) openDrawer(data.id);
});

[fCompany, fTitle, fDate, fType, fStatus].forEach(el => {
  el.addEventListener('blur', () => {
    if (!el.value.trim()) el.classList.add('invalid');
    else el.classList.remove('invalid');
  });
});

// ── Drawer ───────────────────────────────────────────────────
function openDrawer(id) {
  const app = applications.find(a => a.id === id);
  if (!app) return;
  currentDrawerId = id;
  deletingId      = id;

  document.getElementById('d-company').textContent = app.company;
  document.getElementById('d-title').textContent   = app.title;
  document.getElementById('d-date').textContent    = formatDate(app.date);
  document.getElementById('d-type').textContent    = app.type;

  const badge = document.getElementById('d-status-badge');
  badge.className   = `status-badge ${statusClass(app.status)}`;
  badge.textContent = app.status;

  document.getElementById('d-summary').textContent = app.summary || '';

  // Reset status-update form
  suStatus.value = '';
  suDate.value   = todayISO();
  suNote.value   = '';

  renderTimeline(app);
  renderDrawerDocs(app);

  drawerOverlay.classList.add('open');
}
function closeDrawer() {
  drawerOverlay.classList.remove('open');
  currentDrawerId = null;
}

// ── Timeline ─────────────────────────────────────────────────
function renderTimeline(app) {
  const el = document.getElementById('d-timeline');
  el.innerHTML = '';
  const items = app.timeline || [];

  if (!items.length) {
    el.innerHTML = '<p class="timeline-empty">No history yet.</p>';
    return;
  }

  items.forEach((entry, idx) => {
    const isLatest = idx === items.length - 1;
    const item = document.createElement('div');
    item.className = 'timeline-item';

    item.innerHTML = `
      ${!isLatest ? '<div class="timeline-spine"></div>' : ''}
      <div class="timeline-dot${isLatest ? ' timeline-dot--latest' : ''}"></div>
      <div class="timeline-content">
        <div class="timeline-header">
          <span class="status-badge ${statusClass(entry.status)}">${esc(entry.status)}</span>
          <span class="timeline-date">${formatDate(entry.date)}</span>
          <button class="timeline-delete" data-idx="${idx}" title="Remove">&times;</button>
        </div>
        ${entry.note ? `<p class="timeline-note">${esc(entry.note)}</p>` : ''}
      </div>
    `;

    item.querySelector('.timeline-delete').addEventListener('click', e => {
      e.stopPropagation();
      const a = applications.find(x => x.id === currentDrawerId);
      if (!a) return;
      a.timeline.splice(idx, 1);
      if (a.timeline.length) a.status = a.timeline[a.timeline.length - 1].status;
      saveToStorage();
      render();
      openDrawer(currentDrawerId);
    });

    el.appendChild(item);
  });
}

suSave.addEventListener('click', () => {
  if (!currentDrawerId) return;
  const newStatus = suStatus.value;
  if (!newStatus) { suStatus.style.outline = '2px solid var(--danger)'; return; }
  suStatus.style.outline = '';

  const app = applications.find(a => a.id === currentDrawerId);
  if (!app) return;

  app.timeline = app.timeline || [];
  app.timeline.push({ status: newStatus, date: suDate.value || todayISO(), note: suNote.value.trim() });
  app.status = newStatus;

  saveToStorage();
  render();
  openDrawer(currentDrawerId);
});
suStatus.addEventListener('change', () => { suStatus.style.outline = ''; });

// ── Drawer docs (view-only) ───────────────────────────────────
function renderDrawerDocs(app) {
  const el = document.getElementById('d-docs');
  el.innerHTML = '';

  const slots = [
    { key: 'cv',    label: 'CV / Resume',  iconPath: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8' },
    { key: 'cover', label: 'Cover Letter', iconPath: 'M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6' },
  ];

  slots.forEach(slot => {
    const meta = (app.docs || {})[slot.key];
    const div  = document.createElement('div');
    div.className = 'doc-slot';

    div.innerHTML = `
      <div class="doc-slot__label">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${slot.iconPath}"/></svg>
        ${slot.label}
      </div>
      <div class="doc-slot__content" id="ds-${slot.key}"></div>
    `;
    el.appendChild(div);

    const content = div.querySelector(`#ds-${slot.key}`);
    if (meta && meta.name) {
      const pill = document.createElement('button');
      pill.className = 'doc-view-pill';
      pill.title     = 'Open in new tab';
      pill.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        <span class="doc-view-pill__name">${esc(meta.name)}</span>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="margin-left:auto;flex-shrink:0"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
      `;
      pill.addEventListener('click', () => viewDocFile(app.id, slot.key));
      content.appendChild(pill);
    } else {
      content.innerHTML = '<span class="doc-none">No file attached</span>';
    }
  });
}

async function viewDocFile(appId, doctype) {
  const file = await dbGet(`${appId}_${doctype}`);
  if (!file) { alert('File not found. It may have been cleared by the browser. Please re-upload via Edit.'); return; }
  const blob = file instanceof Blob ? file : new Blob([file], { type: 'application/pdf' });
  const url  = URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ── Delete ───────────────────────────────────────────────────
function openConfirm()  { confirmOverlay.classList.add('open'); }
function closeConfirm() { confirmOverlay.classList.remove('open'); }

async function performDelete() {
  for (const t of ['cv','cover']) {
    await dbDelete(`${deletingId}_${t}`).catch(() => {});
  }
  applications = applications.filter(a => a.id !== deletingId);
  saveToStorage();
  closeConfirm();
  closeDrawer();
  render();
}

// ── Event wiring ─────────────────────────────────────────────
openModalBtn.addEventListener('click', () => openModal());
modalCloseBtn.addEventListener('click', closeModal);
cancelBtn.addEventListener('click', closeModal);
modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });

drawerCloseBtn.addEventListener('click', closeDrawer);
drawerOverlay.addEventListener('click', e => { if (e.target === drawerOverlay) closeDrawer(); });
drawerEditBtn.addEventListener('click', () => { const id = currentDrawerId; closeDrawer(); openModal(id); });
drawerDeleteBtn.addEventListener('click', openConfirm);

confirmCloseBtn.addEventListener('click', closeConfirm);
confirmCancelBtn.addEventListener('click', closeConfirm);
confirmDeleteBtn.addEventListener('click', performDelete);
confirmOverlay.addEventListener('click', e => { if (e.target === confirmOverlay) closeConfirm(); });

searchInput.addEventListener('input', render);
filterStatus.addEventListener('change', render);
filterType.addEventListener('change', render);
sortSelect.addEventListener('change', render);
clearFiltersBtn.addEventListener('click', () => {
  searchInput.value = filterStatus.value = filterType.value = '';
  activeFilter = '';
  render();
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (confirmOverlay.classList.contains('open')) closeConfirm();
  else if (modalOverlay.classList.contains('open'))  closeModal();
  else if (drawerOverlay.classList.contains('open')) closeDrawer();
});

// ── Boot ─────────────────────────────────────────────────────
function bootApp() {
  applications = loadFromStorage();
  appShell.style.display       = '';
  loginScreen.style.display    = 'none';
  registerScreen.style.display = 'none';
  userChip.textContent         = currentUser;
  render();
}

openDB().then(() => {
  const saved = getSession();
  if (saved) {
    currentUser = saved;
    bootApp();
  }
  // else login screen is already showing
});
