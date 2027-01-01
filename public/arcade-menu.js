const items = [...document.querySelectorAll('.terminal-key')];
let selectedIndex = 0;
let selectedProjectIndex = 0;
let activeView = 'menu';
const projectCards = [];
const views = {
  menu: document.getElementById('menu-view'),
  projects: document.getElementById('projects-view'),
  detail: document.getElementById('project-detail-view'),
  experience: document.getElementById('experience-view'),
  contact: document.getElementById('contact-view'),
  cv: document.getElementById('cv-view')
};

function setView(name) {
  if (activeView === 'cv' && name !== 'cv') closeCv();
  if (activeView === 'projects' && name !== 'projects') closeProjectList();
  activeView = name;
  Object.entries(views).forEach(([viewName, element]) => {
    element.hidden = viewName !== name;
  });

  document.body.dataset.view = name;
  window.dispatchEvent(new CustomEvent('arcade:view', { detail: { view: name } }));
  syncCarousel(name === 'projects');
  updatePreviewPlayback();
}

let previewsStopped = false;
function updatePreviewPlayback() {
  if (previewsStopped) return;
  const visible = !document.hidden;
  // GIFs cannot be paused: show the still instead while the carousel is hidden.
  projectCards.forEach((card, index) => {
    const image = card.querySelector('.project-preview img');
    if (visible && activeView === 'projects') playGif(image, arcadeProjects[index]);
    else showStill(image, arcadeProjects[index]);
  });
  updateProjectListPreview(visible && activeView === 'projects');
  const video = document.getElementById('project-video');
  const gif = document.getElementById('project-gif');
  const project = arcadeProjects[selectedProjectIndex];
  if (visible && activeView === 'detail') {
    if (!video.hidden && video.hasAttribute('src')) video.play().catch(() => {});
    if (!gif.hidden) playGif(gif, project, true);
  } else {
    video.pause();
    if (!gif.hidden && project) showStill(gif, project);
  }
  document.documentElement.classList.toggle('page-paused', !visible);
}
document.addEventListener('visibilitychange', updatePreviewPlayback);

const projectVideoUrl = project => `/project-videos/${encodeURIComponent(project.file.replace(/\.gif$/i, '.webm'))}`;
const projectThumbnailUrl = project => `/project-thumbnails/${encodeURIComponent(project.file.replace(/\.gif$/i, '.webp'))}`;
const projectGifUrl = project => `/project-gifs/${encodeURIComponent(project.file)}`;
// The GIF's first frame as a small PNG (~15 KB against up to 2.3 MB).
const projectStillUrl = project => `/project-stills/${encodeURIComponent(project.file.replace(/\.gif$/i, '.png'))}`;

// Stills show at once. GIFs download in the background, two at a time in
// carousel order (an opened project jumps the queue), and each replaces its
// still only once it has fully arrived, so it never draws in half-loaded.
const gifLoads = new Map();
const gifQueue = [];
let gifsActive = 0;
function loadGif(url, urgent) {
  let entry = gifLoads.get(url);
  if (!entry) {
    entry = { started: false, ok: null, waiting: [] };
    gifLoads.set(url, entry);
    gifQueue.push(url);
  }
  if (urgent && !entry.started) {
    gifQueue.splice(gifQueue.indexOf(url), 1);
    gifQueue.unshift(url);
  }
  while (gifsActive < 2 && gifQueue.length) {
    const next = gifQueue.shift(), loading = gifLoads.get(next), probe = new Image();
    loading.started = true;
    loading.probe = probe;
    gifsActive++;
    probe.onload = probe.onerror = () => {
      gifsActive--;
      loading.probe = null;
      loading.ok = probe.naturalWidth > 0;
      loading.waiting.splice(0).forEach(done => done(loading.ok));
      loadGif(next);
    };
    probe.src = next;
  }
  return entry;
}

// Called by the page around the cabinet just before it removes this screen.
// Cancels GIF and video downloads still in flight: left running, they kept
// the connection busy and the next visit's screen waited behind them.
window.stopPreviews = () => {
  previewsStopped = true;
  gifQueue.length = 0;
  gifLoads.forEach(entry => {
    if (!entry.probe) return;
    entry.probe.onload = entry.probe.onerror = null;
    entry.probe.removeAttribute('src');
  });
  document.querySelectorAll('img').forEach(image => image.removeAttribute('src'));
  const video = document.getElementById('project-video');
  video.pause();
  video.removeAttribute('src');
  video.removeAttribute('poster');
  video.load();
};

function playGif(image, project, urgent = false) {
  const url = projectGifUrl(project);
  if (image.dataset.gif === url) return;
  image.dataset.gif = url;
  const entry = loadGif(url, urgent);
  const swap = ok => { if (ok && image.dataset.gif === url) image.src = url; };
  if (entry.ok !== null) swap(entry.ok);
  else entry.waiting.push(swap);
}

function showStill(image, project) {
  delete image.dataset.gif;
  const still = projectStillUrl(project);
  if (image.getAttribute('src') !== still) image.src = still;
}

// ---------- Projects: tapes riding the rim of a black oval ----------
// Each card's thumbnail is centred on the oval's edge, so half of it sticks
// out over the corridor. The cards loop down the rim; hovering one stops the
// wheel and unrolls its text inside the oval.
const projectsView = document.getElementById('projects-view');
const projectCarousel = document.getElementById('project-carousel');
const projectOval = projectsView.querySelector('.project-oval');
const carouselMotion = matchMedia('(prefers-reduced-motion: reduce)');
const CAROUSEL_SPEED = 16; // px per second down the rim
const carousel = {
  geometry: null, phase: 0, seek: null, fling: 0, open: -1, growsUp: false,
  openness: [], closeTimer: 0, raf: 0, last: 0, quiet: false
};
const wrap = (value, length) => ((value % length) + length) % length;

