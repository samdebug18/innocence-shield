const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '..', 'site.js'), 'utf8');

function load({ timezone = 'America/New_York', browserLanguage = 'en-US', saved = {}, blockedStorage = false, blockedTimezone = false, policy = false, fetcher, abortSupported = true } = {}) {
  const storage = new Map(Object.entries(saved));
  const calls = [];
  const timers = new Map();
  let nextTimer = 0;
  function element(attributes = {}) {
    return {
      hidden: false, attributes, listeners: {},
      getAttribute(name) { return this.attributes[name]; },
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, handler) { this.listeners[name] = handler; }
    };
  }
  const picker = element();
  const button = element();
  const egypt = element();
  const global = element();
  const english = element({ 'data-language': 'en' });
  const arabic = element({ 'data-language': 'ar' });
  const label = element({ 'data-en': 'Choose your region', 'data-ar': 'اختر المنطقة' });
  const html = {};
  vm.runInNewContext(script, {
    document: {
      documentElement: html,
      getElementById(id) { return { 'checkout-region': policy ? null : picker, 'card-egypt': egypt, 'card-global': global }[id]; },
      querySelector() { return button; },
      querySelectorAll(selector) { return selector === '[data-language]' ? [english, arabic] : [label]; }
    },
    localStorage: {
      getItem(key) { if (blockedStorage) throw new Error('Storage blocked'); return storage.get(key) ?? null; },
      setItem(key, value) { if (blockedStorage) throw new Error('Storage blocked'); storage.set(key, value); }
    },
    Intl: { DateTimeFormat() { if (blockedTimezone) throw new Error('Timezone unavailable'); return { resolvedOptions: () => ({ timeZone: timezone }) }; } },
    navigator: { language: browserLanguage },
    AbortController: abortSupported ? AbortController : undefined,
    setTimeout(callback, delay) { assert.equal(delay, 2500); timers.set(++nextTimer, callback); return nextTimer; },
    clearTimeout(id) { timers.delete(id); },
    fetch(url, options) {
      calls.push({ url, options });
      return fetcher ? fetcher(url, options) : Promise.reject(new Error('Network blocked'));
    }
  });
  return { picker, button, egypt, global, english, arabic, label, html, storage, calls, timers,
    expire() { for (const callback of [...timers.values()]) callback(); } };
}

const flush = () => new Promise(setImmediate);
const response = country => ({ ok: true, json: async () => ({ country }) });

function assertBucket(ui, region, language) {
  assert.equal(ui.picker.value, region);
  assert.equal(ui.egypt.hidden, region !== 'egypt');
  assert.equal(ui.global.hidden, region === 'egypt');
  assert.equal(ui.html.lang, language);
  assert.equal(ui.html.dir, language === 'ar' ? 'rtl' : 'ltr');
}

test('offline hints apply synchronously before any geo-IP response', () => {
  for (const [timezone, region, language] of [['Africa/Cairo', 'egypt', 'ar'], ['Asia/Dubai', 'gulf', 'ar'], ['America/New_York', 'global', 'en']]) {
    const ui = load({ timezone });
    assert.equal(ui.picker.value, region);
    assert.equal(ui.egypt.hidden, region !== 'egypt');
    assert.equal(ui.global.hidden, region === 'egypt');
    assert.equal(ui.html.lang, language);
  }
});

