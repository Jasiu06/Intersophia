function formatInline(text) {
  return text
    .replace(/\[([^\]]+)\]\s*\(\s*([^)]+?)\s*\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

function formatBlock(lines, kind) {
  if (kind === 'list') return ['<ul>', ...lines.map(line => '<li>' + line + '</li>'), '</ul>'].join('\n');
  return '<p>' + lines.join(' ') + '</p>';
}

export function formatMarkdown(text) {
  if (!text) return '';
  const source = Array.isArray(text) ? text.join('\n') : String(text);
  const blocks = [];
  let kind;
  let lines = [];

  for (const rawLine of formatInline(source).split(/(?:\r?\n|<br\s*\/?>)/i)) {
    const line = rawLine.trim();
    const item = line.match(/^[-*]\s+(.*)/);
    const nextKind = item ? 'list' : 'paragraph';
    if (lines.length && (!line || kind !== nextKind)) {
      blocks.push(formatBlock(lines, kind));
      lines = [];
    }
    if (!line) continue;
    kind = nextKind;
    lines.push(item ? item[1] + line.slice(item[0].length) : line);
  }
  if (lines.length) blocks.push(formatBlock(lines, kind));
  return blocks.join('\n');
}
