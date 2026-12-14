// Add later entries here, for example the fixed mode popup and the button-combination code screen.
const images = [
  { src: 'assets/previews/home_walk.png', caption: 'Walk' },
  { src: 'assets/previews/home_eco.png', caption: 'Eco' },
  { src: 'assets/previews/home_drive.png', caption: 'Drive' },
  { src: 'assets/previews/home_sport.png', caption: 'Sport' },
  { src: 'assets/previews/mode_popup_sport.png', caption: 'Modus-Popup' },
  { src: 'assets/previews/charge_64pct.png', caption: 'Laden' },
  { src: 'assets/previews/pin_code_screen.png', caption: 'Code-Bildschirm' },
  { src: 'assets/previews/pin_code_combo.png', caption: 'Code mit Tastenkombi' },
];

const grid = document.getElementById('gallery-grid');
const lightbox = document.getElementById('lightbox');
const photo = document.getElementById('lightbox-img');
const caption = document.getElementById('lightbox-caption');
let index = 0;
let opener = null;

for (let i = 0; i < images.length; i++) {
  const item = images[i];
  const figure = document.createElement('figure');
  figure.className = 'shot';
  const button = document.createElement('button');
  button.type = 'button';
  const img = document.createElement('img');
  img.src = item.src;
  img.alt = item.caption;
  img.loading = 'lazy';
  img.width = 828;
  img.height = 1180;
  const label = document.createElement('figcaption');
  label.textContent = item.caption;
  button.append(img, label);
  button.addEventListener('click', () => open(i, button));
  figure.append(button);
  grid.append(figure);
}

function show(next) {
  index = (next + images.length) % images.length;
  const item = images[index];
  photo.src = item.src;
  photo.alt = item.caption;
  caption.textContent = item.caption;
}

function open(i, source) {
  opener = source;
  show(i);
  lightbox.hidden = false;
  document.body.style.overflow = 'hidden';
  document.getElementById('lightbox-close').focus();
}

function close() {
  lightbox.hidden = true;
  document.body.style.overflow = '';
  if (opener) opener.focus();
}

document.getElementById('lightbox-close').addEventListener('click', close);
document.getElementById('lightbox-prev').addEventListener('click', () => show(index - 1));
document.getElementById('lightbox-next').addEventListener('click', () => show(index + 1));

document.addEventListener('keydown', (event) => {
  if (lightbox.hidden) return;
  if (event.key === 'Escape') close();
  else if (event.key === 'ArrowLeft') show(index - 1);
  else if (event.key === 'ArrowRight') show(index + 1);
});

let startX = 0;
let startY = 0;
lightbox.addEventListener('touchstart', (event) => {
  startX = event.changedTouches[0].clientX;
  startY = event.changedTouches[0].clientY;
}, { passive: true });
lightbox.addEventListener('touchend', (event) => {
  const dx = event.changedTouches[0].clientX - startX;
  const dy = event.changedTouches[0].clientY - startY;
  if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
  show(dx < 0 ? index + 1 : index - 1);
}, { passive: true });