function buildProjectCards() {
  if (projectCards.length) return;
  arcadeProjects.forEach((project, index) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'project-card';
    card.dataset.project = project.id;
    card.setAttribute('aria-label', `${project.title}, ${project.category}`);
    card.setAttribute('aria-describedby', `project-more-${index}`);

    const preview = document.createElement('span');
    preview.className = 'project-preview';
    const gif = document.createElement('img');
    gif.src = projectStillUrl(project);
    gif.alt = '';
    gif.decoding = 'async';
    preview.appendChild(gif);

    const copy = document.createElement('span');
    copy.className = 'project-copy';
    const category = document.createElement('span');
    category.className = 'project-card-category';
    category.textContent = project.category;
    const title = document.createElement('span');
    title.className = 'project-card-title';
    title.textContent = project.title;
    const more = document.createElement('span');
    more.className = 'project-more';
    const moreInner = document.createElement('span');
    moreInner.className = 'project-more-inner';
    moreInner.id = `project-more-${index}`;
    const summary = document.createElement('span');
    summary.className = 'project-card-summary';
    summary.textContent = project.summary;
    const story = document.createElement('span');
    story.className = 'project-card-story';
    story.textContent = project.paragraphs[0];
    const cue = document.createElement('span');
    cue.className = 'project-card-cue';
    cue.setAttribute('aria-hidden', 'true');
    cue.textContent = 'Click to play tape';
    moreInner.append(summary, story, cue);
    more.appendChild(moreInner);
    copy.append(category, title, more);
    card.append(preview, copy);

    card.addEventListener('click', () => openProject(index));
    card.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') openCarouselItem(index); });
    card.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(carousel.closeTimer);
      carousel.closeTimer = setTimeout(closeCarouselItem, 160);
    });
    card.addEventListener('focus', () => {
      chooseProject(index);
      // Only keyboard focus spins the tape to the middle; a mouse press must not
      // move the card out from under the pointer before the click lands.
      // So does the cabinet's joystick (window.arcadeSteering, set by the page around it).
      if (!carousel.quiet) openCarouselItem(index, card.matches(':focus-visible') || window.arcadeSteering === true);
    });
    card.addEventListener('blur', event => {
      if (!projectCards.includes(event.relatedTarget)) closeCarouselItem();
    });
    card.addEventListener('keydown', event => {
      const destinations = {
        ArrowUp: index - 1, ArrowLeft: index - 1, ArrowDown: index + 1, ArrowRight: index + 1,
        Home: 0, End: arcadeProjects.length - 1
      };
      if (Object.hasOwn(destinations, event.key)) {
        event.preventDefault();
        chooseProject(destinations[event.key], true);
      }
    });
    projectCarousel.appendChild(card);
    projectCards.push(card);
    carousel.openness.push(0);
  });
}

function measureCarousel() {
  if (!projectCards.length) return;
  const W = projectsView.clientWidth, H = projectsView.clientHeight;
  if (!W || !H) return;
  const thumbW = Math.round(Math.min(112, Math.max(W < 520 ? 72 : 84, W * .15)));
  const thumbH = Math.round(thumbW * .62);
  const gap = 12, pad = 12;
  const copyW = Math.round(Math.min(260, Math.max(150, W * .33)));
  // The rim's nearest point leaves room for half a thumbnail plus the copy;
  // it curves back by `bow` at the top and bottom of the screen.
  const leftX = W - (thumbW / 2 + gap + copyW + pad);
  const ry = H * 1.1, cy = H / 2, bow = W * .08;
  const rx = bow / (1 - Math.sqrt(1 - (cy / ry) ** 2));
  const cx = leftX + rx;
  const arcX = y => {
    const t = (y - cy) / ry;
    return cx - rx * Math.sqrt(Math.max(0, 1 - t * t));
  };
  const slope = y => {
    const t = Math.max(-.99, Math.min(.99, (y - cy) / ry));
    return rx * t / (ry * Math.sqrt(1 - t * t));
  };
  const spacing = Math.max(thumbH + 48, (H + 160) / projectCards.length);
  carousel.geometry = {
    W, H, cx, cy, rx, ry, thumbW, thumbH, gap, pad, copyW, arcX, slope, spacing,
    length: spacing * projectCards.length
  };
  Object.assign(projectOval.style, {
    left: `${cx - rx}px`, top: `${cy - ry}px`, width: `${rx * 2}px`, height: `${ry * 2}px`
  });
  projectCarousel.style.setProperty('--thumb-w', `${thumbW}px`);
  projectCarousel.style.setProperty('--thumb-h', `${thumbH}px`);
  projectCarousel.style.setProperty('--copy-w', `${copyW}px`);
}

// Track position of a card: 0 at the top of the loop, growing downwards.
const trackPosition = index => wrap(index * carousel.geometry.spacing + carousel.phase, carousel.geometry.length);
const trackY = position => carousel.geometry.cy - carousel.geometry.length / 2 + position;

function seekCarousel(index, instant = false) {
  const g = carousel.geometry;
  if (!g) return;
  const delta = wrap(g.length / 2 - trackPosition(index) + g.length / 2, g.length) - g.length / 2;
  carousel.fling = 0;
  if (instant) { carousel.phase += delta; carousel.seek = null; }
  else carousel.seek = carousel.phase + delta;
}

