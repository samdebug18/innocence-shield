const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '..', 'site.js'), 'utf8');

function load({ timezone = 'America/New_York', saved = {}, blockedStorage = false, blockedTimezone = false, policy = false } = {}) {
  const storage = new Map(Object.entries(saved));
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
    Intl: { DateTimeFormat() { if (blockedTimezone) throw new Error('Timezone unavailable'); return { resolvedOptions: () => ({ timeZone: timezone }) }; } }
    // Deliberately no fetch: checkout must work without a network lookup.
  });
  return { picker, button, egypt, global, english, arabic, label, html, storage };
}

test('timezone hints select Egypt, Gulf, and Global flows without geo-IP', () => {
  for (const [timezone, region, language] of [['Africa/Cairo', 'egypt', 'ar'], ['Asia/Dubai', 'gulf', 'ar'], ['America/New_York', 'global', 'en']]) {
    const ui = load({ timezone });
    assert.equal(ui.picker.value, region);
    assert.equal(ui.egypt.hidden, region !== 'egypt');
    assert.equal(ui.global.hidden, region === 'egypt');
    assert.equal(ui.html.lang, language);
  }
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
