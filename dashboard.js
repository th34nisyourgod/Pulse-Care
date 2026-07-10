/* =========================================================================
   dashboard.js — powers dashboard.html
   Renders a different view depending on session.role. Every place a
   value from the DB is written into the page goes through esc() first,
   since medical notes / names are user-supplied and must be treated as
   untrusted text, not markup.
   ========================================================================= */

const esc = Security.escapeHTML;
let SESSION = null;
let sessionWarningTimer = null;
let sessionCountdownTimer = null;

document.addEventListener('DOMContentLoaded', async () => {
  await DB.seedIfEmpty();
  SESSION = Security.Session.requireRole('patient', 'doctor', 'admin');
  if (!SESSION) return; // requireRole already redirected

  renderShell();
  routeToRoleView();
  wireGlobalActions();
  startSessionWatch();
});

/* ---------------------------------------------------------------------
   Shell: header, role badge, nav
   --------------------------------------------------------------------- */
function renderShell() {
  document.getElementById('userName').textContent = SESSION.fullName;
  document.getElementById('userRole').textContent = SESSION.role;
  document.getElementById('userRole').className = 'role-badge role-' + SESSION.role;
  document.getElementById('sessionCsrf').value = SESSION.csrfToken;
}

function routeToRoleView() {
  const view = document.getElementById('view');
  if (SESSION.role === 'patient') view.innerHTML = patientTemplate();
  if (SESSION.role === 'doctor') view.innerHTML = doctorTemplate();
  if (SESSION.role === 'admin') view.innerHTML = adminTemplate();

  if (SESSION.role === 'patient') wirePatientView();
  if (SESSION.role === 'doctor') wireDoctorView();
  if (SESSION.role === 'admin') wireAdminView();
}

function wireGlobalActions() {
  document.getElementById('logoutBtn').addEventListener('click', () => {
    DB.Audit.log(SESSION.username, 'logout', 'Manual logout.');
    Security.Session.destroy();
    window.location.href = 'login.html';
  });
}

/* =========================================================================
   PATIENT VIEW
   ========================================================================= */
