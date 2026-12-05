(function () {
  'use strict';

  var regionKey = 'innocenceShieldRegion';
  var languageKey = 'innocenceShieldLanguage';
  var regionPicker = document.getElementById('checkout-region');
  var languageButton = document.querySelector('.language-toggle');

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
    try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (error) { return 'global'; }
    if (timezone === 'Africa/Cairo' || timezone === 'Egypt') return 'egypt';
    if (/^Asia\/(Riyadh|Dubai|Kuwait|Qatar|Bahrain|Muscat)$/.test(timezone)) return 'gulf';
    return 'global';
  }

  var savedRegion = readPreference(regionKey);
  var region = validRegion(savedRegion) ? savedRegion : suggestedRegion();
  var savedLanguage = readPreference(languageKey);
  var language = savedLanguage === 'ar' || savedLanguage === 'en' ? savedLanguage : (region === 'global' ? 'en' : 'ar');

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
      savePreference(regionKey, region);
      applyRegion();
    });
  }
  if (languageButton) {
    languageButton.addEventListener('click', function () {
      language = language === 'ar' ? 'en' : 'ar';
      savePreference(languageKey, language);
      applyLanguage();
    });
  }
  applyRegion();
  applyLanguage();
})();
