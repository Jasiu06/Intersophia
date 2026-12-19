import { formatMarkdown } from './format-answer.js';

// Cached FAQ entrypoints can still import the formatter from this module.
export { formatMarkdown };

export function createAccordionItem(entry) {
  const wrapper = document.createElement('div');
  wrapper.className = 'acc-item';
  wrapper.dataset.questionId = entry.id;

  const button = document.createElement('button');
  button.id = `q-${entry.id}`;
  button.className = 'acc-btn';
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', `p-${entry.id}`);
  button.innerHTML = `
    <span>${entry.question}</span>
    <span class="chev" aria-hidden="true">▾</span>
  `;

  const panel = document.createElement('div');
  panel.className = 'acc-panel';
  panel.id = `p-${entry.id}`;
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-labelledby', button.id);

  const body = document.createElement('div');
  body.className = 'acc-body card-surface';
  body.innerHTML = formatMarkdown(entry.answer);
  panel.appendChild(body);

  setPanelAccessibilityState(panel, false);

  wrapper.append(button, panel);
  return { wrapper, button, panel };
}

export function createStaticAccordionBlock(entry) {
  const block = document.createElement('div');
  block.className = 'acc-body card-surface acc-static';
  block.dataset.questionId = entry.id;
  block.setAttribute('tabindex', '0');
  block.setAttribute('role', 'region');
  block.innerHTML = formatMarkdown(entry.answer);
  return block;
}

export function setPanelAccessibilityState(panel, isOpen) {
  if (!panel) return;

  panel.setAttribute('aria-hidden', String(!isOpen));
  panel.dataset.open = isOpen ? 'true' : 'false';

  const body = panel.querySelector('.acc-body');
  if (body) {
    body.setAttribute('tabindex', isOpen ? '0' : '-1');
  }
}
