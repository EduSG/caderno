// aplica o tema antes do primeiro desenho da página, para não piscar
try {
  var a = JSON.parse(localStorage.getItem('caderno.appearance') || '{}');
  var t = a.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : a.theme || 'dark';
  var r = document.documentElement;
  r.dataset.theme = t;
  r.dataset.accent = a.accent || 'ambar';
  r.dataset.contrast = a.highContrast ? 'high' : 'normal';
  r.style.colorScheme = t === 'dark' ? 'dark' : 'light';
  if ('__TAURI_INTERNALS__' in window) r.dataset.desktop = '';
} catch (e) {}
