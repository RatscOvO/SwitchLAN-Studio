(function (root) {
  'use strict';

  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let overlay = null;
  let activeIndex = 0;
  let currentItems = [];
  let providerFn = null;

  function ensureOverlay() {
    if (overlay && document.body.contains(overlay)) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'slCmdPalette';
    overlay.className = 'cmdp-backdrop';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="cmdp-dialog liquid-surface" role="dialog" aria-modal="true" aria-label="快捷命令面板">
        <div class="cmdp-head">
          <span class="cmdp-search-ico" aria-hidden="true">⌘</span>
          <input id="slCmdInput" type="search" autocomplete="off" spellcheck="false" placeholder="搜索页面、局域网设备 IP/备注、共享或快捷命令… (↑↓ 选择 · Enter 执行)" aria-label="搜索命令或设备"/>
          <kbd class="cmdp-esc">Esc</kbd>
        </div>
        <div class="cmdp-list" id="slCmdList" role="listbox"></div>
        <div class="cmdp-foot">
          <span>支持搜索页面 / 设备 IP / 共享名 / 快捷工具</span>
          <span><kbd>Ctrl</kbd>+<kbd>K</kbd> 随时唤起</span>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    overlay.addEventListener('click', e => {
      if (e.target === overlay) close();
      const row = e.target.closest('[data-cmd-idx]');
      if (row) {
        const idx = Number(row.dataset.cmdIdx);
        execute(idx);
      }
    });

    const input = overlay.querySelector('#slCmdInput');
    input.addEventListener('input', () => {
      activeIndex = 0;
      refreshList(input.value);
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentItems.length) {
          activeIndex = (activeIndex + 1) % currentItems.length;
          paintSelection();
          root.SL_AUDIO?.cue?.('palette-tick', { index: activeIndex });
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentItems.length) {
          activeIndex = (activeIndex - 1 + currentItems.length) % currentItems.length;
          paintSelection();
          root.SL_AUDIO?.cue?.('palette-tick', { index: activeIndex });
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        execute(activeIndex);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    });
    return overlay;
  }

  function refreshList(query) {
    const listEl = overlay?.querySelector('#slCmdList');
    if (!listEl || !providerFn) return;
    const all = providerFn() || [];
    const q = String(query || '').trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    currentItems = all.filter(item => {
      if (!tokens.length) return true;
      const hay = `${item.title || ''} ${item.sub || ''} ${item.group || ''} ${item.keywords || ''}`.toLowerCase();
      return tokens.every(t => hay.includes(t));
    }).slice(0, 28);

    if (activeIndex >= currentItems.length) activeIndex = 0;

    if (!currentItems.length) {
      listEl.innerHTML = '<div class="cmdp-empty">没有匹配的页面、设备或快捷命令。</div>';
      return;
    }

    let lastGroup = '';
    listEl.innerHTML = currentItems.map((item, idx) => {
      const groupHead = item.group && item.group !== lastGroup
        ? `<div class="cmdp-group">${esc(item.group)}</div>`
        : '';
      lastGroup = item.group || lastGroup;
      return `${groupHead}<button type="button" class="cmdp-item${idx === activeIndex ? ' is-active' : ''}" data-cmd-idx="${idx}" role="option" aria-selected="${idx === activeIndex}">
        <span class="cmdp-item-main">
          <strong>${esc(item.title)}</strong>
          ${item.sub ? `<small>${esc(item.sub)}</small>` : ''}
        </span>
        ${item.badge ? `<span class="cmdp-tag">${esc(item.badge)}</span>` : ''}
      </button>`;
    }).join('');
  }

  function paintSelection() {
    if (!overlay) return;
    const rows = overlay.querySelectorAll('.cmdp-item');
    rows.forEach((row, i) => {
      const sel = i === activeIndex;
      row.classList.toggle('is-active', sel);
      row.setAttribute('aria-selected', String(sel));
      if (sel) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function execute(idx) {
    const item = currentItems[idx];
    if (!item || typeof item.run !== 'function') return;
    close(true);
    root.SL_AUDIO?.cue?.('palette-exec');
    try { item.run(); } catch (_) {}
  }

  function open(initialQuery = '') {
    const el = ensureOverlay();
    const wasOpen = !el.hidden;
    el.hidden = false;
    activeIndex = 0;
    const input = el.querySelector('#slCmdInput');
    input.value = initialQuery;
    refreshList(initialQuery);
    if (!wasOpen) root.SL_AUDIO?.cue?.('palette-open');
    requestAnimationFrame(() => input.focus());
  }

  function close(silent = false) {
    if (overlay && !overlay.hidden) {
      overlay.hidden = true;
      if (!silent) root.SL_AUDIO?.cue?.('palette-close');
    }
  }

  function isOpen() {
    return !!(overlay && !overlay.hidden);
  }

  function init(provider) {
    providerFn = provider;
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen()) close();
        else open();
      }
    });
  }

  root.SL_CMD = Object.freeze({ init, open, close, isOpen });
})(globalThis);
