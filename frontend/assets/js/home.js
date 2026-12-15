const theme = document.getElementById('theme-toggle');
const menu = document.getElementById('main-menu');
const menuToggle = document.getElementById('menu-toggle');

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
  menu.classList.toggle('is-open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? 'Zamknij menu' : 'Otwórz menu');
}

menuToggle.addEventListener('click', () => setMenu(!menu.classList.contains('is-open')));
menu.addEventListener('click', (event) => {
  if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('header')) setMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.key !== 'Escape' || !menu.classList.contains('is-open')) return;
  setMenu(false);
  menuToggle.focus();
});

let faqIds;

async function followOldFaqLink() {
  const { pathname, hash, search } = location;
  if (pathname !== '/' || !hash) return;

  try {
    const id = decodeURIComponent(hash.slice(1));
    if (document.getElementById(id)) return;
    faqIds ??= fetch('/assets/faq-data.json', { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error('FAQ unavailable');
      const sections = await response.json();
      return new Set(sections.flatMap(section => section.items.map(item => item.id)));
    });
    const questions = await faqIds;
    if (location.hash === hash && questions.has(id.replace(/^q-/, ''))) {
      location.replace('/o-nas/' + search + hash);
    }
  } catch {
    faqIds = undefined;
  }
}

window.addEventListener('hashchange', followOldFaqLink);
followOldFaqLink();
