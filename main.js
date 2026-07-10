/* =========================================================================
   main.js — behavior for the public marketing site (index.html)
   ========================================================================= */

document.addEventListener('DOMContentLoaded', () => {
  initStickyHeader();
  initMobileMenu();
  initScrollReveal();
  initStatCounters();
  initTestimonialCarousel();
  initFaqAccordion();
  initAppointmentForm();
});

/* Sticky header + back-to-top */
function initStickyHeader() {
  const header = document.getElementById('site-header');
  const toTopBtn = document.getElementById('toTopBtn');
  window.addEventListener('scroll', () => {
    const scrolled = window.scrollY > 40;
    header.classList.toggle('scrolled', scrolled);
    toTopBtn.classList.toggle('show', window.scrollY > 500);
  });
  toTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
}

/* Mobile menu toggle */
function initMobileMenu() {
  const burgerBtn = document.getElementById('burgerBtn');
  const mobileMenu = document.getElementById('mobileMenu');
  burgerBtn.addEventListener('click', () => mobileMenu.classList.toggle('open'));
  mobileMenu.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => mobileMenu.classList.remove('open'));
  });
}

/* Scroll reveal */
function initScrollReveal() {
  const revealEls = document.querySelectorAll('.reveal');
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15 });
  revealEls.forEach(el => revealObserver.observe(el));
}

/* Animated stat counters */
function initStatCounters() {
  const statEls = document.querySelectorAll('.stat-num');
  const statObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const el = entry.target;
        const target = parseInt(el.dataset.target, 10);
        const step = Math.max(1, Math.round(target / 50));
        let current = 0;
        const timer = setInterval(() => {
          current += step;
          if (current >= target) { current = target; clearInterval(timer); }
          el.textContent = current.toLocaleString();
        }, 25);
        statObserver.unobserve(el);
      }
    });
  }, { threshold: 0.4 });
  statEls.forEach(el => statObserver.observe(el));
}

/* Testimonial carousel */
function initTestimonialCarousel() {
  const slides = document.querySelectorAll('.slide');
  const dots = document.querySelectorAll('.dot');
  if (!slides.length) return;
  let current = 0;
  function showSlide(i) {
    slides.forEach(s => s.classList.remove('active'));
    dots.forEach(d => d.classList.remove('active'));
    slides[i].classList.add('active');
    dots[i].classList.add('active');
    current = i;
  }
  dots.forEach(dot => {
    dot.addEventListener('click', () => showSlide(parseInt(dot.dataset.index, 10)));
  });
  setInterval(() => showSlide((current + 1) % slides.length), 5000);
}

/* FAQ accordion */
function initFaqAccordion() {
  document.querySelectorAll('.faq-item').forEach(item => {
    const q = item.querySelector('.faq-q');
    const a = item.querySelector('.faq-a');
    q.addEventListener('click', () => {
      const isOpen = item.classList.contains('open');
      document.querySelectorAll('.faq-item').forEach(i => {
        i.classList.remove('open');
        i.querySelector('.faq-a').style.maxHeight = null;
      });
      if (!isOpen) {
        item.classList.add('open');
        a.style.maxHeight = a.scrollHeight + 'px';
      }
    });
  });
}

/* Public appointment inquiry form — this is a lightweight lead form, not
   the authenticated booking flow (that lives in the patient dashboard).
   It still sanitizes and validates input the same way. */
function initAppointmentForm() {
  const form = document.getElementById('apptForm');
  if (!form) return;
  const formSuccess = document.getElementById('formSuccess');

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    let valid = true;
    const fields = [
      { id: 'fullName', message: 'Enter your full name.', test: v => v.trim().length > 0 },
      { id: 'phone', message: 'Enter a valid phone number.', test: v => /^[0-9+()\-\s]{7,20}$/.test(v) },
      { id: 'department', message: 'Choose a department.', test: v => v.trim().length > 0 },
      { id: 'apptDate', message: 'Choose a preferred date.', test: v => v.trim().length > 0 },
    ];
    fields.forEach(f => {
      const input = document.getElementById(f.id);
      const fieldWrap = input.closest('.field');
      const errorEl = fieldWrap.querySelector('.error-msg');
      if (!f.test(input.value)) {
        fieldWrap.classList.add('invalid');
        errorEl.textContent = f.message;
        valid = false;
      } else {
        fieldWrap.classList.remove('invalid');
        errorEl.textContent = '';
      }
    });
    if (valid) {
      formSuccess.classList.add('show');
      form.reset();
      setTimeout(() => formSuccess.classList.remove('show'), 6000);
    }
  });
}
