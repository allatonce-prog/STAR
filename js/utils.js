// ============================================================
// STERLEIGH POS - Shared Utilities
// ============================================================
const Utils = {
  fmt(n) {
    return `${APP.currency}${parseFloat(n||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  },
  date(ts) {
    if (!ts) return '—';
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    return d.toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric'});
  },
  datetime(ts) {
    if (!ts) return '—';
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    return d.toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  },
  ref(prefix='TXN') {
    return `${prefix}-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${Math.random().toString(36).substr(2,6).toUpperCase()}`;
  },
  dateRange(period) {
    const end = new Date(); end.setHours(23,59,59,999);
    const start = new Date();
    if (period==='today') start.setHours(0,0,0,0);
    else if (period==='week') { start.setDate(start.getDate()-7); start.setHours(0,0,0,0); }
    else if (period==='month') { start.setDate(1); start.setHours(0,0,0,0); }
    else if (period==='year') { start.setMonth(0,1); start.setHours(0,0,0,0); }
    return { start, end };
  },
  debounce(fn, ms=300) {
    let t; return (...a) => { clearTimeout(t); t = setTimeout(()=>fn(...a), ms); };
  },

  // ---- Toast notifications ----
  toast(msg, type='info', dur=3500) {
    let box = document.getElementById('toast-box');
    if (!box) { box = document.createElement('div'); box.id = 'toast-box'; document.body.appendChild(box); }
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    const icons = {success:'ri-checkbox-circle-line',error:'ri-close-circle-line',warning:'ri-error-warning-line',info:'ri-information-line'};
    el.innerHTML = `<i class="${icons[type]||icons.info}"></i><span>${msg}</span>`;
    box.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(()=>el.remove(), 350); }, dur);
  },

  // ---- Loading overlay ----
  loading(show, msg='Please wait…') {
    let el = document.getElementById('loading-overlay');
    if (!el) {
      el = document.createElement('div'); el.id='loading-overlay';
      el.innerHTML = `<div class="ld-box"><div class="ld-spin"></div><p>${msg}</p></div>`;
      document.body.appendChild(el);
    }
    el.style.display = show ? 'flex' : 'none';
  },

  // ---- Confirm dialog ----
  confirm(msg, title='Confirm Action') {
    return new Promise(resolve => {
      const wrap = document.createElement('div');
      wrap.className = 'confirm-overlay';
      wrap.innerHTML = `
        <div class="confirm-box">
          <h3>${title}</h3><p>${msg}</p>
          <div class="confirm-btns">
            <button class="btn btn-ghost" id="cn-no">Cancel</button>
            <button class="btn btn-danger" id="cn-yes">Confirm</button>
          </div>
        </div>`;
      document.body.appendChild(wrap);
      wrap.querySelector('#cn-no').onclick  = () => { wrap.remove(); resolve(false); };
      wrap.querySelector('#cn-yes').onclick = () => { wrap.remove(); resolve(true); };
    });
  },

  // ---- Init sidebar user widget ----
  initSidebarUser(data) {
    const name = document.getElementById('user-name');
    const role = document.getElementById('user-role');
    const avatar = document.getElementById('user-avatar');
    if (name) name.textContent = data.name || 'User';
    if (role) role.textContent = data.role;
    if (avatar) avatar.textContent = (data.name||'U')[0].toUpperCase();
  },

  // ---- Active nav highlight ----
  setActiveNav(id) {
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    const el = document.getElementById(id);
    if (el) el.classList.add('active');
  }
};
