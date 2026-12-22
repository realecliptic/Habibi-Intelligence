// The public home page: navigation, demonstrations and small previews. Everything here is local; it makes no requests.
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Navigation
const header = $('#site-header');
const glass = $('.nav-glass');
const toggle = $('.nav-toggle');
const menu = $('#nav-menu');
const onScroll = () => {
  header.classList.toggle('is-top', scrollY < 24);
  header.classList.toggle('is-scrolled', scrollY > 220);
};
onScroll();
addEventListener('scroll', onScroll, { passive: true });

function openMenu(open, restoreFocus = false) {
  glass.classList.toggle('is-open', open);
  toggle.setAttribute('aria-expanded', String(open));
  menu.hidden = !open;
  if (!open && restoreFocus) toggle.focus();
}
toggle.addEventListener('click', () => openMenu(menu.hidden));
menu.addEventListener('click', (event) => { if (event.target.closest('a')) openMenu(false); });
document.addEventListener('pointerdown', (event) => { if (!menu.hidden && !glass.contains(event.target)) openMenu(false); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !menu.hidden) openMenu(false, true); });
glass.addEventListener('focusout', (event) => { if (!menu.hidden && event.relatedTarget && !glass.contains(event.relatedTarget)) openMenu(false); });

const links = new Map($$('.nav-links a').map((link) => [link.hash.slice(1), link]));
const spy = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const link = links.get(target.id);
    if (isIntersecting) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
}, { rootMargin: '-45% 0px -55%' });
for (const id of links.keys()) spy.observe(document.getElementById(id));

// Reveal what is still below the fold
if (!calm.matches) {
  const reveal = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      target.classList.add('revealed');
      target.classList.remove('will-reveal');
      reveal.unobserve(target);
    }
  }, { rootMargin: '0px 0px -8%' });
  for (const item of $$('[data-reveal], .section-head')) {
    if (item.getBoundingClientRect().top < innerHeight) continue;
    item.classList.add('will-reveal');
    reveal.observe(item);
  }
}

// The satellites travel only while they can be seen
const orbitWatch = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting && !calm.matches) target.unpauseAnimations();
    else target.pauseAnimations();
  }
});
for (const svg of $$('.orbits')) {
  svg.setCurrentTime(6);
  svg.pauseAnimations();
  orbitWatch.observe(svg);
}

// On a computer the light behind the phones leans towards the pointer
const hero = $('.hero');
if (matchMedia('(hover: hover) and (pointer: fine)').matches && !calm.matches) {
  let frame;
  hero.addEventListener('pointermove', ({ clientX, clientY }) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      hero.style.setProperty('--light-x', `${((clientX / innerWidth - .5) * 340).toFixed(0)}px`);
      hero.style.setProperty('--light-y', `${((clientY / innerHeight - .5) * 120).toFixed(0)}px`);
    });
  }, { passive: true });
}

// Tabs, with the arrow keys
function tabs(list, select) {
  const items = $$('[role="tab"]', list);
  const choose = (tab, focus) => {
    for (const item of items) {
      const active = item === tab;
      item.setAttribute('aria-selected', String(active));
      item.tabIndex = active ? 0 : -1;
      document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
    }
    if (focus) tab.focus();
    if (list.scrollWidth > list.clientWidth) {
      list.scrollTo({ left: tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2, behavior: calm.matches ? 'auto' : 'smooth' });
    }
    select?.(tab);
  };
  list.addEventListener('click', (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) choose(tab);
  });
  list.addEventListener('keydown', (event) => {
    const index = items.indexOf(document.activeElement);
    const next = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    choose(items[(next + items.length) % items.length], true);
  });
  return choose;
}

// Demonstrations. The finished scene is already in the page; playing it only changes when each part appears.
const demo = $('#demo');
const composer = $('.app-composer', demo);
const field = $('#demo-field');
const replay = $('#scene-replay');
const placeholder = field.textContent;
let run = 0;

function setField(text) {
  field.textContent = text || placeholder;
  composer.classList.toggle('is-filled', Boolean(text));
}