function layoutCarousel(dt) {
  const g = carousel.geometry;
  if (!g) return;
  if (carousel.seek !== null) {
    const remaining = carousel.seek - carousel.phase;
    carousel.phase += remaining * Math.min(1, dt * 7);
    if (Math.abs(remaining) < .5) { carousel.phase = carousel.seek; carousel.seek = null; }
  } else if (carousel.fling) {
    // A released swipe keeps spinning and slows down.
    carousel.phase += carousel.fling * dt;
    carousel.fling *= Math.exp(-dt * 3.5);
    if (Math.abs(carousel.fling) < 8) carousel.fling = 0;
  } else if (carousel.open < 0 && !carouselMotion.matches && !carouselDrag) {
    carousel.phase += CAROUSEL_SPEED * dt;
  }

  // An open card pushes the cards on its growing side out of the way.
  let extra = 0, openPosition = 0;
  if (carousel.open >= 0) {
    extra = Math.max(0, projectCards[carousel.open].offsetHeight - g.thumbH);
    openPosition = trackPosition(carousel.open);
  }
  const ease = carouselMotion.matches ? 1 : Math.min(1, dt * 10);

  projectCards.forEach((card, index) => {
    const position = trackPosition(index);
    let y = trackY(position);
    const isOpen = index === carousel.open;
    if (carousel.open >= 0 && !isOpen) {
      if (!carousel.growsUp && position > openPosition) y += extra;
      if (carousel.growsUp && position < openPosition) y -= extra;
    }
    const openness = carousel.openness[index] += ((isOpen ? 1 : 0) - carousel.openness[index]) * ease;

    // Cards shrink where the rim curves away, so their copy stays inside the oval.
    const room = g.W - g.pad - (g.arcX(y) + g.thumbW / 2 + g.gap);
    const fit = Math.max(.6, Math.min(1, room / g.copyW));
    const scale = fit + (1 - fit) * openness;
    card.style.setProperty('--copy', `${isOpen ? Math.min(g.copyW, Math.max(120, room)) : g.copyW}px`);

    const height = isOpen ? card.offsetHeight : g.thumbH;
    const growsUp = isOpen && carousel.growsUp;
    const top = growsUp ? y + g.thumbH / 2 - height : y - g.thumbH / 2;
    const left = g.arcX(y) - g.thumbW / 2;
    card.style.transformOrigin = `${g.thumbW / 2}px ${growsUp ? height - g.thumbH / 2 : g.thumbH / 2}px`;
    card.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    // Lower cards unroll upwards: the whole card rises so the thumbnail stays with its title.
    // Thumbnails lean with the rim like spokes; titles stay level.
    card.style.setProperty('--tilt', `${(Math.atan(-g.slope(y)) * 180 / Math.PI * .65).toFixed(2)}deg`);
    const edge = Math.min(y, g.H - y) + g.thumbH;
    card.style.opacity = Math.max(0, Math.min(1, edge / (g.thumbH * 1.3))).toFixed(3);
    card.style.zIndex = isOpen ? 3 : openness > .01 ? 2 : 1;
  });
}

function openCarouselItem(index, seek = false) {
  clearTimeout(carousel.closeTimer);
  if (carousel.open !== index) {
    if (carousel.open >= 0) projectCards[carousel.open].classList.remove('is-open');
    carousel.open = index;
    // A card spun to the middle by the keyboard has room below; a hovered low card unrolls upwards.
    carousel.growsUp = !seek && trackY(trackPosition(index)) > carousel.geometry.cy + carousel.geometry.thumbH / 2;
    projectCards[index].classList.add('is-open');
    // The tape being looked at downloads its GIF next.
    loadGif(projectGifUrl(arcadeProjects[index]), true);
    projectsView.classList.add('has-open');
  }
  if (seek) seekCarousel(index);
}

function closeCarouselItem() {
  clearTimeout(carousel.closeTimer);
  if (carousel.open < 0) return;
  projectCards[carousel.open].classList.remove('is-open');
  carousel.open = -1;
  projectsView.classList.remove('has-open');
}

function carouselFrame(now) {
  carousel.raf = requestAnimationFrame(carouselFrame);
  const dt = Math.min(.05, (now - carousel.last) / 1000);
  carousel.last = now;
  layoutCarousel(dt);
}

function syncCarousel(active) {
  cancelAnimationFrame(carousel.raf);
  if (!projectCards.length) return;
  if (!active) { closeCarouselItem(); return; }
  carousel.last = performance.now();
  carousel.raf = requestAnimationFrame(carouselFrame);
}

projectsView.addEventListener('wheel', event => {
  if (!carousel.geometry) return;
  event.preventDefault();
  closeCarouselItem();
  carousel.seek = null;
  carousel.fling = 0;
  carousel.phase -= event.deltaY * .5;
}, { passive: false });

// Touch and pen: drag the tapes along the rim, flick to spin them. A tap still
// opens the tape; a drag never does.
let carouselDrag = null, suppressCarouselClick = false;
projectsView.addEventListener('pointerdown', event => {
  if (event.pointerType === 'mouse' || !event.isPrimary || !carousel.geometry) return;
  if (event.target.closest('.projects-toolbar')) return;
  carouselDrag = { id: event.pointerId, y: event.clientY, time: event.timeStamp, velocity: 0, moved: false };
  suppressCarouselClick = false;
});
projectsView.addEventListener('pointermove', event => {
  const drag = carouselDrag;
  if (!drag || event.pointerId !== drag.id) return;
  const dy = event.clientY - drag.y;
  if (!drag.moved) {
    if (Math.abs(dy) < 8) return;
    drag.moved = true;
    closeCarouselItem();
    carousel.seek = null;
    carousel.fling = 0;
    try { projectsView.setPointerCapture(event.pointerId); } catch {}
  }
  const dt = Math.max(1, event.timeStamp - drag.time) / 1000;
  drag.velocity = drag.velocity * .6 + (dy / dt) * .4;
  carousel.phase += dy;
  drag.y = event.clientY;
  drag.time = event.timeStamp;
});
const endCarouselDrag = event => {
  const drag = carouselDrag;
  if (!drag || event.pointerId !== drag.id) return;
  carouselDrag = null;
  if (!drag.moved) return;
  suppressCarouselClick = true;
  setTimeout(() => { suppressCarouselClick = false; }, 400);
  // A finger that stopped before lifting does not fling.
  const still = event.timeStamp - drag.time > 90;
  carousel.fling = still || carouselMotion.matches ? 0 : Math.max(-2400, Math.min(2400, drag.velocity));
};
projectsView.addEventListener('pointerup', endCarouselDrag);
projectsView.addEventListener('pointercancel', endCarouselDrag);
projectsView.addEventListener('click', event => {
  if (!suppressCarouselClick) return;
  suppressCarouselClick = false;
  event.preventDefault();
  event.stopPropagation();
}, true);
addEventListener('resize', () => { if (activeView === 'projects') measureCarousel(); });

