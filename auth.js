/* =========================================================================
   auth.js — powers login.html
   ========================================================================= */

document.addEventListener('DOMContentLoaded', async () => {
  await DB.seedIfEmpty();

  // If already logged in, skip straight to the dashboard.
  if (Security.Session.get()) {
    window.location.href = 'dashboard.html';
    return;
  }

  initPanelSwitch();
  initLoginForm();
  initRegisterForm();
  initPasswordStrength();
});

function initPanelSwitch() {
  const showLoginBtn = document.getElementById('showLogin');
  const showRegisterBtn = document.getElementById('showRegister');
  const loginPanel = document.getElementById('loginPanel');
  const registerPanel = document.getElementById('registerPanel');

  showRegisterBtn.addEventListener('click', () => {
    loginPanel.classList.remove('active');
    registerPanel.classList.add('active');
    showLoginBtn.classList.remove('tab-active');
    showRegisterBtn.classList.add('tab-active');
  });
  showLoginBtn.addEventListener('click', () => {
    registerPanel.classList.remove('active');
    loginPanel.classList.add('active');
    showRegisterBtn.classList.remove('tab-active');
    showLoginBtn.classList.add('tab-active');
  });
}

function setFieldError(fieldId, message) {
  const field = document.getElementById(fieldId).closest('.field');
  const errorEl = field.querySelector('.error-msg');
  if (message) {
    field.classList.add('invalid');
    errorEl.textContent = message;
  } else {
    field.classList.remove('invalid');
    errorEl.textContent = '';
  }
}

function initLoginForm() {
  const form = document.getElementById('loginForm');
  const alertBox = document.getElementById('loginAlert');
  const lockoutBox = document.getElementById('loginLockout');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertBox.style.display = 'none';
    lockoutBox.style.display = 'none';

    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;

    let valid = true;
    if (!Security.Validate.notEmpty(username)) { setFieldError('loginUsername', 'Enter your username.'); valid = false; }
    else setFieldError('loginUsername', '');
    if (!Security.Validate.notEmpty(password)) { setFieldError('loginPassword', 'Enter your password.'); valid = false; }
    else setFieldError('loginPassword', '');
    if (!valid) return;

    // Rate limiting: block repeated guesses against one account.
    if (Security.RateLimit.isLocked(username)) {
      const secondsLeft = Math.ceil(Security.RateLimit.remainingLockMs(username) / 1000);
      lockoutBox.textContent = `Too many failed attempts. Try again in ${secondsLeft}s.`;
      lockoutBox.style.display = 'block';
      DB.Audit.log(username, 'login_blocked', 'Rate limit lockout in effect.');
      return;
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in…';

    const user = DB.Users.findByUsername(username);
    const passwordOk = user
      ? await Security.verifyPassword(password, user.passwordSalt, user.passwordHash)
      : await Security.verifyPassword(password, Security.randomHex(16), Security.randomHex(32)); // dummy work, avoids timing leak on unknown users

    submitBtn.disabled = false;
    submitBtn.textContent = 'Sign in';

    if (!user || !passwordOk || user.active === false) {
      Security.RateLimit.recordFailure(username);
      DB.Audit.log(username, 'login_failed', 'Invalid credentials.');
      alertBox.textContent = 'Incorrect username or password.';
      alertBox.style.display = 'block';
      return;
    }

    Security.RateLimit.reset(username);
    Security.Session.create(user);
    DB.Audit.log(username, 'login_success', `Role: ${user.role}`);
    window.location.href = 'dashboard.html';
  });
}

function initRegisterForm() {
  const form = document.getElementById('registerForm');
  const alertBox = document.getElementById('registerAlert');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertBox.style.display = 'none';

    const fullName = document.getElementById('regFullName').value.trim();
    const username = document.getElementById('regUsername').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const phone = document.getElementById('regPhone').value.trim();
    const password = document.getElementById('regPassword').value;
    const confirm = document.getElementById('regConfirm').value;

    let valid = true;
    const checks = [
      ['regFullName', Security.Validate.notEmpty(fullName), 'Enter your full name.'],
      ['regUsername', Security.Validate.username(username), 'Use 3-24 letters, numbers, "_" or "."'],
      ['regEmail', Security.Validate.email(email), 'Enter a valid email address.'],
      ['regPhone', Security.Validate.phone(phone), 'Enter a valid phone number.'],
      ['regPassword', Security.Validate.passwordStrength(password).ok, 'Use 8+ characters with a mix of letters, numbers or symbols.'],
      ['regConfirm', password === confirm && confirm.length > 0, 'Passwords do not match.']
    ];
    checks.forEach(([id, ok, msg]) => {
      setFieldError(id, ok ? '' : msg);
      if (!ok) valid = false;
    });
    if (!valid) return;

    if (DB.Users.findByUsername(username)) {
      setFieldError('regUsername', 'That username is already taken.');
      return;
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating account…';

    const { hash, salt } = await Security.hashPassword(password);
    const newUser = {
      id: 'user_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      username, passwordHash: hash, passwordSalt: salt,
      role: 'patient', fullName, email, phone,
      department: null, active: true, createdAt: Date.now()
    };
    DB.Users.add(newUser);
    DB.Audit.log(username, 'account_created', 'Self-registered as patient.');

    submitBtn.disabled = false;
    submitBtn.textContent = 'Create account';

    alertBox.className = 'alert alert-success';
    alertBox.textContent = 'Account created. You can sign in now.';
    alertBox.style.display = 'block';
    form.reset();
    document.getElementById('strengthMeter').style.setProperty('--w', '0%');
  });
}

function initPasswordStrength() {
  const pwInput = document.getElementById('regPassword');
  const meterFill = document.getElementById('strengthFill');
  const meterLabel = document.getElementById('strengthLabel');
  if (!pwInput) return;
  pwInput.addEventListener('input', () => {
    const { score, label } = Security.Validate.passwordStrength(pwInput.value);
    const pct = (score / 5) * 100;
    meterFill.style.width = pct + '%';
    meterFill.dataset.level = score;
    meterLabel.textContent = pwInput.value ? label : '';
  });
}
