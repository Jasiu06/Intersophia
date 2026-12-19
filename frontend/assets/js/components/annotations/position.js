import {
  anchorKey, anchorKeys, contextFor, currentView, intersect, isLegacyFaqArea, isSpace,
  projectRegion, projectSpace, visibleRect, visibleTargets,
} from './selection.js?v=faq-legacy-anchors';

export function findAnchors(entry) {
  const targets = new Map(visibleTargets().map(node => [anchorKey(contextFor(node)), node]));
  return anchorKeys(entry).map(key => targets.get(key)).filter(Boolean);
}

export function discussionAnchor(entry, direct) {
  if (isSpace(entry.target)) return null;
  const anchors = findAnchors(entry);
  if ((!direct && isLegacyFaqArea(entry)) || !anchors.some(visibleRect)) return anchors[0];
  return null;
}

function savedPosition(entry, anchoredRect, targets) {
  if (!entry) return { kind: 'element', rect: null };
  if (isLegacyFaqArea(entry)) return { kind: 'legacy', rect: anchoredRect() };
  if (isSpace(entry.target)) {
    const rect = entry.view === currentView() ? projectSpace(entry.target, targets) : null;
    return { kind: 'space', rect };
  }
  if (entry.target.startsWith('region|')) return { kind: 'region', rect: projectRegion(entry) };
  return { kind: 'element', rect: anchoredRect() };
}

export function savedDiscussionPosition(entry) {
  return savedPosition(entry, () => {
    const element = findAnchors(entry)[0];
    return element?.isConnected ? visibleRect(element) : null;
  });
}

export function markerRect(entry, positions, targets) {
  const anchoredRect = () => anchorKeys(entry).map(key => positions.get(key)).find(Boolean);
  const { kind, rect } = savedPosition(entry, anchoredRect, targets);
  // A marker can stay on a known anchor when the saved rectangle cannot be projected.
  return kind === 'region' ? rect || anchoredRect() : rect;
}

export function draftDiscussionPosition(region, element) {
  if (!region) return { kind: 'element', rect: element?.isConnected ? visibleRect(element) : null };
  return {
    kind: 'region',
    rect: intersect({
      left: region.left - scrollX, top: region.top - scrollY,
      right: region.left + region.width - scrollX, bottom: region.top + region.height - scrollY,
    }, { left: 0, top: 0, right: innerWidth, bottom: innerHeight }),
  };
}

export function dialogDock(rect) {
  const verticalSpace = { top: rect.top, bottom: innerHeight - rect.bottom };
  const side = rect.left > innerWidth - rect.right ? 'left' : 'right';
  const sideSpace = side === 'left' ? rect.left : innerWidth - rect.right;
  if (sideSpace >= 330) return { edge: side, width: Math.min(420, sideSpace - 32) };
  const edge = verticalSpace.top > verticalSpace.bottom ? 'top' : 'bottom';
  return { edge, height: Math.max(168, Math.min(innerHeight - 32, verticalSpace[edge] - 32)) };
}

export function directThreadPosition(marker, width, height) {
  const right = marker.right + 10;
  let left = (innerWidth - width) / 2;
  if (right + width <= innerWidth - 12) left = right;
  else if (marker.left - width >= 22) left = marker.left - width - 10;
  return {
    left: Math.max(12, Math.min(left, innerWidth - width - 12)),
    top: Math.max(12, Math.min(marker.top, innerHeight - height - 12)),
  };
}

export function markerPosition(rect, width, height, occupied) {
  const gap = 4;
  const offsets = [0, -1, 1, -2, 2];
  const left = Math.max(0, Math.min(innerWidth - width, rect.right - 14));
  const top = Math.max(0, Math.min(innerHeight - height, rect.top - 10));
  for (const row of offsets) {
    for (const column of offsets) {
      const x = left + column * (width + gap);
      const y = top + row * (height + gap);
      const right = x + width;
      const bottom = y + height;
      if (x < 0 || y < 0 || right > innerWidth || bottom > innerHeight) continue;
      const overlaps = occupied.some(other =>
        x < other.right + gap && right + gap > other.x &&
        y < other.bottom + gap && bottom + gap > other.y);
      if (!overlaps) return { x, y, right, bottom };
    }
  }
  return null;
}
