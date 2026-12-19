import { annotationExport } from './annotation-export.js';
import {
  anchorKey, contextFor, corners, currentPanelView, currentView, intersect,
  overlapsPrivateArea, rectangleReference, regionAnchors, regionLayout,
  targetSelector, visibleRect, visibleTargets,
} from './components/annotations/selection.js?v=faq-legacy-anchors';
import {
  dialogDock, directThreadPosition, discussionAnchor, draftDiscussionPosition, markerPosition, markerRect,
  savedDiscussionPosition,
} from './components/annotations/position.js';
import { createAnnotationView } from './components/annotations/view.js';

const missingAnchorMessage = {
  legacy: 'Zaznaczenie pochodzi ze starszego układu FAQ. Poniżej jest zapisany wycinek.',
  space: 'Tego pustego miejsca nie da się teraz wskazać. Poniżej jest oryginalny wycinek.',
  region: 'Poniżej jest oryginalny wycinek zaznaczenia.',
  element: 'Element nie jest widoczny w tym widoku. Poniżej jest zapisany wycinek.',
};

const sessionUrl = '/panel?widok=sesja-adnotacji';
async function canAnnotate() {
  try {
    const response = await fetch(sessionUrl, { cache: 'no-store', headers: { Accept: 'application/json' } });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

let rendererPromise;

function loadRenderer() {
  rendererPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/assets/vendor/html2canvas/html2canvas.min.js';
    script.onload = () => {
      if (typeof window.html2canvas === 'function') resolve(window.html2canvas);
      else reject(new Error('Snapshot renderer unavailable'));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Snapshot renderer could not load'));
    };
    document.head.append(script);
  }).catch(error => {
    rendererPromise = undefined;
    throw error;
  });
  return rendererPromise;
}