function chooseProject(index, moveFocus = false) {
  selectedProjectIndex = (index + arcadeProjects.length) % arcadeProjects.length;
  projectCards.forEach((card, cardIndex) => {
    const selected = cardIndex === selectedProjectIndex;
    card.classList.toggle('is-selected', selected);
    card.tabIndex = selected ? 0 : -1;
  });
  if (moveFocus) projectCards[selectedProjectIndex].focus({ preventScroll: true });
}

function showProjects() {
  buildProjectList();
  setView('projects');
  const adaptive = projectListRows.find(row => arcadeProjects[Number(row.dataset.index)].id === 'reinforcement-learning-agent');
  if (adaptive) openProjectList(adaptive);
  quietProjectFocus = true;
  adaptive?.focus({ preventScroll: true });
  quietProjectFocus = false;
  document.getElementById('view-announcement').textContent = 'Projects. Choose a project to read its story.';
}

const narrowProjects = matchMedia('(max-width: 480px)');
const projectListImage = document.getElementById('project-list-image');
const projectListRows = [];
let activeProjectList = null;
let projectListCloseTimer = 0;
let quietProjectFocus = false;

function buildProjectList() {
  if (projectListRows.length) return;
  const featuredIds = ['reinforcement-learning-agent', 'coffee-cataclysm', 'water-renderer'];
  const orderedProjects = [...arcadeProjects].sort((a, b) => {
    const ai = featuredIds.indexOf(a.id), bi = featuredIds.indexOf(b.id);
    if (ai >= 0 || bi >= 0) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    return arcadeProjects.indexOf(a) - arcadeProjects.indexOf(b);
  });
  const items = orderedProjects.map((project, index) => {
    const item = document.createElement('li');
    item.className = 'experience-item';
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'experience-row project-row';
    row.dataset.index = arcadeProjects.indexOf(project);
    row.setAttribute('aria-expanded', 'false');
    row.setAttribute('aria-controls', 'project-list-detail');

    const logo = document.createElement('img');
    logo.className = 'project-list-logo';
    logo.src = projectStillUrl(project);
    logo.alt = '';
    const text = document.createElement('span');
    text.className = 'experience-text';
    const title = document.createElement('span');
    title.className = 'experience-organization';
    title.textContent = project.title;
    const category = document.createElement('span');
    category.className = 'experience-role';
    category.textContent = project.category;
    text.append(title, category);
    row.append(logo, text);

    row.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') openProjectList(row); });
    row.addEventListener('focus', () => { if (!quietProjectFocus) openProjectList(row); });
    row.addEventListener('click', () => {
      if (narrowProjects.matches) openProject(Number(row.dataset.index));
      else openProjectList(row);
    });
    row.addEventListener('keydown', event => {
      const destinations = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: arcadeProjects.length - 1 };
      if (!Object.hasOwn(destinations, event.key)) return;
      event.preventDefault();
      const next = (destinations[event.key] + projectListRows.length) % projectListRows.length;
      projectListRows[next].focus();
    });
    item.appendChild(row);
    projectListRows.push(row);
    return item;
  });
  document.getElementById('project-list').replaceChildren(...items);
}

function openProjectList(row) {
  clearTimeout(projectListCloseTimer);
  if (row === activeProjectList) return;
  const wasOpen = !document.getElementById('project-list-detail').hidden;
  deactivateProjectListRow();
  activeProjectList = row;
  row.classList.add('is-active');
  row.setAttribute('aria-expanded', 'true');

  const index = Number(row.dataset.index);
  const project = arcadeProjects[index];
  const pad = n => String(n).padStart(2, '0');
  document.getElementById('project-list-category').textContent = project.category;
  document.getElementById('project-list-file').textContent = 'FILE ' + pad(index + 1) + '/' + pad(arcadeProjects.length);
  document.getElementById('project-list-title').textContent = project.title;
  showStill(projectListImage, project);
  projectListImage.alt = `${project.title} project preview`;
  document.getElementById('project-list-summary').textContent = project.summary;
  document.getElementById('project-list-story').replaceChildren(...project.paragraphs.map(text => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  }));
  renderProjectLinks(project, document.getElementById('project-list-links'));

  const detail = document.getElementById('project-list-detail');
  detail.hidden = false;
  updateProjectListPreview(!document.hidden && activeView === 'projects');
  projectsView.classList.add('has-detail');
  placeProjectListDetail();
  detail.classList.remove('is-opening', 'is-switching');
  void detail.offsetWidth;
  detail.classList.add(wasOpen ? 'is-switching' : 'is-opening');
}

function updateProjectListPreview(play) {
  if (!activeProjectList || previewsStopped) return;
  const project = arcadeProjects[Number(activeProjectList.dataset.index)];
  if (play) playGif(projectListImage, project, true);
  else showStill(projectListImage, project);
}

function deactivateProjectListRow() {
  if (!activeProjectList) return;
  activeProjectList.classList.remove('is-active');
  activeProjectList.setAttribute('aria-expanded', 'false');
}

function closeProjectList() {
  clearTimeout(projectListCloseTimer);
  updateProjectListPreview(false);
  deactivateProjectListRow();
  activeProjectList = null;
  document.getElementById('project-list-detail').hidden = true;
  projectsView.classList.remove('has-detail');
}

function placeProjectListDetail() {
  if (!activeProjectList) return;
  const detail = document.getElementById('project-list-detail');
  if (narrowProjects.matches) {
    activeProjectList.parentElement.appendChild(detail);
    detail.style.top = '';
    return;
  }
  if (detail.parentElement !== projectsView) projectsView.insertBefore(detail, projectsView.querySelector('.project-sidebar').nextSibling);
  const view = projectsView.getBoundingClientRect();
  const row = activeProjectList.getBoundingClientRect();
  const height = detail.offsetHeight;
  const top = Math.max(12, Math.min(row.top - view.top - 6, view.height - height - 12));
  detail.style.top = top + 'px';
  detail.style.setProperty('--link-y', (row.top - view.top + row.height / 2 - top) + 'px');
}

