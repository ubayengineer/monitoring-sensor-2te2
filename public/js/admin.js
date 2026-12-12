const adminTabs = Array.from(document.querySelectorAll('.admin-nav-tab'));
const adminPanels = {
  monitoring: document.getElementById('panel-monitoring'),
  accounts: document.getElementById('panel-accounts'),
  security: document.getElementById('panel-security')
};

const accountFeedback = document.getElementById('account-feedback');
const securityFeedback = document.getElementById('security-feedback');
const createUserForm = document.getElementById('create-user-form');
const usersTableBody = document.getElementById('users-table-body');
const locksTableBody = document.getElementById('locks-table-body');
const securityLogsBody = document.getElementById('security-logs-body');
const refreshUsersBtn = document.getElementById('refresh-users-btn');
const refreshSecurityBtn = document.getElementById('refresh-security-btn');

let currentAdminName = '';

function showFeedback(target, message, type = 'success') {
  if (!target) return;
  target.textContent = message;
  target.className = `admin-feedback ${type}`;
  target.hidden = false;
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function formatTimestamp(value) {
  if (!value) return 'Belum pernah';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

async function adminApi(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(options.headers || {})
    },
    cache: 'no-store'
  });

  if (response.status === 401) {
    window.location.assign('/login');
    throw new Error('Sesi berakhir.');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Permintaan gagal (${response.status}).`);
  }
  return data;
}

async function loadCurrentAdminIdentity() {
  try {
    const me = await adminApi('/api/me');
    currentAdminName = me.username || me.nama || '';
  } catch (error) {
    // Handled by dashboard.js / adminApi
  }
}

function getStatusLabel(status) {
  if (status === 'active') return 'Aktif (Acc)';
  if (status === 'pending') return 'Pending';
  return 'Ditolak (Reject)';
}

async function loadUsers() {
  try {
    const [{ users }] = await Promise.all([
      adminApi('/api/admin/users'),
      currentAdminName ? Promise.resolve() : loadCurrentAdminIdentity()
    ]);

    document.getElementById('stat-total-users').textContent = String(users.length);
    document.getElementById('stat-admin-users').textContent = String(users.filter((u) => u.role === 'admin').length);
    document.getElementById('stat-regular-users').textContent = String(users.filter((u) => u.role !== 'admin').length);
    document.getElementById('stat-restricted-users').textContent = String(
      users.filter((u) => u.status !== 'active' || u.isLocked).length
    );

    usersTableBody.replaceChildren();
    if (!users.length) {
      const row = makeEl('tr');
      const cell = makeEl('td', 'table-empty', 'Belum ada akun terdaftar.');
      cell.colSpan = 6;
      row.appendChild(cell);
      usersTableBody.appendChild(row);
      return;
    }

    users.forEach((user) => {
      const loginKey = user.username || user.nama;
      const isSelf = loginKey.toLowerCase() === currentAdminName.toLowerCase();
      const row = makeEl('tr');

      const nameCell = makeEl('td');
      nameCell.appendChild(makeEl('strong', '', loginKey));
      if (user.nama && user.nama !== loginKey) {
        nameCell.appendChild(document.createTextNode(` · ${user.nama}`));
      }
      if (isSelf) {
        nameCell.appendChild(document.createTextNode(' (Anda)'));
      }
      row.appendChild(nameCell);

      const roleCell = makeEl('td');
      roleCell.appendChild(makeEl('span', `badge-pill ${user.role}`, user.role === 'admin' ? 'Admin' : 'User'));
      row.appendChild(roleCell);

      const statusCell = makeEl('td');
      statusCell.appendChild(makeEl('span', `badge-pill ${user.status}`, getStatusLabel(user.status)));
      row.appendChild(statusCell);

      const lockCell = makeEl('td');
      lockCell.appendChild(
        makeEl('span', `badge-pill ${user.isLocked ? 'locked' : 'active'}`, user.isLocked ? 'Terkunci' : 'Normal')
      );
      row.appendChild(lockCell);

      row.appendChild(makeEl('td', '', formatTimestamp(user.last_login_at)));

      const actionCell = makeEl('td');
      const actions = makeEl('div', 'inline-actions');

      const nextRole = user.role === 'admin' ? 'user' : 'admin';
      const roleBtn = makeEl('button', 'btn-sm', nextRole === 'admin' ? 'Jadikan Admin' : 'Jadikan User');
      roleBtn.type = 'button';
      roleBtn.disabled = isSelf;
      roleBtn.addEventListener('click', () => updateUserField(loginKey, { role: nextRole }));
      actions.appendChild(roleBtn);

      if (user.status !== 'active') {
        const approveBtn = makeEl('button', 'btn-sm success', user.status === 'pending' ? 'Setujui (Acc)' : 'Aktifkan');
        approveBtn.type = 'button';
        approveBtn.disabled = isSelf;
        approveBtn.addEventListener('click', () => updateUserField(loginKey, { status: 'active' }));
        actions.appendChild(approveBtn);
      }
      if (user.status !== 'suspended') {
        const suspendBtn = makeEl('button', 'btn-sm warning', user.status === 'pending' ? 'Tolak' : 'Tangguhkan');
        suspendBtn.type = 'button';
        suspendBtn.disabled = isSelf;
        suspendBtn.addEventListener('click', () => updateUserField(loginKey, { status: 'suspended' }));
        actions.appendChild(suspendBtn);
      }

      if (user.isLocked) {
        const unlockBtn = makeEl('button', 'btn-sm success', 'Buka Kunci');
        unlockBtn.type = 'button';
        unlockBtn.addEventListener('click', () => unlockUserAccount(loginKey));
        actions.appendChild(unlockBtn);
      }

      const deleteBtn = makeEl('button', 'btn-sm danger', 'Hapus');
      deleteBtn.type = 'button';
      deleteBtn.disabled = isSelf;
      deleteBtn.addEventListener('click', () => deleteUserAccount(loginKey));
      actions.appendChild(deleteBtn);

      actionCell.appendChild(actions);
      row.appendChild(actionCell);
      usersTableBody.appendChild(row);
    });
  } catch (error) {
    showFeedback(accountFeedback, error.message, 'error');
  }
}

async function updateUserField(nama, payload) {
  try {
    await adminApi(`/api/admin/users/${encodeURIComponent(nama)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    showFeedback(accountFeedback, `Akun "${nama}" berhasil diperbarui.`, 'success');
    await Promise.all([loadUsers(), loadSecurity()]);
  } catch (error) {
    showFeedback(accountFeedback, error.message, 'error');
  }
}