async function start() {
  const session = await canAnnotate();
  if (!session?.annotations || !session.csrf) return;

  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = '/assets/css/annotations.css';
  document.head.append(stylesheet);

  const ui = createAnnotationView();
  document.body.append(ui);

  const toggle = ui.querySelector('[data-toggle]');
  const add = ui.querySelector('[data-add]');
  const regionInput = ui.querySelector('.annotations-region-input');
  const listButton = ui.querySelector('[data-list]');
  const markers = ui.querySelector('.annotations-markers');
  const listStatus = ui.querySelector('[data-list-status]');
  const hint = ui.querySelector('.annotations-hint');
  const outline = ui.querySelector('.annotations-outline');
  const dialog = ui.querySelector('dialog');
  const preview = ui.querySelector('[data-preview]');
  const progress = ui.querySelector('[data-progress]');
  const retry = ui.querySelector('[data-retry]');
  const save = ui.querySelector('[data-save]');
  const comment = ui.querySelector('textarea');
  const library = ui.querySelector('[data-library]');
  const libraryTitle = library.querySelector('h2');
  const libraryList = library.querySelector('[data-library-list]');
  const backToList = library.querySelector('[data-back-to-list]');
  const closeDirect = library.querySelector('[data-close-direct]');
  const libraryActions = library.querySelector('[data-library-actions]');
  const filterBar = ui.querySelector('[data-filter-bar]');
  const filter = filterBar.querySelector('select');
  const list = library.querySelector('ul');
  const detail = library.querySelector('.annotations-detail');
  const missingAnchor = detail.querySelector('[data-anchor-missing]');
  const libraryStatus = library.querySelector('[data-library-status]');
  const threadStatus = library.querySelector('[data-thread-status]');
  const replies = library.querySelector('[data-replies]');
  const replyForm = library.querySelector('[data-reply-form]');
  const replyInput = replyForm.querySelector('textarea');
  const replySubmit = replyForm.querySelector('button');
  const closeThread = library.querySelector('[data-close-thread]');
  const replyDateFormat = new Intl.DateTimeFormat('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
  const api = '/panel?widok=adnotacje';
  const publication = annotationExport(library, session.csrf, api, positionContext);
  const scope = location.pathname === '/panel' ? `panel:${currentPanelView()}` : 'faq';
  const closedThreads = new Set();
  let entries = [];
  let listAttempt = 0;
  let layoutFrame;
  let contextFrame;
  let draft;
  let imageBlob;
  let previewUrl;
  let saving = false;
  let regionStart;
  let capturedRegion;
  let focusedElement;
  let capturedElement;
  let selectedEntry;
  let listTrigger;
  let directEntryId = null;
  let captureAttempt = 0;
  let threadAttempt = 0;
  let threadWriting = false;
  let replyDraft;

  function isActive() {
    return document.body.classList.contains('annotations-mode');
  }

  function positionContext() {
    const modal = dialog.open ? dialog : library;
    const { kind, rect } = dialog.open
      ? draftDiscussionPosition(capturedRegion, capturedElement)
      : savedDiscussionPosition(selectedEntry);
    const visible = Boolean(modal.open && rect);
    const direct = modal === library && directEntryId !== null;
    renderContext(modal, kind, visible ? rect : null, direct);
    positionDiscussion(modal, visible ? rect : null, direct);
  }

  function renderContext(modal, kind, rect, direct) {
    const visible = Boolean(rect);
    const area = kind !== 'element';
    modal.classList.toggle('annotations-context', visible);
    outline.classList.toggle('annotations-outline-context', visible && !area && !direct);
    outline.classList.toggle('annotations-outline-region', visible && area);
    missingAnchor.hidden = !selectedEntry || visible;
    missingAnchor.textContent = missingAnchorMessage[kind];
    drawOutline(rect);
    if (direct) {
      detail.querySelector('[data-saved-preview]').hidden = visible;
      detail.querySelector('[data-location]').hidden = visible;
    }
  }

  function positionDiscussion(modal, rect, direct) {
    if (direct || !rect) delete modal.dataset.dock;
    if (direct) {
      placeDirectThread();
    } else if (rect) {
      const { edge, width, height } = dialogDock(rect);
      modal.dataset.dock = edge;
      if (width !== undefined) modal.style.setProperty('--dock-width', `${width}px`);
      else modal.style.setProperty('--dock-height', `${height}px`);
    }
  }

  function activeMarker() {
    return directEntryId === null ? null : markers.querySelector(`[data-entry-id="${directEntryId}"]`);
  }

  function placeDirectThread() {
    const button = activeMarker();
    if (!button || button.hidden || !button.getClientRects().length) return;
    const marker = button.getBoundingClientRect();
    const { left, top } = directThreadPosition(marker, library.getBoundingClientRect().width, library.offsetHeight);
    library.style.setProperty('--thread-left', `${left}px`);
    library.style.setProperty('--thread-top', `${top}px`);
  }

  function showEntry(entry, trigger, direct = false) {
    publication.reset();
    selectedEntry = entry;
    listTrigger = direct ? null : trigger;
    directEntryId = direct ? entry.id : null;
    library.toggleAttribute('data-direct', direct);
    libraryTitle.textContent = direct ? 'Rozmowa o adnotacji' : 'Adnotacja';
    libraryTitle.classList.toggle('annotations-sr-only', direct);
    libraryList.hidden = true;
    backToList.hidden = direct || !trigger;
    closeDirect.hidden = !direct;
    libraryActions.hidden = direct;
    detail.hidden = false;
    detail.querySelector('[data-author]').textContent = entry.author;
    detail.querySelector('[data-comment]').textContent = entry.comment;
    detail.querySelector('[data-saved-preview]').src = `${api}&obraz=${entry.id}`;
    detail.querySelector('[data-location]').href = entry.path;
    detail.querySelector('[data-saved-preview]').hidden = direct;
    detail.querySelector('[data-location]').hidden = direct;
    if (!library.open) {
      if (direct) library.show();
      else library.showModal();
    }
    discussionAnchor(entry, direct)?.scrollIntoView({ block: 'center', inline: 'nearest' });
    positionContext();
    library.scrollTop = 0;
    libraryTitle.focus({ preventScroll: true });
    replyInput.value = '';
    replyDraft = null;
    void loadDiscussion(entry.id);
  }

  function threadUrl(id) {
    return `${api}&watek=${id}`;
  }

  function hideClosedThread(id) {
    closedThreads.add(id);
    if (selectedEntry?.id === id && library.open) {
      library.close();
      listButton.focus({ preventScroll: true });
      listStatus.textContent = 'Dyskusja zamknięta.';
    }
    entries = entries.filter(entry => entry.id !== id);
    renderEntries();
  }

  function renderDiscussion(thread) {
    replies.replaceChildren(...thread.replies.map(reply => {
      const row = document.createElement('li');
      const author = document.createElement('strong');
      const time = document.createElement('time');
      const text = document.createElement('p');
      const date = new Date(reply.created_at * 1000);
      author.textContent = reply.author;
      time.dateTime = date.toISOString();
      time.textContent = replyDateFormat.format(date);
      text.textContent = reply.comment;
      row.append(author, time, text);
      return row;
    }));
    threadStatus.textContent = thread.closed ? 'Dyskusja zamknięta.' : thread.has_replies ? '' : 'Brak odpowiedzi.';
    replyForm.hidden = thread.closed;
    closeThread.hidden = !thread.can_close;
    publication.show(selectedEntry, thread);
    if (directEntryId !== null) placeDirectThread();
  }

  function isCurrentThread(id, attempt) {
    return attempt === threadAttempt && selectedEntry?.id === id;
  }

  function discussionForm(action, submittedInput) {
    const form = new FormData();
    form.set('csrf', session.csrf);
    form.set('action', action);
    if (submittedInput === null) return form;
    const text = submittedInput.trim();
    if (!text) {
      threadStatus.textContent = 'Wpisz odpowiedź.';
      replyInput.focus();
      return null;
    }
    if (replyDraft?.text !== text) replyDraft = { text, id: crypto.randomUUID() };
    form.set('comment', text);
    form.set('draft', replyDraft.id);
    return form;
  }

  async function loadDiscussion(id) {
    const attempt = ++threadAttempt;
    threadStatus.textContent = 'Wczytuję dyskusję…';
    replies.replaceChildren();
    replyForm.hidden = true;
    closeThread.hidden = true;
    try {
      const response = await fetch(threadUrl(id), { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not load the discussion');
      const thread = await response.json();
      if (thread.closed) hideClosedThread(id);
      else if (isCurrentThread(id, attempt)) renderDiscussion(thread);
    } catch {
      if (isCurrentThread(id, attempt)) {
        threadStatus.textContent = 'Nie udało się wczytać dyskusji. Otwórz uwagę ponownie.';
      }
    }
  }

  async function updateDiscussion(action) {
    if (threadWriting || !selectedEntry) return;
    const { id } = selectedEntry;
    const attempt = threadAttempt;
    const submittedInput = action === 'reply' ? replyInput.value : null;
    const form = discussionForm(action, submittedInput);
    if (!form) return;
    threadWriting = true;
    replySubmit.disabled = closeThread.disabled = true;
    try {
      const response = await fetch(threadUrl(id), { method: 'POST', body: form });
      if (response.status === 409) {
        if (isCurrentThread(id, attempt)) await loadDiscussion(id);
        return;
      }
      if (!response.ok) throw new Error('Could not update the discussion');
      const thread = await response.json();
      if (thread.closed) {
        hideClosedThread(id);
        return;
      }
      if (!isCurrentThread(id, attempt)) return;
      if (replyInput.value === submittedInput) replyInput.value = '';
      replyDraft = null;
      renderDiscussion(thread);
    } catch {
      if (isCurrentThread(id, attempt)) {
        threadStatus.textContent = 'Nie udało się zapisać zmiany. Spróbuj ponownie.';
      }
    } finally {
      threadWriting = false;
      replySubmit.disabled = closeThread.disabled = false;
    }
  }

  function showList() {
    selectedEntry = null;
    directEntryId = null;
    threadAttempt++;
    publication.reset();
    library.removeAttribute('data-direct');
    libraryTitle.textContent = 'Uwagi na stronie';
    libraryTitle.classList.remove('annotations-sr-only');
    libraryList.hidden = false;
    backToList.hidden = true;
    closeDirect.hidden = true;
    libraryActions.hidden = false;
    detail.hidden = true;
    detail.querySelector('[data-saved-preview]').removeAttribute('src');
    positionContext();
  }

  function positionMarkers() {
    if (layoutFrame) return;
    layoutFrame = requestAnimationFrame(() => {
      layoutFrame = null;
      if (!isActive() || !regionInput.hidden) return;
      const targets = visibleTargets().map(node => [node, visibleRect(node)]);
      const positions = new Map(targets.map(([node, rect]) => [anchorKey(contextFor(node)), rect]));
      const occupied = [];
      for (const button of markers.children) {
        const entry = { view: button.dataset.view, target: button.dataset.target, created_at: button.dataset.createdAt };
        const rect = markerRect(entry, positions, targets);
        button.hidden = !rect;
        if (!rect) continue;
        const position = markerPosition(rect, button.offsetWidth, button.offsetHeight, occupied);
        button.hidden = !position;
        if (!position) continue;
        occupied.push(position);
        button.style.left = `${position.x}px`;
        button.style.top = `${position.y}px`;
      }
      if (library.open && directEntryId !== null) placeDirectThread();
    });
  }

  function renderEntries() {
    list.replaceChildren();
    markers.replaceChildren();
    entries.forEach((entry, index) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${index + 1}. ${entry.comment.length > 85 ? entry.comment.slice(0, 82) + '…' : entry.comment}`;
      button.addEventListener('click', () => showEntry(entry, button));
      item.append(button);
      list.append(item);

      const pin = document.createElement('button');
      pin.type = 'button';
      pin.hidden = true;
      pin.dataset.entryId = entry.id;
      pin.dataset.target = entry.target;
      pin.dataset.createdAt = entry.created_at;
      pin.dataset.view = entry.view;
      pin.textContent = String(index + 1);
      const description = `${entry.author} · ${entry.comment.slice(0, 95)}`;
      pin.setAttribute('aria-label', `Otwórz adnotację ${index + 1}: ${description}`);
      pin.title = description;
      pin.addEventListener('click', () => showEntry(entry, pin, true));
      markers.append(pin);
    });
    libraryStatus.textContent = entries.length ? '' : 'Brak uwag w tym widoku.';
    positionMarkers();
  }

  async function refreshEntries() {
    const attempt = ++listAttempt;
    libraryStatus.textContent = 'Wczytuję uwagi…';
    if (!selectedEntry) showList();
    const query = new URLSearchParams({ zakres: scope, filtr: filter.value });
    try {
      const response = await fetch(`${api}&${query}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not load annotations');
      const result = await response.json();
      if (attempt !== listAttempt) return;
      entries = result.items.filter(entry => !closedThreads.has(entry.id));
      renderEntries();
    } catch {
      if (attempt !== listAttempt) return;
      entries = [];
      renderEntries();
      libraryStatus.textContent = 'Nie udało się wczytać uwag.';
    }
  }

  function highlight(element) {
    focusedElement = element;
    drawOutline(element?.isConnected ? element.getBoundingClientRect() : null);
  }

  function drawOutline(rect) {
    outline.hidden = !rect || rect.right === rect.left || rect.bottom === rect.top;
    if (outline.hidden) return;
    placeOutline(outline, rect);
  }

  function placeOutline(node, rect) {
    Object.assign(node.style, {
      left: `${rect.left}px`, top: `${rect.top}px`,
      width: `${rect.right - rect.left}px`, height: `${rect.bottom - rect.top}px`,
    });
  }

  function stopPicking() {
    regionStart = null;
    regionInput.hidden = true;
    hint.hidden = true;
    add.textContent = 'Zrób adnotację';
    filterBar.hidden = listButton.hidden = !isActive();
    highlight(null);
    markers.hidden = !isActive();
    positionMarkers();
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    imageBlob = null;
    preview.removeAttribute('src');
    preview.hidden = true;
    save.disabled = true;
  }

  async function snapshot() {
    const attempt = ++captureAttempt;
    const element = capturedElement;
    const region = capturedRegion;
    clearPreview();
    retry.hidden = true;
    progress.textContent = 'Tworzę wycinek…';
    try {
      const render = await loadRenderer();
      if (!region && !element?.isConnected) throw new Error('The selected element changed');
      const { width, height } = region ?? element.getBoundingClientRect();
      const canvas = await render(region ? document.documentElement : element, {
        ...(region ? { x: region.left, y: region.top, width, height } : {}),
        backgroundColor: getComputedStyle(document.body).backgroundColor,
        scale: Math.min(1, 2047 / width, 2047 / height, Math.sqrt(1_950_000 / (width * height))),
        logging: false,
        ignoreElements: node => node.matches('.annotations-ui'),
        onclone: doc => doc.querySelectorAll('input, textarea, [data-annotation-private]').forEach(node => {
          node.style.setProperty('visibility', 'hidden', 'important');
          node.querySelectorAll('*').forEach(child => child.style.setProperty('visibility', 'hidden', 'important'));
        }),
      });
      if (!canvas.width || !canvas.height) throw new Error('Empty snapshot');
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (attempt !== captureAttempt) return;
      if (!blob || blob.size > 512 * 1024) throw new Error('Snapshot exceeds the upload limit');
      imageBlob = blob;
      previewUrl = URL.createObjectURL(blob);
      preview.src = previewUrl;
      preview.hidden = false;
      save.disabled = false;
      progress.textContent = '';
    } catch {
      if (attempt !== captureAttempt) return;
      progress.textContent = 'Nie udało się przygotować wycinka.';
      retry.hidden = !region && !element?.isConnected;
    }
  }

  function choose(element) {
    capturedElement = element;
    capturedRegion = null;
    openDraft(contextFor(element));
  }

  function openDraft({ view, target }) {
    dialog.dataset.annotationView = view;
    dialog.dataset.annotationTarget = target;
    draft = crypto.randomUUID();
    stopPicking();
    comment.value = '';
    dialog.showModal();
    comment.focus();
    positionContext();
    void snapshot();
  }

  toggle.addEventListener('click', () => {
    const active = !isActive();
    if (!active && directEntryId !== null) library.close();
    document.body.classList.toggle('annotations-mode', active);
    toggle.textContent = active ? 'Wyjdź' : 'Adnotacje';
    add.hidden = !active;
    stopPicking();
    if (active) void refreshEntries();
  });
  add.addEventListener('click', () => {
    if (!regionInput.hidden) return stopPicking();
    if (directEntryId !== null) library.close();
    regionInput.hidden = false;
    markers.hidden = filterBar.hidden = listButton.hidden = true;
    add.textContent = 'Wróć do odczytu';
    hint.textContent = 'Przeciągnij, aby zaznaczyć obszar, lub kliknij element. Esc anuluje.';
    hint.hidden = false;
  });
  regionInput.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    regionInput.setPointerCapture(event.pointerId);
    highlight(null);
    regionStart = { x: event.clientX, y: event.clientY };
  });
  regionInput.addEventListener('pointermove', event => {
    if (event.isPrimary && regionStart) drawOutline(corners(regionStart, { x: event.clientX, y: event.clientY }));
  });
  regionInput.addEventListener('pointercancel', () => {
    regionStart = null;
    drawOutline(null);
  });
  regionInput.addEventListener('pointerup', event => {
    if (!event.isPrimary || !regionStart) return;
    const end = { x: event.clientX, y: event.clientY };
    const selection = corners(regionStart, end);
    regionStart = null;
    drawOutline(null);
    if (selection.right - selection.left < 5 && selection.bottom - selection.top < 5) {
      const hit = document.elementsFromPoint(end.x, end.y).find(node => !ui.contains(node));
      const target = !hit?.closest('[data-annotation-private]') && hit?.closest(targetSelector);
      if (target) choose(target);
      return;
    }
    const rect = intersect(selection, { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    if (!rect || rect.width < 12 || rect.height < 12) return;
    const keys = regionAnchors(rect);
    if (keys.length > 24) {
      hint.textContent = 'Zaznacz mniejszy obszar.';
      return;
    }
    if (!keys.length && overlapsPrivateArea(rect)) {
      hint.textContent = 'Wskaż puste miejsce poza obszarem danych prywatnych.';
      return;
    }
    capturedElement = null;
    capturedRegion = { left: rect.left + scrollX, top: rect.top + scrollY, width: rect.width, height: rect.height };
    const { name, coordinates } = rectangleReference(rect);
    const target = keys.length ? `region|@${regionLayout()}/${name}/${coordinates}|${keys.join('|')}`
      : `space|${name}|${coordinates}`;
    openDraft({ view: currentView(), target });
  });
  retry.addEventListener('click', snapshot);
  listButton.addEventListener('click', () => {
    if (library.open) library.close();
    showList();
    listTrigger = null;
    library.showModal();
  });
  backToList.addEventListener('click', () => {
    showList();
    if (listTrigger?.isConnected) listTrigger.focus();
    else libraryTitle.focus({ preventScroll: true });
    listTrigger = null;
  });
  closeDirect.addEventListener('click', () => library.close());
  filter.addEventListener('change', refreshEntries);
  replyForm.addEventListener('submit', event => {
    event.preventDefault();
    void updateDiscussion('reply');
  });
  closeThread.addEventListener('click', () => updateDiscussion('close'));
  library.addEventListener('close', () => {
    if (library.open) return;
    const previousMarker = activeMarker();
    showList();
    listTrigger = null;
    if (isActive() && regionInput.hidden && previousMarker?.isConnected
      && (document.activeElement === document.body || library.contains(document.activeElement))) {
      previousMarker.focus({ preventScroll: true });
    }
  });
  save.addEventListener('click', async () => {
    if (saving || !imageBlob) return;
    if (!comment.value.trim()) {
      progress.textContent = 'Wpisz komentarz.';
      comment.focus();
      return;
    }
    const form = new FormData();
    form.set('csrf', session.csrf);
    form.set('view', dialog.dataset.annotationView);
    form.set('target', dialog.dataset.annotationTarget);
    form.set('draft', draft);
    form.set('comment', comment.value);
    form.set('image', imageBlob, 'wycinek.png');
    saving = true;
    save.disabled = true;
    progress.textContent = 'Zapisuję…';
    try {
      const response = await fetch(api, { method: 'POST', body: form });
      if (!response.ok) throw new Error('Could not save annotation');
      dialog.close();
      listStatus.textContent = 'Adnotacja zapisana.';
      await refreshEntries();
    } catch {
      progress.textContent = 'Nie udało się zapisać adnotacji. Spróbuj ponownie.';
      save.disabled = false;
    } finally {
      saving = false;
    }
  });
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  dialog.querySelector('form').addEventListener('submit', event => { if (saving) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    captureAttempt++;
    clearPreview();
    capturedElement = null;
    capturedRegion = null;
    dialog.classList.remove('annotations-context');
    delete dialog.dataset.dock;
    positionContext();
    add.focus();
  });

  function isPageEvent(event) {
    return isActive() && event.target instanceof Element && !ui.contains(event.target);
  }

  function blockPageAction(event) {
    if (!isPageEvent(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  for (const eventType of ['auxclick', 'dblclick', 'submit', 'beforeinput', 'contextmenu', 'dragstart']) {
    window.addEventListener(eventType, blockPageAction, true);
  }
  window.addEventListener('focusin', event => {
    if (!isPageEvent(event)) return;
    event.stopImmediatePropagation();
    toggle.focus({ preventScroll: true });
  }, true);
  // The FAQ listens for keyboard shortcuts on the document.
  ui.addEventListener('keydown', event => {
    event.stopPropagation();
  });
  window.addEventListener('click', event => {
    if (isPageEvent(event) && directEntryId !== null) library.close();
    blockPageAction(event);
  }, true);
  window.addEventListener('keydown', event => {
    if (!isActive()) return;
    if (event.key === 'Escape' && directEntryId !== null) {
      event.preventDefault();
      library.close();
      return;
    }
    if (isPageEvent(event)) {
      event.stopImmediatePropagation();
      if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
    }
    if (event.key === 'Tab' && !dialog.open && !library.open) {
      cycleAnnotationFocus(event);
      return;
    }
    if (!regionInput.hidden) handlePickingKey(event);
  }, true);

  function cycleAnnotationFocus(event) {
    const controls = [...ui.querySelectorAll('.annotations-toolbar :is(button, select), .annotations-markers button')]
      .filter(button => button.getClientRects().length);
    const current = controls.indexOf(document.activeElement);
    const delta = event.shiftKey ? -1 : 1;
    const start = current < 0 ? (event.shiftKey ? 0 : -1) : current;
    event.preventDefault();
    controls[(start + delta + controls.length) % controls.length]?.focus({ preventScroll: true });
  }

  function handlePickingKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      stopPicking();
      add.focus();
      return;
    }
    if (event.key === 'Enter' && focusedElement?.isConnected) {
      event.preventDefault();
      choose(focusedElement);
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const targets = visibleTargets();
    if (!targets.length) return;
    const previous = targets.indexOf(focusedElement);
    const delta = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1;
    const next = targets[previous < 0 ? (delta < 0 ? targets.length - 1 : 0)
      : (previous + delta + targets.length) % targets.length];
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    highlight(next);
  }

  function updatePositions() {
    if (dialog.open || library.open) {
      contextFrame ??= requestAnimationFrame(() => {
        contextFrame = null;
        if (dialog.open || library.open) positionContext();
      });
    } else if (!regionInput.hidden && !regionStart) highlight(focusedElement);
    else positionMarkers();
  }
  window.addEventListener('scroll', updatePositions, true);
  window.addEventListener('resize', updatePositions);
  window.addEventListener('hashchange', () => {
    if (!regionInput.hidden) stopPicking();
    positionMarkers();
    updatePositions();
  });
  const main = document.querySelector('main');
  if (main) {
    new MutationObserver(updatePositions).observe(main, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-expanded'],
    });
    new ResizeObserver(updatePositions).observe(main);
  }
}

void start();
