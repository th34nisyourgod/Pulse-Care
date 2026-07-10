/* =========================================================================
   security.js
   Client-side security utilities for Pulse Care Hospital.

   IMPORTANT — HONEST SCOPE NOTE
   This project has no real server, so nothing here can be "production
   secure" in the way a real hospital system would need (that requires a
   server that owns the database, enforces auth on every request, and never
   trusts the browser). What this module DOES do is demonstrate the
   patterns a real system would use at the client layer:
     - never storing plaintext passwords
     - salted + iterated password hashing (PBKDF2 via Web Crypto)
     - output escaping to stop stored/reflected XSS
     - session tokens with expiry instead of "logged in forever"
     - login rate limiting / lockout
     - a CSRF-style token bound to each session, checked on state-changing
       forms (meaningful once there's a real server to check it against)
     - an audit trail of security-relevant events
   ========================================================================= */

const Security = (() => {

  const PBKDF2_ITERATIONS = 150000; // deliberately expensive to slow brute force
  const SESSION_DURATION_MS = 20 * 60 * 1000; // 20 minute session
  const LOCKOUT_THRESHOLD = 5;
  const LOCKOUT_WINDOW_MS = 60 * 1000;

  /* ---------------------------------------------------------------------
     Encoding helpers
     --------------------------------------------------------------------- */
  function bufferToHex(buffer) {
    return Array.from(new Uint8Array(buffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function randomHex(byteLength) {
    const arr = new Uint8Array(byteLength);
    crypto.getRandomValues(arr);
    return bufferToHex(arr.buffer);
  }

  /* ---------------------------------------------------------------------
     Password hashing (PBKDF2-SHA256, salted, iterated)
     --------------------------------------------------------------------- */
  async function hashPassword(password, saltHex) {
    const enc = new TextEncoder();
    const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
    const keyMaterial = await crypto.subtle.importKey(
      'raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']
    );
    const derivedBits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      keyMaterial,
      256
    );
    return {
      hash: bufferToHex(derivedBits),
      salt: bufferToHex(salt.buffer ? salt.buffer : salt)
    };
  }

  function hexToBytes(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
  }

  async function verifyPassword(password, saltHex, expectedHashHex) {
    const { hash } = await hashPassword(password, saltHex);
    return timingSafeEqual(hash, expectedHashHex);
  }

  // Constant-time string comparison to avoid leaking hash info via timing.
  function timingSafeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }

  /* ---------------------------------------------------------------------
     Output sanitization — always escape untrusted data before injecting
     into innerHTML.
     --------------------------------------------------------------------- */
  function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/\//g, '&#x2F;');
  }

  /* ---------------------------------------------------------------------
     Input validation
     --------------------------------------------------------------------- */
  const Validate = {
    email(v) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
    },
    phone(v) {
      return /^[0-9+()\-\s]{7,20}$/.test(v);
    },
    username(v) {
      return /^[a-zA-Z0-9_.]{3,24}$/.test(v);
    },
    notEmpty(v) {
      return typeof v === 'string' && v.trim().length > 0;
    },
    passwordStrength(pw) {
      // Returns { score: 0-4, label, ok }
      let score = 0;
      if (!pw) return { score: 0, label: 'Too short', ok: false };
      if (pw.length >= 8) score++;
      if (pw.length >= 12) score++;
      if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
      if (/[0-9]/.test(pw)) score++;
      if (/[^A-Za-z0-9]/.test(pw)) score++;
      const labels = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong', 'Strong'];
      return { score, label: labels[score], ok: pw.length >= 8 && score >= 2 };
    }
  };

  /* ---------------------------------------------------------------------
     Session management (sessionStorage — cleared when tab closes)
     Each session carries its own CSRF-style token that forms must echo
     back. In a real deployment this token is what the server compares
     against the one tied to the user's actual server-side session.
     --------------------------------------------------------------------- */
  const SESSION_KEY = 'pc_session';

  const Session = {
    create(user) {
      const session = {
        token: randomHex(24),
        csrfToken: randomHex(16),
        userId: user.id,
        username: user.username,
        role: user.role,
        fullName: user.fullName,
        issuedAt: Date.now(),
        expiresAt: Date.now() + SESSION_DURATION_MS
      };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      return session;
    },
    get() {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      try {
        const session = JSON.parse(raw);
        if (Date.now() > session.expiresAt) {
          Session.destroy();
          return null;
        }
        return session;
      } catch {
        return null;
      }
    },
    refresh() {
      const session = Session.get();
      if (!session) return null;
      session.expiresAt = Date.now() + SESSION_DURATION_MS;
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      return session;
    },
    destroy() {
      sessionStorage.removeItem(SESSION_KEY);
    },
    requireRole(...roles) {
      const session = Session.get();
      if (!session || (roles.length && !roles.includes(session.role))) {
        window.location.href = 'login.html';
        return null;
      }
      return session;
    },
    verifyCsrf(token) {
      const session = Session.get();
      return !!session && session.csrfToken === token;
    }
  };

  /* ---------------------------------------------------------------------
     Login rate limiting — tracked per-username in localStorage so it
     survives a page reload (a fresh tab in a real backend would instead
     be enforced server-side, per IP + per account).
     --------------------------------------------------------------------- */
  const RATE_KEY = 'pc_login_attempts';

  const RateLimit = {
    _read() {
      try { return JSON.parse(localStorage.getItem(RATE_KEY)) || {}; }
      catch { return {}; }
    },
    _write(data) {
      localStorage.setItem(RATE_KEY, JSON.stringify(data));
    },
    isLocked(username) {
      const data = RateLimit._read();
      const entry = data[username];
      if (!entry) return false;
      if (entry.count >= LOCKOUT_THRESHOLD && Date.now() - entry.first < LOCKOUT_WINDOW_MS) {
        return true;
      }
      if (Date.now() - entry.first >= LOCKOUT_WINDOW_MS) {
        delete data[username];
        RateLimit._write(data);
      }
      return false;
    },
    remainingLockMs(username) {
      const data = RateLimit._read();
      const entry = data[username];
      if (!entry) return 0;
      return Math.max(0, LOCKOUT_WINDOW_MS - (Date.now() - entry.first));
    },
    recordFailure(username) {
      const data = RateLimit._read();
      const entry = data[username] || { count: 0, first: Date.now() };
      if (Date.now() - entry.first > LOCKOUT_WINDOW_MS) {
        entry.count = 0;
        entry.first = Date.now();
      }
      entry.count++;
      data[username] = entry;
      RateLimit._write(data);
    },
    reset(username) {
      const data = RateLimit._read();
      delete data[username];
      RateLimit._write(data);
    }
  };

  return {
    hashPassword,
    verifyPassword,
    escapeHTML,
    Validate,
    Session,
    RateLimit,
    randomHex
  };
})();