async function unlockUserAccount(nama) {
  try {
    await adminApi(`/api/admin/users/${encodeURIComponent(nama)}/unlock`, { method: 'POST', body: '{}' });
    showFeedback(accountFeedback, `Kunci anti brute force untuk "${nama}" telah dibuka.`, 'success');
    await Promise.all([loadUsers(), loadSecurity()]);
  } catch (error) {
    showFeedback(accountFeedback, error.message, 'error');
  }
}

async function deleteUserAccount(nama) {
  if (!window.confirm(`Yakin ingin menghapus akun "${nama}" secara permanen?`)) return;
  try {
    await adminApi(`/api/admin/users/${encodeURIComponent(nama)}`, { method: 'DELETE' });
    showFeedback(accountFeedback, `Akun "${nama}" berhasil dihapus.`, 'success');
    await Promise.all([loadUsers(), loadSecurity()]);
  } catch (error) {
    showFeedback(accountFeedback, error.message, 'error');
  }
}

async function loadSecurity() {
  try {
    const { locks, logs } = await adminApi('/api/admin/security');

    locksTableBody.replaceChildren();
    if (!locks.length) {
      const row = makeEl('tr');
      const cell = makeEl('td', 'table-empty', 'Tidak ada IP atau akun yang sedang diblokir saat ini.');
      cell.colSpan = 6;
      row.appendChild(cell);
      locksTableBody.appendChild(row);
    } else {
      locks.forEach((lock) => {
        const row = makeEl('tr');
        row.appendChild(makeEl('td', '', lock.scope === 'ip' ? 'IP Rate Limit' : 'Akun + IP'));
        row.appendChild(makeEl('td', '', lock.ip));
        row.appendChild(makeEl('td', '', lock.username || 'Semua akun'));
        row.appendChild(makeEl('td', '', `${lock.retryAfterSeconds} detik`));
        row.appendChild(makeEl('td', '', `${lock.lockCount}x`));

        const actionCell = makeEl('td');
        const unlockBtn = makeEl('button', 'btn-sm success', 'Buka Kunci');
        unlockBtn.type = 'button';
        unlockBtn.addEventListener('click', async () => {
          try {
            await adminApi('/api/admin/security/unlock', {
              method: 'POST',
              body: JSON.stringify({ key: lock.key })
            });
            showFeedback(securityFeedback, 'Blokir login berhasil dibuka.', 'success');
            await Promise.all([loadSecurity(), loadUsers()]);
          } catch (error) {
            showFeedback(securityFeedback, error.message, 'error');
          }
        });
        actionCell.appendChild(unlockBtn);
        row.appendChild(actionCell);
        locksTableBody.appendChild(row);
      });
    }

    securityLogsBody.replaceChildren();
    if (!logs.length) {
      const row = makeEl('tr');
      const cell = makeEl('td', 'table-empty', 'Belum ada catatan aktivitas keamanan.');
      cell.colSpan = 5;
      row.appendChild(cell);
      securityLogsBody.appendChild(row);
    } else {
      logs.forEach((log) => {
        const row = makeEl('tr');
        row.appendChild(makeEl('td', '', formatTimestamp(log.created_at)));
        row.appendChild(makeEl('td', '', log.event_type));
        row.appendChild(makeEl('td', '', log.username || '—'));
        row.appendChild(makeEl('td', '', log.ip || '—'));
        row.appendChild(makeEl('td', '', log.detail || '—'));
        securityLogsBody.appendChild(row);
      });
    }
  } catch (error) {
    showFeedback(securityFeedback, error.message, 'error');
  }
}

