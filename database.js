/* =========================================================================
   database.js
   A localStorage-backed stand-in for a real database. Every write goes
   through here so the rest of the app never touches localStorage keys
   directly. Nothing here is a substitute for a real backend — it exists
   so the demo has persistent, multi-role data to secure and display.
   ========================================================================= */

const DB = (() => {

  const KEYS = {
    users: 'pc_users',
    appointments: 'pc_appointments',
    records: 'pc_records',
    audit: 'pc_audit'
  };

  function _read(key) {
    try { return JSON.parse(localStorage.getItem(key)) || []; }
    catch { return []; }
  }
  function _write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  function _id(prefix) {
    return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /* ---------------------------------------------------------------------
     Users
     --------------------------------------------------------------------- */
  const Users = {
    all() { return _read(KEYS.users); },
    findByUsername(username) {
      return Users.all().find(u => u.username.toLowerCase() === username.toLowerCase());
    },
    findById(id) {
      return Users.all().find(u => u.id === id);
    },
    add(user) {
      const users = Users.all();
      users.push(user);
      _write(KEYS.users, users);
      return user;
    },
    update(id, patch) {
      const users = Users.all();
      const idx = users.findIndex(u => u.id === id);
      if (idx === -1) return null;
      users[idx] = { ...users[idx], ...patch };
      _write(KEYS.users, users);
      return users[idx];
    },
    byRole(role) {
      return Users.all().filter(u => u.role === role && u.active !== false);
    }
  };

  /* ---------------------------------------------------------------------
     Appointments
     --------------------------------------------------------------------- */
  const Appointments = {
    all() { return _read(KEYS.appointments); },
    add(appt) {
      const list = Appointments.all();
      const record = { id: _id('appt'), status: 'Pending', createdAt: Date.now(), ...appt };
      list.push(record);
      _write(KEYS.appointments, list);
      return record;
    },
    updateStatus(id, status) {
      const list = Appointments.all();
      const idx = list.findIndex(a => a.id === id);
      if (idx === -1) return null;
      list[idx].status = status;
      _write(KEYS.appointments, list);
      return list[idx];
    },
    forPatient(patientId) {
      return Appointments.all().filter(a => a.patientId === patientId)
        .sort((a, b) => b.createdAt - a.createdAt);
    },
    forDoctor(doctorId) {
      return Appointments.all().filter(a => a.doctorId === doctorId)
        .sort((a, b) => b.createdAt - a.createdAt);
    }
  };

  /* ---------------------------------------------------------------------
     Medical records — every entry is tied to the doctor who wrote it and
     the patient it belongs to. Rendering code must escape these fields;
     see security.js escapeHTML.
     --------------------------------------------------------------------- */
  const Records = {
    all() { return _read(KEYS.records); },
    add(record) {
      const list = Records.all();
      const entry = { id: _id('rec'), createdAt: Date.now(), ...record };
      list.push(entry);
      _write(KEYS.records, list);
      return entry;
    },
    forPatient(patientId) {
      return Records.all().filter(r => r.patientId === patientId)
        .sort((a, b) => b.createdAt - a.createdAt);
    }
  };

  /* ---------------------------------------------------------------------
     Audit log — append-only trail of security-relevant events, visible
     to admins. Never store secrets (passwords, tokens) in here.
     --------------------------------------------------------------------- */
  const Audit = {
    all() { return _read(KEYS.audit).sort((a, b) => b.timestamp - a.timestamp); },
    log(actor, action, detail) {
      const list = _read(KEYS.audit);
      list.push({ id: _id('log'), actor, action, detail, timestamp: Date.now() });
      // Keep the log bounded so localStorage doesn't grow unbounded.
      const trimmed = list.slice(-500);
      _write(KEYS.audit, trimmed);
    }
  };

  /* ---------------------------------------------------------------------
     Seed data — created once, on first load, so the demo has something
     to log into. Passwords are hashed with the same Security module the
     login form uses; nothing is ever stored in plaintext.
     --------------------------------------------------------------------- */
  async function seedIfEmpty() {
    if (Users.all().length > 0) return;

    const seedUsers = [
      { username: 'admin', password: 'Admin#2026!', role: 'admin', fullName: 'Sok Chanthy', email: 'admin@pulsecare.example', phone: '023 555 0100' },
      { username: 'dr.kea', password: 'Cardio#2026!', role: 'doctor', fullName: 'Dr. Kea Sovann', email: 'kea.sovann@pulsecare.example', phone: '023 555 0111', department: 'Cardiology' },
      { username: 'dr.ang', password: 'Peds#2026!', role: 'doctor', fullName: 'Dr. Ang Lina', email: 'ang.lina@pulsecare.example', phone: '023 555 0112', department: 'Pediatrics' },
      { username: 'patient', password: 'Patient#2026!', role: 'patient', fullName: 'Chan Sopheak', email: 'chan.sopheak@example.com', phone: '012 345 678' }
    ];

    for (const u of seedUsers) {
      const { hash, salt } = await Security.hashPassword(u.password);
      Users.add({
        id: _id('user'),
        username: u.username,
        passwordHash: hash,
        passwordSalt: salt,
        role: u.role,
        fullName: u.fullName,
        email: u.email,
        phone: u.phone,
        department: u.department || null,
        active: true,
        createdAt: Date.now()
      });
    }

    const patient = Users.findByUsername('patient');
    const drKea = Users.findByUsername('dr.kea');

    const appt = Appointments.add({
      patientId: patient.id,
      patientName: patient.fullName,
      doctorId: drKea.id,
      doctorName: drKea.fullName,
      department: 'Cardiology',
      date: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
      time: '10:30',
      notes: 'Follow-up on blood pressure medication.',
      status: 'Confirmed'
    });

    Records.add({
      patientId: patient.id,
      doctorId: drKea.id,
      doctorName: drKea.fullName,
      date: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
      diagnosis: 'Mild hypertension',
      notes: 'Prescribed low-dose ACE inhibitor. Recheck in 6 weeks.',
      prescription: 'Lisinopril 5mg — once daily'
    });

    Audit.log('system', 'seed', 'Initial demo accounts and records created.');
  }

  return { Users, Appointments, Records, Audit, seedIfEmpty };
})();