const leavingProjects = event => {
  if (event.pointerType !== 'mouse') return;
  const to = event.relatedTarget;
  if (to && (projectsView.querySelector('.project-sidebar').contains(to) || document.getElementById('project-list-detail').contains(to))) return;
  projectListCloseTimer = setTimeout(closeProjectList, 220);
};
projectsView.querySelector('.project-sidebar').addEventListener('pointerleave', leavingProjects);
document.getElementById('project-list-detail').addEventListener('pointerleave', leavingProjects);
document.getElementById('project-list-detail').addEventListener('pointerenter', () => clearTimeout(projectListCloseTimer));
projectsView.querySelector('.project-sidebar').addEventListener('focusout', event => {
  if (event.relatedTarget && !projectsView.contains(event.relatedTarget)) closeProjectList();
});
document.getElementById('project-list').addEventListener('scroll', placeProjectListDetail, { passive: true });
addEventListener('resize', placeProjectListDetail);
narrowProjects.addEventListener('change', placeProjectListDetail);

const experienceView = document.getElementById('experience-view');
const experienceDetail = document.getElementById('experience-detail');
const experienceSidebar = experienceView.querySelector('.experience-sidebar');
const narrowExperience = matchMedia('(max-width: 480px)');
const experienceRows = [];
let activeExperience = null;
let experienceCloseTimer = 0;
let quietFocus = false;

function showExperience() {
  buildExperienceList();
  closeExperience();
  setView('experience');
  // Land on the first record without opening it; hover or arrow keys open one.
  quietFocus = true;
  experienceRows[0].focus({ preventScroll: true });
  quietFocus = false;
  document.getElementById('view-announcement').textContent = 'Experience. Choose a record to read its details.';
}

function buildExperienceList() {
  if (experienceRows.length) return;
  const items = arcadeExperiences.map((experience, index) => {
    const item = document.createElement('li');
    item.className = 'experience-item';
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'experience-row';
    row.dataset.index = index;
    row.setAttribute('aria-expanded', 'false');
    row.setAttribute('aria-controls', 'experience-detail');

    const logo = document.createElement('img');
    logo.className = 'experience-logo';
    logo.src = experience.logo;
    logo.alt = '';
    const text = document.createElement('span');
    text.className = 'experience-text';
    const organization = document.createElement('span');
    organization.className = 'experience-organization';
    organization.textContent = experience.organization;
    const role = document.createElement('span');
    role.className = 'experience-role';
    role.textContent = experience.role;
    text.append(organization, role);
    row.append(logo, text);

    row.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') openExperience(row); });
    row.addEventListener('focus', () => { if (!quietFocus) openExperience(row); });
    row.addEventListener('click', () => openExperience(row));
    row.addEventListener('keydown', event => {
      const destinations = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: arcadeExperiences.length - 1 };
      if (!Object.hasOwn(destinations, event.key)) return;
      event.preventDefault();
      const next = (destinations[event.key] + experienceRows.length) % experienceRows.length;
      experienceRows[next].focus();
    });
    item.appendChild(row);
    experienceRows.push(row);
    return item;
  });
  document.getElementById('experience-list').replaceChildren(...items);
}

function openExperience(row) {
  clearTimeout(experienceCloseTimer);
  if (row === activeExperience) return;
  const wasOpen = !experienceDetail.hidden;
  deactivateExperienceRow();
  activeExperience = row;
  row.classList.add('is-active');
  row.setAttribute('aria-expanded', 'true');
  row.setAttribute('aria-describedby', 'detail-role detail-dates detail-description');

  const index = Number(row.dataset.index);
  const experience = arcadeExperiences[index];
  const pad = n => String(n).padStart(2, '0');
  document.getElementById('detail-dates').textContent = experience.dates;
  document.getElementById('detail-file').textContent = 'FILE ' + pad(index + 1) + '/' + pad(arcadeExperiences.length);
  document.getElementById('detail-organization').textContent = experience.organization;
  document.getElementById('detail-role').textContent = experience.role;
  document.getElementById('detail-description').textContent = experience.description;

  experienceDetail.hidden = false;
  experienceView.classList.add('has-detail');
  placeExperienceDetail();
  experienceDetail.classList.remove('is-opening', 'is-switching');
  void experienceDetail.offsetWidth;
  experienceDetail.classList.add(wasOpen ? 'is-switching' : 'is-opening');
}

function deactivateExperienceRow() {
  if (!activeExperience) return;
  activeExperience.classList.remove('is-active');
  activeExperience.setAttribute('aria-expanded', 'false');
  activeExperience.removeAttribute('aria-describedby');
}

function closeExperience() {
  clearTimeout(experienceCloseTimer);
  deactivateExperienceRow();
  activeExperience = null;
  experienceDetail.hidden = true;
  experienceView.classList.remove('has-detail');
}

// Beside the sidebar on wide screens, lined up with its row; inline below the row on narrow ones.
function placeExperienceDetail() {
  if (!activeExperience) return;
  if (narrowExperience.matches) {
    activeExperience.parentElement.appendChild(experienceDetail);
    experienceDetail.style.top = '';
    return;
  }
  if (experienceDetail.parentElement !== experienceView) experienceView.insertBefore(experienceDetail, experienceSidebar.nextSibling);
  const view = experienceView.getBoundingClientRect();
  const row = activeExperience.getBoundingClientRect();
  const height = experienceDetail.offsetHeight;
  const top = Math.max(12, Math.min(row.top - view.top - 6, view.height - height - 12));
  experienceDetail.style.top = top + 'px';
  experienceDetail.style.setProperty('--link-y', (row.top - view.top + row.height / 2 - top) + 'px');
}

const leavingExperience = event => {
  if (event.pointerType !== 'mouse') return;
  const to = event.relatedTarget;
  if (to && (experienceSidebar.contains(to) || experienceDetail.contains(to))) return;
  experienceCloseTimer = setTimeout(closeExperience, 220);
};
experienceSidebar.addEventListener('pointerleave', leavingExperience);
experienceDetail.addEventListener('pointerleave', leavingExperience);
experienceDetail.addEventListener('pointerenter', () => clearTimeout(experienceCloseTimer));
experienceSidebar.addEventListener('focusout', event => {
  if (event.relatedTarget && !experienceView.contains(event.relatedTarget)) closeExperience();
});
document.getElementById('experience-list').addEventListener('scroll', placeExperienceDetail, { passive: true });
addEventListener('resize', placeExperienceDetail);
narrowExperience.addEventListener('change', placeExperienceDetail);