function switchAdminTab(tabName) {
  adminTabs.forEach((tab) => {
    const selected = tab.dataset.adminTab === tabName;
    tab.setAttribute('aria-selected', String(selected));
  });
  Object.entries(adminPanels).forEach(([key, panel]) => {
    if (panel) panel.hidden = key !== tabName;
  });

  if (tabName === 'monitoring' && window.sensorlyDashboard) {
    window.sensorlyDashboard.renderChart();
  } else if (tabName === 'accounts') {
    loadUsers();
  } else if (tabName === 'security') {
    loadSecurity();
  }
}

adminTabs.forEach((tab) => {
  tab.addEventListener('click', () => switchAdminTab(tab.dataset.adminTab));
});

if (createUserForm) {
  createUserForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(createUserForm);
    try {
      await adminApi('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          nama: formData.get('nama'),
          password: formData.get('password'),
          role: formData.get('role'),
          status: formData.get('status')
        })
      });
      createUserForm.reset();
      showFeedback(accountFeedback, 'Akun baru berhasil dibuat.', 'success');
      await Promise.all([loadUsers(), loadSecurity()]);
    } catch (error) {
      showFeedback(accountFeedback, error.message, 'error');
    }
  });
}

if (refreshUsersBtn) refreshUsersBtn.addEventListener('click', loadUsers);
if (refreshSecurityBtn) refreshSecurityBtn.addEventListener('click', loadSecurity);

loadCurrentAdminIdentity();
