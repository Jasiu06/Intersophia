import assert from 'node:assert/strict';
import test from 'node:test';
import { formatMarkdown } from '../../frontend/assets/js/components/faq/format-answer.js';
import { formatMarkdown as cachedEntrypointFormatter } from '../../frontend/assets/js/components/faq/accordion.js';

test('preserves the formatter export for cached FAQ entrypoints', () => {
  assert.equal(cachedEntrypointFormatter, formatMarkdown);
});

test('formats paragraphs, bold text, and links', () => {
  const html = formatMarkdown(['Pierwsze **zdanie**.', 'To [odnośnik](https://example.org).', '', 'Drugi akapit.']);
  assert.equal(html, '<p>Pierwsze <strong>zdanie</strong>. To <a href="https://example.org" target="_blank" rel="noopener noreferrer">odnośnik</a>.</p>\n<p>Drugi akapit.</p>');
});

test('switches between lists and paragraphs, including legacy br separators', () => {
  const html = formatMarkdown('Wstęp<br>* Pierwszy<br>- Drugi<br>Podsumowanie<br><br>* Inna lista');
  assert.equal(html, '<p>Wstęp</p>\n<ul>\n<li>Pierwszy</li>\n<li>Drugi</li>\n</ul>\n<p>Podsumowanie</p>\n<ul>\n<li>Inna lista</li>\n</ul>');
});

test('handles empty answers', () => {
  assert.equal(formatMarkdown(null), '');
  assert.equal(formatMarkdown(['', '  ']), '');
});