test('all specified Arab timezones and Arabic browser languages use Arabic USD, except Egypt', () => {
  const timezones = ['Asia/Riyadh', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Qatar', 'Asia/Bahrain', 'Asia/Muscat', 'Asia/Amman', 'Asia/Beirut', 'Asia/Baghdad', 'Asia/Damascus', 'Asia/Aden', 'Asia/Gaza', 'Asia/Hebron', 'Africa/Casablanca', 'Africa/Algiers', 'Africa/Tunis', 'Africa/Tripoli', 'Africa/Khartoum', 'Africa/Nouakchott', 'Africa/Djibouti', 'Africa/Mogadishu', 'Indian/Comoro'];
  for (const timezone of timezones) assertBucket(load({ timezone }), 'gulf', 'ar');
  for (const browserLanguage of ['ar', 'ar-SA', 'ar-MA', 'AR-dz']) assertBucket(load({ browserLanguage }), 'gulf', 'ar');
  assertBucket(load({ timezone: 'Asia/Dubai', browserLanguage: 'ar-EG' }), 'egypt', 'ar');
  assertBucket(load({ timezone: 'Africa/Cairo', browserLanguage: 'en-US' }), 'egypt', 'ar');
  assertBucket(load({ blockedTimezone: true, browserLanguage: 'ar-EG' }), 'egypt', 'ar');
});

test('geo-IP refines EG, every Arab international country, US, and DE without saving automatic choices', async () => {
  for (const country of ['EG', 'SA', 'AE', 'KW', 'QA', 'BH', 'OM', 'JO', 'LB', 'IQ', 'SY', 'PS', 'YE', 'MA', 'DZ', 'TN', 'LY', 'SD', 'MR', 'SO', 'DJ', 'KM', 'US', 'DE']) {
    const ui = load({ fetcher: async () => response(country) });
    assertBucket(ui, 'global', 'en');
    await flush();
    const region = country === 'EG' ? 'egypt' : (country === 'US' || country === 'DE' ? 'global' : 'gulf');
    assertBucket(ui, region, region === 'global' ? 'en' : 'ar');
    assert.equal(ui.storage.size, 0);
    assert.equal(ui.calls.length, 1);
    assert.equal(ui.calls[0].url, 'https://api.country.is/');
    assert.equal(ui.calls[0].options.credentials, 'omit');
    assert.equal(ui.calls[0].options.referrerPolicy, 'no-referrer');
    assert.equal(ui.timers.size, 0);
  }
  const ui = load({ timezone: 'Africa/Cairo', fetcher: async () => response('DE') });
  assertBucket(ui, 'egypt', 'ar');
  await flush();
  assertBucket(ui, 'global', 'en');
});

test('primary failure, HTTP failure, malformed JSON, and invalid countries try GeoJS', async () => {
  for (const primary of [() => Promise.reject(new Error('Ad blocker')), async () => ({ ok: false }), async () => ({ ok: true, json: async () => { throw new Error('Bad JSON'); } }), async () => response('invalid'), async () => ({ ok: true, json: async () => null })]) {
    const ui = load({ fetcher: (url) => url === 'https://api.country.is/' ? primary() : Promise.resolve(response('MA')) });
    await flush();
    assertBucket(ui, 'gulf', 'ar');
    assert.equal(ui.calls[1].url, 'https://get.geojs.io/v1/ip/country.json');
    assert.equal(ui.timers.size, 0);
  }
});

test('2.5s timeout aborts primary, starts bounded fallback, and keeps offline bucket if both time out', async () => {
  const ui = load({ timezone: 'Africa/Cairo', fetcher: (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true })) });
  assertBucket(ui, 'egypt', 'ar');
  assert.equal(ui.calls.length, 1);
  ui.expire();
  await flush();
  assert.equal(ui.calls[0].options.signal.aborted, true);
  assert.equal(ui.calls.length, 2);
  assertBucket(ui, 'egypt', 'ar');
  ui.expire();
  await flush();
  assert.equal(ui.calls[1].options.signal.aborted, true);
  assertBucket(ui, 'egypt', 'ar');
  assert.equal(ui.timers.size, 0);
});

test('primary timeout can recover through GeoJS', async () => {
  const ui = load({ fetcher: (url, { signal }) => url.includes('geojs') ? Promise.resolve(response('EG')) : new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('Aborted')))) });
  ui.expire();
  await flush();
  assertBucket(ui, 'egypt', 'ar');
});

test('both providers blocked or AbortController unavailable leave offline selection usable', async () => {
  const ui = load({ browserLanguage: 'ar-MA' });
  await flush();
  assertBucket(ui, 'gulf', 'ar');
  assert.equal(ui.calls.length, 2);
  const unsupported = load({ abortSupported: false });
  assertBucket(unsupported, 'global', 'en');
  assert.equal(unsupported.calls.length, 0);
});