function patientTemplate() {
  const me = DB.Users.findById(SESSION.userId);
  const appts = DB.Appointments.forPatient(SESSION.userId);
  const records = DB.Records.forPatient(SESSION.userId);
  const doctors = DB.Users.byRole('doctor');

  return `
    <div class="dash-grid">
      <div class="dash-card">
        <h3>My profile</h3>
        <dl class="profile-list">
          <div><dt>Name</dt><dd>${esc(me.fullName)}</dd></div>
          <div><dt>Email</dt><dd>${esc(me.email)}</dd></div>
          <div><dt>Phone</dt><dd>${esc(me.phone)}</dd></div>
        </dl>
      </div>

      <div class="dash-card">
        <h3>Book an appointment</h3>
        <form id="bookForm" class="stack-form">
          <input type="hidden" name="csrf" value="${esc(SESSION.csrfToken)}">
          <div class="field">
            <label for="apDoctor">Doctor</label>
            <select id="apDoctor" required>
              <option value="">Choose a doctor</option>
              ${doctors.map(d => `<option value="${esc(d.id)}" data-dept="${esc(d.department || '')}">${esc(d.fullName)} — ${esc(d.department || 'General')}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="apDate">Date</label>
            <input type="date" id="apDate" required>
          </div>
          <div class="field">
            <label for="apTime">Time</label>
            <input type="time" id="apTime" required>
          </div>
          <div class="field">
            <label for="apNotes">Notes (optional)</label>
            <textarea id="apNotes" rows="2" maxlength="300"></textarea>
          </div>
          <button class="btn btn-primary" type="submit">Request appointment</button>
          <p class="form-note" id="bookNote"></p>
        </form>
      </div>

      <div class="dash-card wide">
        <h3>My appointments</h3>
        ${appts.length ? tableAppointments(appts, false) : `<p class="empty">No appointments yet.</p>`}
      </div>

      <div class="dash-card wide">
        <h3>My medical records</h3>
        ${records.length ? tableRecords(records) : `<p class="empty">No records on file.</p>`}
      </div>
    </div>
  `;
}

function wirePatientView() {
  const form = document.getElementById('bookForm');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const csrf = form.querySelector('[name="csrf"]').value;
    if (!Security.Session.verifyCsrf(csrf)) {
      document.getElementById('bookNote').textContent = 'Session check failed. Please refresh and try again.';
      return;
    }
    const doctorSelect = document.getElementById('apDoctor');
    const doctorId = doctorSelect.value;
    const department = doctorSelect.selectedOptions[0]?.dataset.dept || 'General';
    const date = document.getElementById('apDate').value;
    const time = document.getElementById('apTime').value;
    const notes = document.getElementById('apNotes').value.trim();

    if (!doctorId || !date || !time) {
      document.getElementById('bookNote').textContent = 'Please fill in doctor, date and time.';
      return;
    }
    const doctor = DB.Users.findById(doctorId);
    const me = DB.Users.findById(SESSION.userId);

    DB.Appointments.add({
      patientId: me.id, patientName: me.fullName,
      doctorId: doctor.id, doctorName: doctor.fullName,
      department, date, time, notes, status: 'Pending'
    });
    DB.Audit.log(SESSION.username, 'appointment_booked', `With ${doctor.fullName} on ${date}`);
    routeToRoleView();
  });
}

/* =========================================================================
   DOCTOR VIEW
   ========================================================================= */
function doctorTemplate() {
  const appts = DB.Appointments.forDoctor(SESSION.userId);
  const patientIds = [...new Set(appts.map(a => a.patientId))];
  const patients = patientIds.map(id => DB.Users.findById(id)).filter(Boolean);

  return `
    <div class="dash-grid">
      <div class="dash-card wide">
        <h3>My appointments</h3>
        ${appts.length ? tableAppointments(appts, true) : `<p class="empty">No appointments assigned.</p>`}
      </div>

      <div class="dash-card">
        <h3>Add a medical record</h3>
        <form id="recordForm" class="stack-form">
          <input type="hidden" name="csrf" value="${esc(SESSION.csrfToken)}">
          <div class="field">
            <label for="recPatient">Patient</label>
            <select id="recPatient" required>
              <option value="">Choose a patient</option>
              ${patients.map(p => `<option value="${esc(p.id)}">${esc(p.fullName)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="recDiagnosis">Diagnosis</label>
            <input type="text" id="recDiagnosis" maxlength="120" required>
          </div>
          <div class="field">
            <label for="recPrescription">Prescription</label>
            <input type="text" id="recPrescription" maxlength="150">
          </div>
          <div class="field">
            <label for="recNotes">Notes</label>
            <textarea id="recNotes" rows="3" maxlength="500"></textarea>
          </div>
          <button class="btn btn-primary" type="submit">Save record</button>
          <p class="form-note" id="recordNote"></p>
        </form>
      </div>

      <div class="dash-card">
        <h3>Patients under my care</h3>
        ${patients.length ? `<ul class="simple-list">${patients.map(p => `<li>${esc(p.fullName)} — ${esc(p.email)}</li>`).join('')}</ul>` : `<p class="empty">No patients yet.</p>`}
      </div>
    </div>
  `;
}

function wireDoctorView() {
  document.querySelectorAll('[data-status-action]').forEach(btn => {
    btn.addEventListener('click', () => {
      const { apptId, status } = btn.dataset;
      DB.Appointments.updateStatus(apptId, status);
      DB.Audit.log(SESSION.username, 'appointment_status_changed', `${apptId} -> ${status}`);
      routeToRoleView();
    });
  });

  const form = document.getElementById('recordForm');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const csrf = form.querySelector('[name="csrf"]').value;
    if (!Security.Session.verifyCsrf(csrf)) {
      document.getElementById('recordNote').textContent = 'Session check failed. Please refresh and try again.';
      return;
    }
    const patientId = document.getElementById('recPatient').value;
    const diagnosis = document.getElementById('recDiagnosis').value.trim();
    const prescription = document.getElementById('recPrescription').value.trim();
    const notes = document.getElementById('recNotes').value.trim();

    if (!patientId || !diagnosis) {
      document.getElementById('recordNote').textContent = 'Choose a patient and enter a diagnosis.';
      return;
    }
    const doctor = DB.Users.findById(SESSION.userId);
    DB.Records.add({
      patientId, doctorId: doctor.id, doctorName: doctor.fullName,
      date: new Date().toISOString().slice(0, 10),
      diagnosis, prescription, notes
    });
    DB.Audit.log(SESSION.username, 'record_added', `For patient ${patientId}`);
    routeToRoleView();
  });
}

/* =========================================================================
   ADMIN VIEW
   ========================================================================= */
