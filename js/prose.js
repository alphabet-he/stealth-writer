// ============================================================
// TRADITIONAL CHINESE PROSE EDITOR (Clean Theme Pure Visual Layer)
// Flat <p> contenteditable layer synced with clean Markdown text.
// ============================================================

function stripZeroWidth(str) {
  return (str || '').replace(/\u200b/g, '');
}

function createParagraph(text = '') {
  const p = document.createElement('p');
  if (text) {
    p.textContent = text;
  } else {
    p.appendChild(document.createElement('br'));
  }
  return p;
}

export function updateProseEmptyState(el) {
  const isEmpty =
    el.children.length === 0 ||
    (el.children.length === 1 && stripZeroWidth(el.children[0].textContent) === '');
  el.classList.toggle('is-empty', isEmpty);
}

export function setProseText(el, mdText) {
  const normalized = (mdText || '').replace(/\r\n?/g, '\n');
  const paragraphs = normalized === '' ? [''] : normalized.split(/\n\n|\n/);
  el.replaceChildren(...paragraphs.map(createParagraph));
  updateProseEmptyState(el);
}

export function getProseText(el) {
  if (el.children.length === 0) {
    return stripZeroWidth(el.textContent);
  }
  const paragraphs = [];
  for (const child of el.children) {
    paragraphs.push(stripZeroWidth(child.textContent));
  }
  return paragraphs.join('\n\n');
}

function resolveNodeToParaOffset(el, node, offset) {
  const nodes = el.childNodes;
  if (nodes.length === 0) return { para: 0, offset: 0 };

  if (node === el) {
    if (offset >= nodes.length) {
      const last = nodes[nodes.length - 1];
      return {
        para: nodes.length - 1,
        offset: stripZeroWidth(last.textContent).length,
      };
    }
    return { para: Math.max(0, offset), offset: 0 };
  }

  let block = node;
  while (block && block.parentNode !== el) {
    block = block.parentNode;
  }
  if (!block) return { para: 0, offset: 0 };

  const para = Array.prototype.indexOf.call(nodes, block);
  if (para < 0) return { para: 0, offset: 0 };

  if (block.nodeType === Node.TEXT_NODE) {
    return {
      para,
      offset: Math.min(offset, stripZeroWidth(block.textContent).length),
    };
  }

  try {
    const temp = document.createRange();
    temp.setStart(block, 0);
    temp.setEnd(node, offset);
    return { para, offset: stripZeroWidth(temp.toString()).length };
  } catch {
    return { para, offset: 0 };
  }
}

export function getProseSelection(el) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) {
    return null;
  }

  const start = resolveNodeToParaOffset(el, range.startContainer, range.startOffset);
  const end = resolveNodeToParaOffset(el, range.endContainer, range.endOffset);
  return {
    startPara: start.para,
    startOffset: start.offset,
    endPara: end.para,
    endOffset: end.offset,
  };
}

function resolveParaOffsetToDom(el, paraIdx, charOffset) {
  const count = el.children.length;
  if (count === 0) return { node: el, offset: 0 };

  const safePara = Math.max(0, Math.min(paraIdx, count - 1));
  const p = el.children[safePara];

  let remaining = Math.max(0, charOffset);
  for (const child of p.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      const len = child.textContent.length;
      if (remaining <= len) {
        return { node: child, offset: remaining };
      }
      remaining -= len;
    }
  }

  if (p.firstChild && p.firstChild.nodeType === Node.TEXT_NODE) {
    return { node: p.firstChild, offset: p.firstChild.textContent.length };
  }
  return { node: p, offset: 0 };
}

export function setProseSelection(el, selState) {
  if (!selState || el.children.length === 0) return;
  const start = resolveParaOffsetToDom(el, selState.startPara, selState.startOffset);
  const end = resolveParaOffsetToDom(el, selState.endPara, selState.endOffset);

  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);

  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(range);
}

function needsNormalization(el) {
  if (el.childNodes.length === 0) return true;
  for (const node of el.childNodes) {
    if (node.nodeType !== Node.ELEMENT_NODE || node.tagName !== 'P') {
      return true;
    }
    if (node.childNodes.length === 0) return true;
    if (node.childNodes.length === 1) {
      const only = node.firstChild;
      const isValidText = only.nodeType === Node.TEXT_NODE && only.textContent.length > 0;
      const isValidBr = only.nodeType === Node.ELEMENT_NODE && only.tagName === 'BR';
      if (!isValidText && !isValidBr) return true;
    } else {
      return true;
    }
  }
  return false;
}