test('either valid saved manual preference skips geo-IP entirely', async () => {
  for (const saved of [{ innocenceShieldRegion: 'egypt' }, { innocenceShieldLanguage: 'ar' }, { innocenceShieldRegion: 'gulf', innocenceShieldLanguage: 'en' }]) {
    const ui = load({ saved, fetcher: async () => response('DE') });
    await flush();
    assert.equal(ui.calls.length, 0);
    assert.equal(ui.picker.value, saved.innocenceShieldRegion || 'global');
    assert.equal(ui.html.lang, saved.innocenceShieldLanguage || 'ar');
  }
});

test('region or language clicks abort in-flight lookup and ignore a late successful response', async () => {
  for (const control of ['region', 'language']) {
    let finish;
    const ui = load({ fetcher: () => new Promise(resolve => { finish = resolve; }) });
    if (control === 'region') { ui.picker.value = 'egypt'; ui.picker.listeners.change(); }
    else ui.button.listeners.click();
    assert.equal(ui.calls[0].options.signal.aborted, true);
    finish(response('DE'));
    await flush();
    assertBucket(ui, control === 'region' ? 'egypt' : 'global', control === 'region' ? 'en' : 'ar');
    assert.equal(ui.storage.get('innocenceShieldRegion'), ui.picker.value);
    assert.equal(ui.storage.get('innocenceShieldLanguage'), ui.html.lang);
    assert.equal(ui.calls.length, 1);
  }
});

test('manual click with blocked storage still prevents failure from starting a fallback', async () => {
  let fail;
  const ui = load({ blockedStorage: true, fetcher: () => new Promise((resolve, reject) => { fail = reject; }) });
  ui.picker.value = 'egypt';
  ui.picker.listeners.change();
  fail(new Error('Blocked'));
  await flush();
  assertBucket(ui, 'egypt', 'en');
  assert.equal(ui.calls.length, 1);
});

test('manual selections persist, win over timezone changes, and preserve chosen language', () => {
  const ui = load();
  for (const region of ['egypt', 'gulf', 'global']) {
    ui.picker.value = region;
    ui.picker.listeners.change();
    assert.equal(ui.storage.get('innocenceShieldRegion'), region);
    assert.equal(ui.egypt.hidden, region !== 'egypt');
    assert.equal(ui.global.hidden, region === 'egypt');
  }
  ui.picker.value = 'egypt';
  ui.picker.listeners.change();
  ui.button.listeners.click();
  const reloaded = load({ timezone: 'Asia/Dubai', saved: Object.fromEntries(ui.storage) });
  assert.equal(reloaded.picker.value, 'egypt');
  assert.equal(reloaded.html.lang, 'ar');
  assert.equal(reloaded.html.dir, 'rtl');
});

test('blocked storage and timezone keep manual checkout and language controls usable', () => {
  const ui = load({ blockedStorage: true, blockedTimezone: true });
  assert.equal(ui.picker.value, 'global');
  ui.picker.value = 'egypt';
  ui.picker.listeners.change();
  assert.equal(ui.egypt.hidden, false);
  ui.button.listeners.click();
  assert.equal(ui.html.dir, 'rtl');
  assert.equal(ui.arabic.hidden, false);
  assert.equal(ui.english.hidden, true);
});

test('invalid stored values fall back safely and invalid UI values cannot change checkout', () => {
  const ui = load({ saved: { innocenceShieldRegion: '__proto__', innocenceShieldLanguage: 'bad' } });
  assert.equal(ui.picker.value, 'global');
  assert.equal(ui.html.lang, 'en');
  ui.picker.value = 'invalid';
  ui.picker.listeners.change();
  assert.equal(ui.global.hidden, false);
  assert.equal(ui.storage.get('innocenceShieldRegion'), '__proto__');
});

test('policy pages toggle both directions without checkout elements', () => {
  const ui = load({ policy: true });
  ui.button.listeners.click();
  assert.equal(ui.html.dir, 'rtl');
  assert.equal(ui.label.textContent, 'اختر المنطقة');
  assert.equal(ui.button.textContent, 'English');
  ui.button.listeners.click();
  assert.equal(ui.html.dir, 'ltr');
  assert.equal(ui.english.hidden, false);
});
