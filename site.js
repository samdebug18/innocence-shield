(function () {
  'use strict';

  var regionKey = 'innocenceShieldRegion';
  var languageKey = 'innocenceShieldLanguage';
  var regionPicker = document.getElementById('checkout-region');
  var languageButton = document.querySelector('.language-toggle');
  var arabCountries = /^(SA|AE|KW|QA|BH|OM|JO|LB|IQ|SY|PS|YE|MA|DZ|TN|LY|SD|MR|SO|DJ|KM)$/;
  var activeLookup;

  function readPreference(key) {
    try { return localStorage.getItem(key); } catch (error) { return null; }
  }

  function savePreference(key, value) {
    try { localStorage.setItem(key, value); } catch (error) { /* Controls still work when storage is blocked. */ }
  }

  function validRegion(value) {
    return value === 'egypt' || value === 'gulf' || value === 'global';
  }

  function suggestedRegion() {
    var timezone = '';
    var browserLanguage = (navigator.language || '').toLowerCase();
    try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (error) { /* Browser language remains available. */ }
    if (timezone === 'Africa/Cairo' || timezone === 'Egypt' || /^ar-eg(?:-|$)/.test(browserLanguage)) return 'egypt';
    if (/^(Asia\/(Riyadh|Dubai|Kuwait|Qatar|Bahrain|Muscat|Amman|Beirut|Baghdad|Damascus|Aden|Gaza|Hebron)|Africa\/(Casablanca|Algiers|Tunis|Tripoli|Khartoum|Nouakchott|Djibouti|Mogadishu)|Indian\/Comoro|Libya)$/.test(timezone) || /^ar(?:-|$)/.test(browserLanguage)) return 'gulf';
    return 'global';
  }

  var savedRegion = readPreference(regionKey);
  var region = validRegion(savedRegion) ? savedRegion : suggestedRegion();
  var savedLanguage = readPreference(languageKey);
  var language = savedLanguage === 'ar' || savedLanguage === 'en' ? savedLanguage : (region === 'global' ? 'en' : 'ar');
  var manualOverride = validRegion(savedRegion) || savedLanguage === 'ar' || savedLanguage === 'en';

  function rememberManualChoice() {
    manualOverride = true;
    if (activeLookup) activeLookup.abort();
    savePreference(regionKey, region);
    savePreference(languageKey, language);
  }

  function applyLanguage() {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-en][data-ar]').forEach(function (element) {
      element.textContent = element.getAttribute('data-' + language);
    });
    document.querySelectorAll('[data-language]').forEach(function (element) {
      element.hidden = element.getAttribute('data-language') !== language;
    });
    if (languageButton) {
      languageButton.textContent = language === 'ar' ? 'English' : 'العربية';
      languageButton.lang = language === 'ar' ? 'en' : 'ar';
      languageButton.dir = language === 'ar' ? 'ltr' : 'rtl';
      languageButton.setAttribute('aria-label', language === 'ar' ? 'Switch to English' : 'التبديل إلى العربية');
    }
  }

  function applyRegion() {
    if (!regionPicker) return;
    regionPicker.value = region;
    document.getElementById('card-egypt').hidden = region !== 'egypt';
    document.getElementById('card-global').hidden = region === 'egypt';
  }

  if (regionPicker) {
    regionPicker.addEventListener('change', function () {
      if (!validRegion(regionPicker.value)) return;
      region = regionPicker.value;
      rememberManualChoice();
      applyRegion();
    });
  }
  if (languageButton) {
    languageButton.addEventListener('click', function () {
      language = language === 'ar' ? 'en' : 'ar';
      rememberManualChoice();
      applyLanguage();
    });
  }
  applyRegion();
  applyLanguage();

  async function lookupCountry(url) {
    var controller = new AbortController();
    activeLookup = controller;
    var timeout = setTimeout(function () { controller.abort(); }, 2500);
    try {
      var response = await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('Country lookup unavailable');
      var data = await response.json();
      if (!data || typeof data.country !== 'string' || !/^[A-Z]{2}$/.test(data.country)) throw new Error('Invalid country response');
      return data.country;
    } finally {
      clearTimeout(timeout);
      if (activeLookup === controller) activeLookup = null;
    }
  }

  async function refineRegion() {
    if (manualOverride || typeof fetch !== 'function' || typeof AbortController !== 'function') return;
    var endpoints = ['https://api.country.is/', 'https://get.geojs.io/v1/ip/country.json'];
    for (var i = 0; i < endpoints.length; i++) {
      try {
        var country = await lookupCountry(endpoints[i]);
        // A manual click must win even if a response was already in flight.
        if (manualOverride) return;
        region = country === 'EG' ? 'egypt' : (arabCountries.test(country) ? 'gulf' : 'global');
        language = region === 'global' ? 'en' : 'ar';
        applyRegion();
        applyLanguage();
        return;
      } catch (error) {
        if (manualOverride) return;
        // Failed lookups leave the instant offline choice usable.
      }
    }
  }

  refineRegion();
})();
