// Privacy notice + Google Analytics consent. Analytics loads only after "Accept"
// (and only if GA_ID is set in partials.js). The choice is remembered in localStorage;
// the footer "Cookie settings" button reopens the notice.
(() => {
  const KEY = 'mangos-consent';
  const SHOW_DELAY_MS = 600;      // beat after the page (or the intro loader) settles
  const FAILSAFE_MS = 6000;       // show anyway if the loader event never arrives
  const HIDE_MS = 500;            // matches the CSS transition, then focus can move on
  const root = document.documentElement;
  const GA_ID = (window.tbd && window.tbd.site && window.tbd.site.GA_ID) || '';

  // Storage can be blocked: the page must work without it
  const readChoice = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const saveChoice = (v) => { try { localStorage.setItem(KEY, v); } catch (e) { /* blocked: asks again next visit */ } };

  const loadAnalytics = () => {
    if (!GA_ID) return;
    window['ga-disable-' + GA_ID] = false;   // re-accepting after a decline switches GA back on
    // Already loaded (accepted earlier in this page): just grant analytics again
    if (window.gtag) { window.gtag('consent', 'update', { analytics_storage: 'granted' }); return; }
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    // Consent Mode v2: no ads run here, so the ad signals stay denied; only analytics is granted
    window.gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    window.gtag('consent', 'update', { analytics_storage: 'granted' });
    window.gtag('js', new Date());
    window.gtag('config', GA_ID);
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
    document.head.appendChild(s);
  };

  // Decline: switch GA off and remove the _ga cookies (host, parent domain, and no domain)
  const stopAnalytics = () => {
    if (GA_ID) window['ga-disable-' + GA_ID] = true;
    if (window.gtag) window.gtag('consent', 'update', { analytics_storage: 'denied' });
    const host = location.hostname;
    const bare = host.replace(/^www\./, '');
    const domains = ['', '; domain=' + host, '; domain=.' + host, '; domain=.' + bare];
    document.cookie.split(';').forEach((c) => {
      const name = c.split('=')[0].trim();
      if (!name.startsWith('_ga')) return;
      domains.forEach((d) => { document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + d; });
    });
  };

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

  const show = (fromUser) => {
    if (!box) build();
    clearTimeout(hideTimer);
    void box.offsetWidth;   // commit the hidden state first so the first reveal animates
    box.classList.add('is-on');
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
    if (choice === 'yes') loadAnalytics(); else stopAnalytics();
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
  if (stored === 'yes') { loadAnalytics(); return; }
  if (stored === 'no') return;

  // First visit: wait for the intro loader to clear, then ask
  const ask = () => setTimeout(show, SHOW_DELAY_MS);
  if (!root.classList.contains('is-loading')) { ask(); return; }
  let asked = false;
  const askOnce = () => { if (asked) return; asked = true; ask(); };
  addEventListener('tbd:loaded', askOnce, { once: true });
  setTimeout(askOnce, FAILSAFE_MS);
})();
