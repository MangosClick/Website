// Google Tag Manager loader, gated on consent. Nothing from Google loads until the visitor
// has accepted analytics in the privacy notice (assets/js/consent.js, main site only).
// The choice lives in localStorage on this origin, so the /demos pages follow it too.
// Exposes window.mangosAnalytics = { grant, deny }. Standalone: depends on nothing else.
(() => {
  const GTM_ID = 'GTM-5XZRDBBC';
  const CONSENT_KEY = 'mangos-consent';

  window.dataLayer = window.dataLayer || [];
  const gtag = function () { window.dataLayer.push(arguments); };
  let loaded = false;

  // Accepted: first call sends the Consent Mode v2 signals and loads the container.
  // Later calls (re-accepting in the same page) only grant analytics again.
  const grant = () => {
    if (loaded) { gtag('consent', 'update', { analytics_storage: 'granted' }); return; }
    loaded = true;
    // No ads run here, so the ad signals stay denied; only analytics is granted
    gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    gtag('consent', 'update', { analytics_storage: 'granted' });
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(GTM_ID);
    document.head.appendChild(s);
  };

  // Declined or withdrawn: deny analytics and remove the Google cookies (_ga, _gid, _gat*) for host,
  // parent domain and no domain. If GTM already ran in this page, reload so it really stops;
  // consent.js saves the choice before calling this, so the reload loads nothing.
  const deny = () => {
    if (loaded) gtag('consent', 'update', { analytics_storage: 'denied' });
    const host = location.hostname;
    const bare = host.replace(/^www\./, '');
    const domains = ['', '; domain=' + host, '; domain=.' + host, '; domain=.' + bare];
    document.cookie.split(';').forEach((c) => {
      const name = c.split('=')[0].trim();
      if (!/^_g(a|id|at)/.test(name)) return;
      domains.forEach((d) => { document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + d; });
    });
    if (loaded) location.reload();
  };

  window.mangosAnalytics = { grant, deny };

  // Storage can be blocked: then nobody has accepted, so nothing loads
  let stored = null;
  try { stored = localStorage.getItem(CONSENT_KEY); } catch (e) { /* blocked */ }
  if (stored === 'yes') grant();
})();