// Phone and email copy to the clipboard instead of opening another app.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers, or a page without clipboard permission.
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.cssText = 'position: fixed; opacity: 0;';
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    return copied;
  }
}
document.querySelectorAll('[data-copy]').forEach(button => {
  let timer = 0;
  button.addEventListener('click', async () => {
    const copied = await copyText(button.dataset.copy);
    button.querySelector('.contact-label').dataset.copied = copied ? 'Copied!' : 'Copy failed';
    button.classList.remove('is-copied');
    void button.offsetWidth;
    button.classList.add('is-copied');
    clearTimeout(timer);
    timer = setTimeout(() => button.classList.remove('is-copied'), 1600);
    document.getElementById('view-announcement').textContent = copied
      ? `Copied ${button.dataset.copy} to the clipboard.` : 'Could not copy to the clipboard.';
  });
});

function showContact() {
  setView('contact');
  document.querySelector('.contact-link').focus({ preventScroll: true });
  document.getElementById('view-announcement').textContent = 'Contact details. LinkedIn, GitHub, and email.';
}

// ---------- CV: a notebook the character looks down at ----------
// The corridor behind draws the book, the hands and the paper (arcade-horror.js);
// this lays the writing over its pages. The CV is flowed into as many pages as
// it needs at the book's size, two to a spread, or one on a narrow screen.
const cvView = document.getElementById('cv-view');
const cvBook = document.getElementById('cv-book');
const cvPages = ['cv-page-left', 'cv-page-right'].map(id => document.getElementById(id));
const cvMeasure = document.getElementById('cv-measure').querySelector('.cv-flow');
const cvSingle = matchMedia('(max-aspect-ratio: 4/5)');
// The corridor says when the cover opens, the pages lie flat and a leaf has
// turned ('arcade:book'); these only stand in if it never does.
const CV_OPEN_FALLBACK_MS = 2600, CV_TURN_FALLBACK_MS = 1200;
let cvBlocks = null, cvSheets = [], cvSpread = 0, cvLayoutKey = '';
let cvTurning = 0, cvCovered = false, cvOpenTimer = 0, cvTurnTimer = 0;

function cvElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
function cvLink({ label, url }) {
  const anchor = cvElement('a', 'cv-link', label);
  anchor.href = url;
  if (!url.startsWith('mailto:')) { anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; }
  return anchor;
}
function cvLinks(links) {
  const row = cvElement('p', 'cv-links');
  links.forEach(item => row.append(cvLink(item)));
  return row;
}

// Small pieces, so a page can end between any two; a heading is never left
// at the foot of a page.
function buildCvBlocks() {
  const cv = arcadeCv, blocks = [];
  const heading = text => cvElement('h3', 'cv-heading', text);
  const head = cvElement('header', 'cv-head');
  const contact = cvElement('p', 'cv-contact');
  contact.append(cvElement('span', '', cv.location));
  cv.contact.forEach(item => contact.append(cvLink(item)));
  head.append(cvElement('p', 'cv-stamp', 'Case file'), cvElement('p', 'cv-name', cv.name), cvElement('p', 'cv-title', cv.title), contact);
  blocks.push(head, heading('Skills'));
  const skills = cvElement('dl', 'cv-skills');
  for (const [term, value] of cv.skills) skills.append(cvElement('dt', '', term), cvElement('dd', '', value));
  blocks.push(skills, heading('Experience'));
  for (const entry of cv.experience) {
    const first = cvElement('section', 'cv-entry');
    const top = cvElement('p', 'cv-entry-top');
    top.append(cvElement('strong', '', entry.role), cvElement('span', 'cv-dates', entry.dates));
    const points = entry.points.map(point => {
      const list = cvElement('ul', 'cv-points');
      list.append(cvElement('li', '', point));
      return list;
    });
    first.append(top, cvElement('p', 'cv-place', entry.place), points.shift());
    blocks.push(first, ...points);
    if (entry.links?.length) blocks.push(cvLinks(entry.links));
  }
  blocks.push(heading('Projects'));
  for (const entry of cv.projects) {
    const block = cvElement('section', 'cv-entry');
    const top = cvElement('p', 'cv-entry-top');
    top.append(cvElement('strong', '', entry.name), cvElement('span', 'cv-dates', entry.stack));
    block.append(top, cvElement('p', 'cv-text', entry.text));
    blocks.push(block);
    if (entry.links.length) blocks.push(cvLinks(entry.links));
  }
  blocks.push(heading('Education'));
  const education = cvElement('section', 'cv-entry');
  education.append(cvElement('p', 'cv-entry-top', cv.education.degree), cvElement('p', 'cv-place', cv.education.detail));
  blocks.push(education, cvElement('p', 'cv-end', 'End of file. The PDF has the full CV.'));
  return blocks;
}

// Fill pages in a hidden page of the same size until each overflows.
function paginateCv() {
  cvBlocks ??= buildCvBlocks();
  const sheets = [];
  let sheet = [];
  const overflows = () => cvMeasure.scrollHeight > cvMeasure.clientHeight + 1;
  cvMeasure.replaceChildren();
  cvBlocks.forEach((block, index) => {
    cvMeasure.append(block);
    if (!overflows() || !sheet.length) { sheet.push(index); return; }
    const carry = cvBlocks[sheet.at(-1)].matches('.cv-heading') && sheet.length > 1 ? [sheet.pop()] : [];
    sheets.push(sheet);
    sheet = [...carry, index];
    cvMeasure.replaceChildren(...sheet.map(i => cvBlocks[i]));
  });
  if (sheet.length) sheets.push(sheet);
  cvMeasure.replaceChildren();
  return sheets;
}