export function normalizeProseDOM(el) {
  if (!needsNormalization(el)) {
    updateProseEmptyState(el);
    return;
  }

  const savedSel = getProseSelection(el);
  const paragraphs = [];

  if (el.childNodes.length === 0) {
    paragraphs.push(createParagraph(''));
  } else {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE && child.tagName === 'BR') {
        paragraphs.push(createParagraph(''));
        continue;
      }
      const raw = stripZeroWidth(child.textContent).replace(/\r\n?/g, '\n');
      if (raw.includes('\n')) {
        for (const piece of raw.split(/\n\n|\n/)) {
          paragraphs.push(createParagraph(piece));
        }
      } else {
        paragraphs.push(createParagraph(raw));
      }
    }
  }

  el.replaceChildren(...paragraphs);
  if (savedSel) {
    setProseSelection(el, savedSel);
  }
  updateProseEmptyState(el);
}

export function insertPlainTextIntoProse(el, rawText) {
  normalizeProseDOM(el);

  const normalized = (rawText || '').replace(/\r\n?/g, '\n');
  let parts = normalized.split(/\n+/);
  if (parts.length > 1) {
    if (parts[0] === '') parts.shift();
    if (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
  }
  // Clean leading full-width spaces from pasted Chinese paragraphs
  parts = parts.map((line) => line.replace(/^\u3000+/, ''));
  if (parts.length === 0) parts = [''];

  const paragraphs = Array.from(el.children).map((p) => stripZeroWidth(p.textContent));
  if (paragraphs.length === 0) paragraphs.push('');

  const sel = getProseSelection(el) || {
    startPara: paragraphs.length - 1,
    startOffset: paragraphs[paragraphs.length - 1].length,
    endPara: paragraphs.length - 1,
    endOffset: paragraphs[paragraphs.length - 1].length,
  };

  const before = paragraphs[sel.startPara].slice(0, sel.startOffset);
  const after = paragraphs[sel.endPara].slice(sel.endOffset);

  let replacement;
  let caretPara;
  let caretOffset;

  if (parts.length === 1) {
    replacement = [before + parts[0] + after];
    caretPara = sel.startPara;
    caretOffset = before.length + parts[0].length;
  } else {
    replacement = [
      before + parts[0],
      ...parts.slice(1, -1),
      parts[parts.length - 1] + after,
    ];
    caretPara = sel.startPara + parts.length - 1;
    caretOffset = parts[parts.length - 1].length;
  }

  paragraphs.splice(sel.startPara, sel.endPara - sel.startPara + 1, ...replacement);
  el.replaceChildren(...paragraphs.map(createParagraph));
  updateProseEmptyState(el);

  setProseSelection(el, {
    startPara: caretPara,
    startOffset: caretOffset,
    endPara: caretPara,
    endOffset: caretOffset,
  });
}

export function getProseCaretMetrics(el) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  if (!el.contains(sel.anchorNode)) return null;

  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(true);

  let rect = range.getBoundingClientRect();
  if (!rect || rect.height === 0) {
    const rects = range.getClientRects();
    if (rects.length > 0 && rects[0].height > 0) {
      rect = rects[0];
    }
  }
  if (!rect || rect.height === 0) {
    let node = range.startContainer;
    if (node === el) {
      node = el.children[Math.min(range.startOffset, el.children.length - 1)] || el;
    }
    while (node && node !== el && node.parentNode !== el) {
      node = node.parentNode;
    }
    if (node && node.nodeType === Node.ELEMENT_NODE) {
      rect = node.getBoundingClientRect();
    }
  }
  if (!rect || rect.height === 0) return null;

  const editorRect = el.getBoundingClientRect();
  const computedLH = parseFloat(window.getComputedStyle(el).lineHeight) || 30;
  const lineHeight = Math.min(rect.height, computedLH * 1.4);
  const top = rect.top - editorRect.top + el.scrollTop;
  return { top, lineHeight };
}
