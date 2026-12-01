// Privacy notice + analytics consent. Analytics (Google Tag Manager, assets/js/gtm.js) loads
// only after "Accept". The choice is remembered in localStorage; the footer "Cookie settings"
// button reopens the notice.
(() => {
  const KEY = 'mangos-consent';
  const SHOW_DELAY_MS = 600;      // beat after the page (or the intro loader) settles
  const FAILSAFE_MS = 6000;       // show anyway if the loader event never arrives
  const HIDE_MS = 500;            // matches the CSS transition, then focus can move on
  const root = document.documentElement;

  // Storage can be blocked: the page must work without it
  const readChoice = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const saveChoice = (v) => { try { localStorage.setItem(KEY, v); } catch (e) { /* blocked: asks again next visit */ } };

  let box = null, opener = null, hideTimer = 0;
  const build = () => {
    box = document.createElement('div');
    box.className = 'consent';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Privacy notice');
    box.tabIndex = -1;
    box.innerHTML =
      '<p class="consent__title mono mono--w">We value your privacy</p>' +
      '<p class="consent__text p13">We use cookies to improve your experience and understand how our site is used. Click Accept to allow analytics cookies, or Decline to continue without them.</p>' +
      '<div class="consent__row">' +
      '<a class="consent__link p11" href="/privacy">Privacy Policy</a>' +
      '<div class="consent__btns">' +
      '<button type="button" class="consent__btn" data-choice="no">Decline</button>' +
      '<button type="button" class="consent__btn consent__btn--yes" data-choice="yes">Accept</button>' +
      '</div></div>';
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-choice]');
      if (b) choose(b.dataset.choice);
    });
    document.body.appendChild(box);
  };

  // instant: no entrance transition, so a notice that belongs to the first paint is simply there
  const show = (fromUser, instant) => {
    if (!box) build();
    clearTimeout(hideTimer);
    if (instant) box.style.transition = 'none';
    void box.offsetWidth;   // commit the hidden state first so the first reveal animates
    box.classList.add('is-on');
    if (instant) { void box.offsetWidth; box.style.transition = ''; }   // applied with no transition, then restored
    if (fromUser) setTimeout(() => box.focus({ preventScroll: true }), 50);
  };

  const hide = () => {
    if (!box) return;
    const hadFocus = box.contains(document.activeElement);
    box.classList.remove('is-on');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      const main = document.querySelector('main');
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
      else if (hadFocus && main) { main.tabIndex = -1; main.style.outline = 'none'; main.focus({ preventScroll: true }); }
      opener = null;
    }, HIDE_MS);
  };

  const choose = (choice) => {
    saveChoice(choice);
    if (choice === 'yes') window.mangosAnalytics?.grant(); else window.mangosAnalytics?.deny();
    hide();
  };

  // Footer / privacy page "Cookie settings" buttons reopen the notice
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-consent-open]');
    if (!btn) return;
    opener = btn;
    show(true);
  });

  const stored = readChoice();
  if (stored === 'yes' || stored === 'no') return;   // gtm.js already acted on a stored 'yes'

  // First visit. Demo pages (/demos/, styled by assets/css/consent.css) run their own intros: ask after a
  // short beat. Main site without the intro loader (phones, repeat visits): the notice is part of the first
  // paint, show it at once. With the loader, wait for it to clear, then ask after a short beat.
  const ask = () => setTimeout(show, SHOW_DELAY_MS);
  if (location.pathname.startsWith('/demos/')) { ask(); return; }
  if (!root.classList.contains('is-loading')) { show(false, true); return; }
  // already exiting: tbd:loaded has fired, so do not wait for it
  if (document.querySelector('.loader.is-out')) { ask(); return; }
  let asked = false;
  const askOnce = () => { if (asked) return; asked = true; ask(); };
  addEventListener('tbd:loaded', askOnce, { once: true });
  setTimeout(askOnce, FAILSAFE_MS);
})();