const cvPerSpread = () => (cvSingle.matches ? 1 : 2);
function layoutCv() {
  if (activeView !== 'cv') return;
  const key = `${cvBook.clientWidth}x${cvBook.clientHeight}x${cvPerSpread()}`;
  if (key === cvLayoutKey) return;
  // Keep the same writing in view across a change of size.
  const firstBlock = cvSheets[cvSpread * cvPerSpread()]?.[0] ?? 0;
  cvLayoutKey = key;
  cvSheets = paginateCv();
  const sheet = Math.max(0, cvSheets.findIndex(blocks => blocks.includes(firstBlock)));
  cvSpread = Math.floor(sheet / cvPerSpread());
  renderCvSpread();
}

// Put sheet `index` (or nothing) on a page element.
function fillCvPage(page, index) {
  const blocks = cvSheets[index] ?? [];
  const flow = page.querySelector('.cv-flow');
  flow.replaceChildren(...blocks.map(i => cvBlocks[i]));
  // A single piece taller than the page scrolls rather than being cut off.
  flow.classList.toggle('is-scrolling', flow.scrollHeight > flow.clientHeight + 1);
  page.querySelector('.cv-folio').textContent = blocks.length ? `- ${index + 1} -` : '';
}

function renderCvSpread() {
  const per = cvPerSpread(), spreads = Math.max(1, Math.ceil(cvSheets.length / per));
  cvSpread = Math.min(Math.max(0, cvSpread), spreads - 1);
  cvPages.forEach((page, side) => fillCvPage(page, side < per ? cvSpread * per + side : -1));
  const pad = n => String(n).padStart(2, '0');
  document.getElementById('cv-position').textContent = `${pad(cvSpread + 1)} / ${pad(spreads)}`;
  document.getElementById('cv-previous').disabled = cvSpread === 0;
  document.getElementById('cv-next').disabled = cvSpread >= spreads - 1;
}

const paperSound = kind => window.dispatchEvent(new CustomEvent('arcade:paper', { detail: { kind } }));

function showCv() {
  closeCv();
  cvCovered = false;
  cvSpread = 0;
  // Showing the view starts the look down in the corridor behind.
  setView('cv');
  cvLayoutKey = '';
  layoutCv();
  document.fonts?.ready.then(() => { cvLayoutKey = ''; layoutCv(); });
  cvBook.focus({ preventScroll: true });
  if (!cvView.classList.contains('is-open')) cvOpenTimer = setTimeout(revealCv, CV_OPEN_FALLBACK_MS);
  document.getElementById('view-announcement').textContent = 'CV notebook. Use the arrow keys to turn the pages.';
}

function revealCv() {
  clearTimeout(cvOpenTimer);
  if (activeView !== 'cv' || cvView.classList.contains('is-open')) return;
  if (!cvCovered) { cvCovered = true; paperSound('open'); }
  cvView.classList.add('is-open');
}

function closeCv() {
  clearTimeout(cvOpenTimer);
  clearTimeout(cvTurnTimer);
  if (cvTurning) {
    // Leaving mid-turn: settle on the page it was turning to.
    cvSpread += cvTurning;
    cvTurning = 0;
    cvFlip = null;
    cvLeaf.hidden = true;
    cvPages.forEach(page => { page.style.clipPath = ''; });
  }
  if (cvView.classList.contains('is-open')) paperSound('close');
  cvView.classList.remove('is-open', 'is-flipping');
}

// Turning a page, the writing stays on the paper, as in a real book. The
// leaf carries its front page's writing as it lifts off and its back page's
// as it comes down on the other side, squeezed against the spine as the
// corridor draws it; the page it uncovers already shows its own writing.
// The corridor reports the leaf's angle on each frame it draws ('flip').
const cvLeaf = document.getElementById('cv-leaf');
let cvFlip = null;

function turnCv(direction) {
  const per = cvPerSpread(), from = cvSpread, to = from + direction;
  const spreads = Math.ceil(cvSheets.length / per);
  if (cvTurning || !cvView.classList.contains('is-open') || to < 0 || to >= spreads) return;
  paperSound('turn');
  cvTurning = direction;
  const [left, right] = cvPages;
  if (per === 2) {
    // Forward: the right page lifts, showing the next right page beneath;
    // its back is the next left page. Backward is the mirror image.
    cvFlip = direction > 0
      ? { onRight: from * 2 + 1, onLeft: to * 2, uncovered: right, sheet: to * 2 + 1 }
      : { onLeft: from * 2, onRight: to * 2 + 1, uncovered: left, sheet: to * 2 };
  } else {
    // One page: forward, the page lifts off towards the spine with the next
    // beneath; backward, the previous page comes down over this one.
    cvFlip = direction > 0 ? { onRight: from, uncovered: left, sheet: to } : { onRight: to };
  }
  cvFlip.side = null;
  if (cvFlip.uncovered) fillCvPage(cvFlip.uncovered, cvFlip.sheet);
  cvView.classList.add('is-flipping');
  placeCvLeaf(0);
  cvTurnTimer = setTimeout(finishCvTurn, CV_TURN_FALLBACK_MS);
  window.dispatchEvent(new CustomEvent('arcade:book-turn', { detail: { dir: direction } }));
}

// The leaf at `angle`: 0 lying where it starts, pi lying on the other side.
function placeCvLeaf(angle) {
  if (!cvFlip) return;
  const c = Math.cos(angle), k = Math.abs(c), single = cvPerSpread() === 1;
  const onRight = cvTurning > 0 ? c > 0 : c < 0;
  const sheet = onRight ? cvFlip.onRight : cvFlip.onLeft;
  const shown = sheet !== undefined && k > .01;
  const side = onRight ? 'right' : 'left';
  if (side !== cvFlip.side) {
    cvFlip.side = side;
    // A single page has no left: its leaf is the page itself, hinged on the left.
    cvLeaf.classList.toggle('cv-page-right', onRight && !single);
    cvLeaf.classList.toggle('cv-page-left', !onRight || single);
    if (sheet !== undefined) fillCvPage(cvLeaf, sheet);
  }
  cvLeaf.hidden = !shown;
  // Hinged at the spine: the right page's left edge, the left page's right edge.
  const hingeLeft = onRight || single;
  cvLeaf.style.transformOrigin = hingeLeft ? '0 0' : '100% 0';
  cvLeaf.style.transform = `scaleX(${k.toFixed(4)})`;
  cvLeaf.style.opacity = (.55 + .45 * k).toFixed(3);
  // The page beneath is hidden where the leaf covers it.
  const [left, right] = cvPages;
  const under = single || !onRight ? left : right;
  const cover = shown ? `${(k * 100).toFixed(2)}%` : '0%';
  under.style.clipPath = hingeLeft ? `inset(0 0 0 ${cover})` : `inset(0 ${cover} 0 0)`;
  (under === left ? right : left).style.clipPath = '';
}