async function play(scene) {
  const current = ++run;
  const stale = () => current !== run;
  const beats = $$('[data-beat]', scene);
  const chat = Boolean(scene.dataset.prompt);
  for (const item of $$('.on', scene)) item.classList.remove('on');
  setField('');
  demo.classList.toggle('is-talking', chat);
  if (calm.matches) {
    scene.classList.remove('is-playing');
    for (const item of $$('.switch', scene)) item.classList.add('is-on');
    return;
  }
  for (const item of $$('.switch', scene)) item.classList.remove('is-on');
  scene.classList.add('is-playing');
  await wait(chat ? 350 : 200);
  if (chat) {
    const { prompt } = scene.dataset;
    for (let length = 1; length <= prompt.length; length += 1) {
      if (stale()) return;
      setField(prompt.slice(0, length));
      await wait(prompt[length - 1] === ' ' ? 46 : 26);
    }
    await wait(380);
  }
  for (const beat of beats) {
    if (stale()) return;
    beat.classList.add('on');
    if (beat.dataset.beat === 'send') { setField(''); await wait(620); }
    else if (beat.dataset.beat === 'status') await wait(700);
    else if (beat.dataset.beat === 'rise') await wait(170);
    else if (beat.dataset.beat === 'switch') { await wait(420); beat.classList.add('is-on'); }
    else if (beat.dataset.beat === 'reply') {
      for (const part of beat.children) {
        if (stale()) return;
        part.classList.add('on');
        await wait(430);
      }
    }
  }
  if (!stale()) scene.classList.remove('is-playing');
}

const activeScene = () => $('.scene:not([hidden])', demo);
const sceneTabs = $('.scene-tabs');
tabs(sceneTabs, (tab) => {
  const id = tab.id.slice(4);
  for (const note of $$('[data-note]')) note.hidden = note.dataset.note !== id;
  play(activeScene());
});
replay.hidden = calm.matches;
replay.addEventListener('click', () => play(activeScene()));
const firstPlay = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  firstPlay.disconnect();
  play(activeScene());
}, { threshold: .45 });
if (calm.matches) for (const item of $$('.switch', demo)) item.classList.add('is-on');
else firstPlay.observe(demo);

$('.menu-demo').addEventListener('click', (event) => {
  const row = event.target.closest('[data-pick]');
  if (!row) return;
  for (const other of $$(`[data-pick="${row.dataset.pick}"]`)) other.setAttribute('aria-pressed', String(other === row));
  $(row.dataset.pick === 'model' ? '#demo-model' : '#demo-mode').textContent = row.dataset.name;
  if (row.dataset.pick !== 'model') return;
  // As in the workspace, Extra Reasoning belongs to Gemma 4.
  const reasoning = $('[data-name="Extra Reasoning"]');
  reasoning.hidden = row.dataset.name !== 'Gemma 4';
  if (reasoning.hidden && reasoning.getAttribute('aria-pressed') === 'true') $('[data-name="Standard"]').click();
});

// Custom instructions, on and off
const compareToggle = $('#compare-toggle');
const showAnswer = () => {
  for (const answer of $$('[data-answer]')) answer.hidden = (answer.dataset.answer === 'on') !== compareToggle.checked;
};
compareToggle.addEventListener('change', showAnswer);
showAnswer();

// A sample day
const day = $('#day');
const hours = [
  { time: '08:10', temp: '4°', sky: 'Clear, with frost', label: 'Next lesson', lesson: 'Physics', detail: 'Room S12, in 50 minutes' },
  { time: '12:30', temp: '9°', sky: 'Bright spells', label: 'After lunch', lesson: 'Art', detail: 'Room A2, in 45 minutes' },
  { time: '15:40', temp: '7°', sky: 'Cloud building', label: 'Last lesson done', lesson: 'Free', detail: 'Nothing else today' },
  { time: '19:30', temp: '3°', sky: 'Light rain later', label: 'Tomorrow', lesson: 'Maths', detail: 'Room M4, at 09:00' },
];
const range = $('#day-range');
const showHour = () => {
  const hour = hours[range.value];
  day.dataset.hour = range.value;
  range.setAttribute('aria-valuetext', `${hour.time}, ${hour.temp}, ${hour.sky}. ${hour.label}: ${hour.lesson}.`);
  for (const key of ['time', 'temp', 'sky', 'label', 'lesson', 'detail']) $('#day-' + key).textContent = hour[key];
};
range.addEventListener('input', showHour);
showHour();

// Theme and accent preview
const yours = $('#yours');
yours.addEventListener('change', ({ target }) => { yours.dataset[target.name] = target.value; });
if (matchMedia('(prefers-color-scheme: light)').matches) $('input[value="light"]', yours).click();
for (const input of $$('input:checked', yours)) yours.dataset[input.name] = input.value;

// Installation steps for this device first
const choosePlatform = tabs($('.platform-tabs'));
const agent = navigator.userAgent;
const platform = /iPhone|iPad/u.test(agent) || (/Macintosh/u.test(agent) && navigator.maxTouchPoints > 1) ? 'iphone'
  : /Android/u.test(agent) ? 'android' : /Windows/u.test(agent) ? 'windows' : /Macintosh/u.test(agent) ? 'mac' : '';
if (platform) choosePlatform($('#tab-' + platform));
