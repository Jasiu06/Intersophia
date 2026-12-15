const theme = document.querySelector('.public-theme');
const menu = document.getElementById('public-menu');
const menuButton = document.querySelector('.public-menu-toggle');
const narrow = matchMedia('(max-width: 720px)');

function setTheme(light) {
  document.body.classList.toggle('light-theme', light);
  theme.setAttribute('aria-pressed', String(light));
}

try {
  setTheme(localStorage.getItem('theme') === 'light');
} catch {
  setTheme(false);
}

theme.addEventListener('click', () => {
  const light = theme.getAttribute('aria-pressed') !== 'true';
  setTheme(light);
  try {
    localStorage.setItem('theme', light ? 'light' : 'dark');
  } catch {
    // The theme can still be changed for the current page.
  }
});

function setMenu(open) {
  menu.hidden = narrow.matches && !open;
  menuButton.setAttribute('aria-expanded', String(narrow.matches && open));
}

function syncMenu() {
  menuButton.hidden = !narrow.matches;
  setMenu(false);
}

menuButton.addEventListener('click', () => setMenu(menu.hidden));
menuButton.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setMenu(false);
});
menu.addEventListener('click', (event) => {
  if (narrow.matches && event.target.closest('a')) {
    setMenu(false);
    menuButton.focus({ preventScroll: true });
  }
});
menu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && narrow.matches) {
    setMenu(false);
    menuButton.focus();
  }
});
narrow.addEventListener('change', syncMenu);
syncMenu();