function finishCvTurn() {
  clearTimeout(cvTurnTimer);
  if (!cvTurning) return;
  cvSpread += cvTurning;
  cvTurning = 0;
  cvFlip = null;
  renderCvSpread();
  cvLeaf.hidden = true;
  cvPages.forEach(page => { page.style.clipPath = ''; });
  cvView.classList.remove('is-flipping');
}

addEventListener('arcade:book', event => {
  if (activeView !== 'cv') return;
  const { state } = event.detail;
  if (state === 'cover' && !cvCovered) { cvCovered = true; paperSound('open'); }
  else if (state === 'open') revealCv();
  else if (state === 'flip') placeCvLeaf(event.detail.angle);
  else if (state === 'turned') finishCvTurn();
});
addEventListener('resize', layoutCv);

function showMenu() {
  setView('menu');
  choose(selectedIndex, true);
  document.getElementById('view-announcement').textContent = 'Main menu.';
}

function openProject(index, moveFocus = true) {
  chooseProject(index);
  const project = arcadeProjects[selectedProjectIndex];
  document.getElementById('project-detail-view').dataset.project = project.id;
  const video = document.getElementById('project-video');
  const gif = document.getElementById('project-gif');
  if (project.detailPreview === 'gif') {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.hidden = true;
    gif.hidden = false;
    showStill(gif, project);
    gif.alt = `${project.title} project demonstration`;
  } else {
    delete gif.dataset.gif;
    gif.removeAttribute('src');
    gif.hidden = true;
    video.hidden = false;
    video.poster = projectThumbnailUrl(project);
    video.src = projectVideoUrl(project);
    video.setAttribute('aria-label', `${project.title} project demonstration`);
    video.load();
  }
  document.getElementById('project-title').textContent = project.title;
  document.getElementById('project-category').textContent = project.category;
  document.getElementById('project-summary').textContent = project.summary;
  renderProjectLinks(project, document.getElementById('project-links'));
  document.getElementById('project-position').textContent = `${String(selectedProjectIndex + 1).padStart(2, '0')} / ${String(arcadeProjects.length).padStart(2, '0')}`;
  const paragraphs = project.paragraphs.map(text => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  });
  document.getElementById('project-story').replaceChildren(...paragraphs);
  setView('detail');
  document.querySelector('.project-detail-scroll').scrollTop = 0;
  if (moveFocus) document.getElementById('project-title').focus({ preventScroll: true });
  document.getElementById('view-announcement').textContent = `${project.title}. Project details.`;
}

function renderProjectLinks(project, container) {
  const links = project.links?.length ? project.links : project.link ? [project.link] : [];
  container.replaceChildren(...links.map(link => {
    const anchor = document.createElement('a');
    anchor.className = 'project-play';
    anchor.href = link.url;
    anchor.textContent = link.label;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.setAttribute('aria-label', `${link.label} (opens in a new tab)`);
    return anchor;
  }));
}

function choose(index, moveFocus = false) {
  const previous = selectedIndex;
  selectedIndex = (index + items.length) % items.length;
  if (previous !== selectedIndex) window.dispatchEvent(new Event('arcade:select-change'));
  items.forEach((item, i) => item.classList.toggle('is-selected', i === selectedIndex));
  if (moveFocus) items[selectedIndex].focus({ preventScroll: true });
}

items.forEach((item, index) => {
  item.addEventListener('focus', () => choose(index));
  item.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') choose(index);
  });
  item.addEventListener('click', () => {
    choose(index);
    const section = item.dataset.section;
    window.dispatchEvent(new CustomEvent('arcademenu:select', { detail: { section } }));
    ({ projects: showProjects, experience: showExperience, contact: showContact, cv: showCv })[section]();
  });
  item.addEventListener('keydown', event => {
    const destinations = { ArrowUp: index - 1, ArrowLeft: index - 1,
      ArrowDown: index + 1, ArrowRight: index + 1, Home: 0, End: items.length - 1 };
    if (Object.hasOwn(destinations, event.key)) {
      event.preventDefault();
      choose(destinations[event.key], true);
    }
  });
});
choose(0);

window.addEventListener('arcade:open-section', event => {
  if (event.detail?.section === 'projects') showProjects();
});
document.getElementById('back-to-menu').addEventListener('click', showMenu);
document.getElementById('back-to-projects').addEventListener('click', showProjects);
document.getElementById('back-from-experience').addEventListener('click', showMenu);
document.getElementById('back-from-contact').addEventListener('click', showMenu);
document.getElementById('back-from-cv').addEventListener('click', showMenu);
document.getElementById('cv-previous').addEventListener('click', () => turnCv(-1));
document.getElementById('cv-next').addEventListener('click', () => turnCv(1));
document.getElementById('previous-project').addEventListener('click', () => openProject(selectedProjectIndex - 1, false));
document.getElementById('next-project').addEventListener('click', () => openProject(selectedProjectIndex + 1, false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && activeView !== 'menu') {
    event.preventDefault();
    activeView === 'detail' ? showProjects() : showMenu();
  } else if (activeView === 'detail' && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault();
    openProject(selectedProjectIndex + (event.key === 'ArrowLeft' ? -1 : 1), false);
  } else if (activeView === 'cv' && ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(event.key)) {
    event.preventDefault();
    turnCv(['ArrowLeft', 'PageUp'].includes(event.key) ? -1 : 1);
  }
});