function adminTemplate() {
  const users = DB.Users.all();
  const appts = DB.Appointments.all();
  const audit = DB.Audit.all().slice(0, 40);

  return `
    <div class="dash-grid">
      <div class="dash-card">
        <h3>System overview</h3>
        <dl class="profile-list">
          <div><dt>Total users</dt><dd>${users.length}</dd></div>
          <div><dt>Doctors</dt><dd>${users.filter(u => u.role === 'doctor').length}</dd></div>
          <div><dt>Patients</dt><dd>${users.filter(u => u.role === 'patient').length}</dd></div>
          <div><dt>Appointments</dt><dd>${appts.length}</dd></div>
        </dl>
      </div>

      <div class="dash-card wide">
        <h3>User accounts</h3>
        <table class="data-table">
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${users.map(u => `
              <tr>
                <td>${esc(u.fullName)}</td>
                <td>${esc(u.username)}</td>
                <td><span class="role-badge role-${esc(u.role)}">${esc(u.role)}</span></td>
                <td>${u.active === false ? '<span class="tag tag-off">Disabled</span>' : '<span class="tag tag-on">Active</span>'}</td>
                <td>${u.id === SESSION.userId ? '' : `<button class="btn-link" data-toggle-user="${esc(u.id)}">${u.active === false ? 'Enable' : 'Disable'}</button>`}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="dash-card wide">
        <h3>All appointments</h3>
        ${appts.length ? tableAppointments(appts, false, true) : `<p class="empty">No appointments yet.</p>`}
      </div>

      <div class="dash-card wide">
        <h3>Security audit log</h3>
        <table class="data-table">
          <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Detail</th></tr></thead>
          <tbody>
            ${audit.map(a => `
              <tr>
                <td>${esc(new Date(a.timestamp).toLocaleString())}</td>
                <td>${esc(a.actor)}</td>
                <td>${esc(a.action)}</td>
                <td>${esc(a.detail)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function wireAdminView() {
  document.querySelectorAll('[data-toggle-user]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleUser;
      const user = DB.Users.findById(id);
      DB.Users.update(id, { active: user.active === false ? true : false });
      DB.Audit.log(SESSION.username, 'user_toggled', `${user.username} -> active:${user.active === false}`);
      routeToRoleView();
    });
  });
}

/* =========================================================================
   Shared table renderers
   ========================================================================= */
function tableAppointments(list, showActions, showPatient) {
  return `
    <table class="data-table">
      <thead>
        <tr>
          ${showPatient ? '<th>Patient</th>' : ''}
          <th>${showActions ? 'Patient' : 'Doctor'}</th>
          <th>Department</th><th>Date</th><th>Time</th><th>Status</th>${showActions ? '<th></th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${list.map(a => `
          <tr>
            ${showPatient ? `<td>${esc(a.patientName)}</td>` : ''}
            <td>${esc(showActions ? a.patientName : a.doctorName)}</td>
            <td>${esc(a.department)}</td>
            <td>${esc(a.date)}</td>
            <td>${esc(a.time)}</td>
            <td><span class="tag tag-${statusTagClass(a.status)}">${esc(a.status)}</span></td>
            ${showActions ? `<td class="actions-cell">
              <button class="btn-link" data-status-action data-appt-id="${esc(a.id)}" data-status="Confirmed">Confirm</button>
              <button class="btn-link" data-status-action data-appt-id="${esc(a.id)}" data-status="Completed">Complete</button>
              <button class="btn-link danger" data-status-action data-appt-id="${esc(a.id)}" data-status="Cancelled">Cancel</button>
            </td>` : ''}
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function tableRecords(list) {
  return `
    <table class="data-table">
      <thead><tr><th>Date</th><th>Doctor</th><th>Diagnosis</th><th>Prescription</th><th>Notes</th></tr></thead>
      <tbody>
        ${list.map(r => `
          <tr>
            <td>${esc(r.date)}</td>
            <td>${esc(r.doctorName)}</td>
            <td>${esc(r.diagnosis)}</td>
            <td>${esc(r.prescription || '—')}</td>
            <td>${esc(r.notes || '—')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function statusTagClass(status) {
  if (status === 'Confirmed') return 'on';
  if (status === 'Cancelled') return 'off';
  if (status === 'Completed') return 'on';
  return 'pending';
}

/* =========================================================================
   Session expiry watch — warns the user, then logs them out automatically.
   Demonstrates a session lifecycle instead of an unlimited login.
   ========================================================================= */
function startSessionWatch() {
  clearInterval(sessionCountdownTimer);
  sessionCountdownTimer = setInterval(() => {
    const session = Security.Session.get();
    if (!session) {
      window.location.href = 'login.html';
      return;
    }
    const msLeft = session.expiresAt - Date.now();
    const warning = document.getElementById('sessionWarning');
    if (msLeft <= 60000 && msLeft > 0) {
      warning.style.display = 'flex';
      document.getElementById('sessionCountdown').textContent = Math.ceil(msLeft / 1000);
    } else if (msLeft <= 0) {
      DB.Audit.log(SESSION.username, 'session_expired', 'Auto logout after inactivity.');
      Security.Session.destroy();
      window.location.href = 'login.html';
    } else {
      warning.style.display = 'none';
    }
  }, 1000);

  document.getElementById('stayActiveBtn').addEventListener('click', () => {
    Security.Session.refresh();
    document.getElementById('sessionWarning').style.display = 'none';
  });

  // Any click on the dashboard counts as activity and refreshes the session.
  document.addEventListener('click', () => {
    if (Security.Session.get()) Security.Session.refresh();
  });
}
