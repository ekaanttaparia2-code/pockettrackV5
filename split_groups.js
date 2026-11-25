'use strict';

/**
 * PocketTrack Split Groups Engine (Dec 7 Live PWA / Android TWA Release)
 * - Clean inline SVG UI (zero emojis), English copy, tabular currency formatting.
 * - No-login capability link sharing (/spaces/{spaceId} + /spaceInvites/{inviteCode}).
 * - Real-time Firestore subcollection sync (/spaces/{spaceId}/entries).
 * - Equal, Exact INR, and Percentage splits + Greedy Debt Minimization via SplitEngine.
 * - Offline ISO-18004 UPI QR rendering via PocketQR + partial/full Cash/UPI settlements.
 * - Optional sync to Personal Wallets & Main Passbook.
 */
(function () {
  if (typeof document === 'undefined') return;

  const JOINED_IDS_KEY = 'pockettrack_split_space_ids';
  const CACHE_PREFIX = 'pockettrack_split_cache_';
  const IDENTITY_PREFIX = 'pockettrack_split_identity_';
  const WALLET_SYNC_PREFIX = 'pockettrack_split_wsync_';

  const state = {
    spacesMap: {},      // spaceId -> space doc
    entriesMap: {},     // spaceId -> entries[]
    activeSpaceId: null,
    simplifyOn: true,
    showInvitePromptFor: null,
    pendingSpaceUnsub: null,
    pendingEntriesUnsub: null,
    userSpacesUnsub: null,
    hasPendingWrite: false
  };

  // --- SVG Vector Icon Library (Zero Emojis) ---
  const SVG = {
    users: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    plus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    back: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>',
    share: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>',
    qr: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><line x1="14" y1="14" x2="14" y2="14.01"/><line x1="17" y1="17" x2="21" y2="17"/><line x1="21" y1="14" x2="21" y2="21"/><line x1="14" y1="21" x2="17" y2="21"/></svg>',
    bolt: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    arrowRight: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>',
    check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    edit: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
    trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
    settings: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    copy: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    lock: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    close: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
  };

  // --- Scoped Styles ---
  function injectStyles() {
    if (document.getElementById('pt-sg-styles')) return;
    const s = document.createElement('style');
    s.id = 'pt-sg-styles';
    s.textContent = `
      .pt-sg-root { display: flex; flex-direction: column; gap: 12px; }
      .pt-sg-num { font-family: 'Space Grotesk', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
      .pt-sg-card {
        background: linear-gradient(160deg, rgba(25, 19, 52, 0.92), rgba(14, 10, 30, 0.96));
        border: 1px solid rgba(255, 255, 255, 0.11);
        border-radius: 20px;
        padding: 16px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
      }
      .pt-sg-card-gold {
        background: linear-gradient(155deg, rgba(226, 183, 116, 0.12), rgba(16, 12, 34, 0.96) 55%, rgba(52, 211, 153, 0.08));
        border: 1px solid rgba(226, 183, 116, 0.32);
      }
      .pt-sg-header-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .pt-sg-title { font-size: 16px; font-weight: 800; color: #f8fafc; margin: 0; letter-spacing: -0.2px; }
      .pt-sg-sub { font-size: 11.5px; color: #94a3b8; margin: 2px 0 0; }
      .pt-sg-btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 6px;
        padding: 9px 13px; border-radius: 12px; font-size: 12px; font-weight: 700;
        border: 1px solid rgba(255, 255, 255, 0.14); background: rgba(255, 255, 255, 0.06);
        color: #f1f5f9; cursor: pointer; transition: transform 0.14s ease, background 0.15s ease;
        text-decoration: none;
      }
      .pt-sg-btn:active { transform: scale(0.96); }
      .pt-sg-btn-primary {
        background: linear-gradient(135deg, #8b5cf6, #6d28d9);
        border-color: rgba(167, 139, 250, 0.45); color: #ffffff;
      }
      .pt-sg-btn-emerald {
        background: linear-gradient(135deg, #10b981, #059669);
        border-color: rgba(52, 211, 153, 0.45); color: #ffffff;
      }
      .pt-sg-btn-gold {
        background: rgba(226, 183, 116, 0.16);
        border-color: rgba(226, 183, 116, 0.45); color: #f3d199;
      }
      .pt-sg-btn-sm { padding: 6px 10px; font-size: 11px; border-radius: 10px; }
      .pt-sg-btn-icon { width: 32px; height: 32px; padding: 0; border-radius: 10px; }
      .pt-sg-badge {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 3px 9px; border-radius: 99px; font-size: 10px; font-weight: 700;
        letter-spacing: 0.4px; text-transform: uppercase;
      }
      .pt-sg-badge-sync { background: rgba(52, 211, 153, 0.14); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.3); }
      .pt-sg-badge-pending { background: rgba(251, 191, 36, 0.15); color: #fbbf24; border: 1px solid rgba(251, 191, 36, 0.35); }
      .pt-sg-group-item {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 13px 14px; border-radius: 16px;
        background: rgba(255, 255, 255, 0.045); border: 1px solid rgba(255, 255, 255, 0.09);
        cursor: pointer; transition: transform 0.15s ease, border-color 0.15s ease;
      }
      .pt-sg-group-item:active { transform: scale(0.98); }
      .pt-sg-avatar {
        width: 34px; height: 34px; border-radius: 11px; flex-shrink: 0;
        background: rgba(139, 92, 246, 0.22); border: 1px solid rgba(167, 139, 250, 0.35);
        color: #ddd6fe; display: flex; align-items: center; justify-content: center;
        font-size: 12px; font-weight: 800; text-transform: uppercase;
      }
      .pt-sg-row {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 10px 12px; border-radius: 14px;
        background: rgba(0, 0, 0, 0.28); border: 1px solid rgba(255, 255, 255, 0.07);
      }
      .pt-sg-pos { color: #34d399; }
      .pt-sg-neg { color: #f87171; }
      .pt-sg-neutral { color: #94a3b8; }
      .pt-sg-seg {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px;
        background: rgba(0, 0, 0, 0.35); border: 1px solid rgba(255, 255, 255, 0.09);
        border-radius: 12px; padding: 4px; margin-bottom: 10px;
      }
      .pt-sg-seg button {
        border: none; border-radius: 9px; padding: 7px 6px; font-size: 11.5px; font-weight: 700;
        color: #94a3b8; background: transparent; cursor: pointer;
      }
      .pt-sg-seg button.active { background: rgba(139, 92, 246, 0.32); color: #fff; }
      .pt-sg-chip-grid { display: flex; flex-wrap: wrap; gap: 6px; }
      .pt-sg-chip {
        padding: 6px 11px; border-radius: 99px; font-size: 11.5px; font-weight: 600;
        background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.14);
        color: #cbd5e1; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
      }
      .pt-sg-chip.selected {
        background: rgba(52, 211, 153, 0.18); border-color: rgba(52, 211, 153, 0.55); color: #a7f3d0;
      }
      .pt-sg-backdrop {
        position: fixed; inset: 0; z-index: 100001;
        background: rgba(6, 4, 16, 0.82); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
        display: flex; align-items: center; justify-content: center; padding: 14px;
      }
      .pt-sg-sheet {
        width: 100%; max-width: 440px; max-height: 90vh; overflow-y: auto;
        background: #130f26; border: 1px solid rgba(255, 255, 255, 0.15);
        border-radius: 24px; padding: 20px 18px; color: #f8fafc;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.78);
      }
      .pt-sg-field label {
        display: block; font-size: 11px; font-weight: 700; color: #a5b4fc;
        text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 5px;
      }
      .pt-sg-input, .pt-sg-select {
        width: 100%; padding: 10px 12px; border-radius: 12px; box-sizing: border-box;
        background: rgba(0, 0, 0, 0.4); border: 1px solid rgba(255, 255, 255, 0.16);
        color: #fff; font-size: 13.5px; outline: none;
      }
      .pt-sg-input:focus { border-color: #a78bfa; }
      @media (max-width: 560px) {
        .pt-sg-backdrop { align-items: flex-end; padding: 0; }
        .pt-sg-sheet { border-radius: 24px 24px 0 0; max-height: 92vh; padding-bottom: calc(20px + env(safe-area-inset-bottom, 0px)); }
      }
    `;
    (document.head || document.documentElement).appendChild(s);
  }

  // --- Utilities ---
  function esc(str) {
    if (typeof window.escapeHTML === 'function') return window.escapeHTML(String(str || ''));
    return String(str || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function showToast(msg, type) {
    if (typeof window.toast === 'function') window.toast(msg, type || 'info');
  }

  function randomHex(bytesLen) {
    const arr = new Uint8Array(bytesLen);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < bytesLen; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
  }

  function generateSpaceId() {
    return 'sp_' + randomHex(8); // sp_ + 16 hex chars (matches ^sp_[A-Za-z0-9_-]{12,64}$)
  }

  function generateInviteCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const arr = new Uint8Array(6);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(arr);
    else for (let i = 0; i < 6; i++) arr[i] = Math.floor(Math.random() * 256);
    let code = 'PT-';
    for (let i = 0; i < 6; i++) code += chars[arr[i] % chars.length];
    return code;
  }

  function currentDateStr() {
    if (typeof window.todayStr === 'function') return window.todayStr();
    return new Date().toISOString().slice(0, 10);
  }

  function getAuthUid() {
    if (typeof currentUser !== 'undefined' && currentUser && currentUser.uid && !currentUser.isGuest) {
      return currentUser.uid;
    }
    return null;
  }

  function hasFirestore() {
    return typeof db !== 'undefined' && db !== null;
  }

  // --- Local Joined Space IDs & Cache ---
  function getJoinedIds() {
    try {
      const raw = localStorage.getItem(JOINED_IDS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  function addJoinedId(spaceId) {
    const list = getJoinedIds();
    if (!list.includes(spaceId)) {
      list.unshift(spaceId);
      try { localStorage.setItem(JOINED_IDS_KEY, JSON.stringify(list)); } catch (e) {}
    }
  }

  function removeJoinedId(spaceId) {
    const list = getJoinedIds().filter(id => id !== spaceId);
    try {
      localStorage.setItem(JOINED_IDS_KEY, JSON.stringify(list));
      localStorage.removeItem(CACHE_PREFIX + spaceId);
      localStorage.removeItem(IDENTITY_PREFIX + spaceId);
    } catch (e) {}
    delete state.spacesMap[spaceId];
    delete state.entriesMap[spaceId];
  }

  function saveSpaceLocalCache(spaceId) {
    try {
      const payload = {
        space: state.spacesMap[spaceId] || null,
        entries: state.entriesMap[spaceId] || []
      };
      if (payload.space) {
        localStorage.setItem(CACHE_PREFIX + spaceId, JSON.stringify(payload));
      }
    } catch (e) {}
  }

  function loadAllLocalCaches() {
    getJoinedIds().forEach(id => {
      try {
        const raw = localStorage.getItem(CACHE_PREFIX + id);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.space) state.spacesMap[id] = parsed.space;
          if (parsed && Array.isArray(parsed.entries)) state.entriesMap[id] = parsed.entries;
        }
      } catch (e) {}
    });
  }

  function getMyMemberId(spaceId) {
    try {
      const saved = localStorage.getItem(IDENTITY_PREFIX + spaceId);
      if (saved) return saved;
    } catch (e) {}
    const uid = getAuthUid();
    const space = state.spacesMap[spaceId];
    if (uid && space && Array.isArray(space.members)) {
      const found = space.members.find(m => m.uid === uid);
      if (found) return found.id;
    }
    return null;
  }

  function setMyMemberId(spaceId, memberId) {
    try { localStorage.setItem(IDENTITY_PREFIX + spaceId, memberId); } catch (e) {}
  }

  function getWalletSyncedMap(spaceId) {
    try {
      const raw = localStorage.getItem(WALLET_SYNC_PREFIX + spaceId);
      return raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { return {}; }
  }

  function markWalletSynced(spaceId, splitEntryId, personalEntryId) {
    const map = getWalletSyncedMap(spaceId);
    map[splitEntryId] = personalEntryId || 'synced_' + Date.now();
    try { localStorage.setItem(WALLET_SYNC_PREFIX + spaceId, JSON.stringify(map)); } catch (e) {}
  }

  // --- Cloud / Storage Writes ---
  async function persistSpaceDoc(space) {
    space.updatedAt = Date.now();
    state.spacesMap[space.id] = space;
    addJoinedId(space.id);
    saveSpaceLocalCache(space.id);

    if (!hasFirestore()) return;
    try {
      await db.collection('spaces').doc(space.id).set(space, { merge: true });
    } catch (err) {
      console.warn('Space cloud save fallback:', err.message);
    }
  }

  async function persistSpaceEntry(spaceId, entry) {
    entry.updatedAt = Date.now();
    if (!state.entriesMap[spaceId]) state.entriesMap[spaceId] = [];
    const idx = state.entriesMap[spaceId].findIndex(x => x.id === entry.id);
    if (idx >= 0) state.entriesMap[spaceId][idx] = entry;
    else state.entriesMap[spaceId].unshift(entry);
    saveSpaceLocalCache(spaceId);

    if (!hasFirestore()) return;
    try {
      await db.collection('spaces').doc(spaceId).collection('entries').doc(entry.id).set(entry);
      await db.collection('spaces').doc(spaceId).update({ updatedAt: Date.now() }).catch(() => {});
    } catch (err) {
      console.warn('Space entry cloud write fallback:', err.message);
    }
  }

  async function deleteSpaceEntry(spaceId, entryId) {
    state.entriesMap[spaceId] = (state.entriesMap[spaceId] || []).filter(x => x.id !== entryId);
    saveSpaceLocalCache(spaceId);
    renderSplitView();

    if (!hasFirestore()) {
      showToast('Entry removed', 'success');
      return;
    }
    try {
      await db.collection('spaces').doc(spaceId).collection('entries').doc(entryId).delete();
      showToast('Entry removed', 'success');
    } catch (err) {
      showToast('Removed locally (cloud error: ' + err.message + ')', 'info');
    }
  }

  // --- Cloud Listeners ---
  function detachSpaceListeners() {
    if (state.pendingSpaceUnsub) { try { state.pendingSpaceUnsub(); } catch (e) {} state.pendingSpaceUnsub = null; }
    if (state.pendingEntriesUnsub) { try { state.pendingEntriesUnsub(); } catch (e) {} state.pendingEntriesUnsub = null; }
  }

  function subscribeToActiveSpace(spaceId) {
    detachSpaceListeners();
    if (!spaceId || !hasFirestore()) return;

    try {
      state.pendingSpaceUnsub = db.collection('spaces').doc(spaceId)
        .onSnapshot({ includeMetadataChanges: true }, snap => {
          state.hasPendingWrite = !!(snap.metadata && snap.metadata.hasPendingWrites);
          if (snap.exists) {
            state.spacesMap[spaceId] = { ...snap.data(), id: snap.id };
            saveSpaceLocalCache(spaceId);
            if (!getMyMemberId(spaceId) && state.showInvitePromptFor === spaceId) {
              state.showInvitePromptFor = null;
              renderSplitView();
              openIdentityPickerModal(spaceId);
              return;
            }
          }
          renderSplitView();
        }, err => console.warn('Space stream notice:', err.message));

      state.pendingEntriesUnsub = db.collection('spaces').doc(spaceId).collection('entries')
        .onSnapshot({ includeMetadataChanges: true }, snap => {
          state.hasPendingWrite = state.hasPendingWrite || !!(snap.metadata && snap.metadata.hasPendingWrites);
          const list = snap.docs
            .map(d => ({ ...d.data(), id: d.id }))
            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || String(b.date || '').localeCompare(String(a.date || '')));
          state.entriesMap[spaceId] = list;
          saveSpaceLocalCache(spaceId);
          renderSplitView();
        }, err => console.warn('Entries stream notice:', err.message));
    } catch (e) {}
  }

  function syncSignedInUserSpaces() {
    if (state.userSpacesUnsub) { try { state.userSpacesUnsub(); } catch (e) {} state.userSpacesUnsub = null; }
    const uid = getAuthUid();
    if (!uid || !hasFirestore()) {
      // Also refresh any locally saved joined spaces when offline/guest
      getJoinedIds().forEach(id => {
        if (!state.spacesMap[id] && hasFirestore()) {
          db.collection('spaces').doc(id).get().then(doc => {
            if (doc.exists) {
              state.spacesMap[id] = { ...doc.data(), id: doc.id };
              saveSpaceLocalCache(id);
              renderSplitView();
            }
          }).catch(() => {});
        }
      });
      return;
    }

    try {
      state.userSpacesUnsub = db.collection('spaces')
        .where('memberUids', 'array-contains', uid)
        .onSnapshot(snap => {
          snap.docs.forEach(doc => {
            state.spacesMap[doc.id] = { ...doc.data(), id: doc.id };
            addJoinedId(doc.id);
            saveSpaceLocalCache(doc.id);
          });
          renderSplitView();
        }, err => console.warn('User spaces query fallback:', err.message));
    } catch (e) {}
  }

  // --- Invite Deep-Link & Short Code Resolution ---
  async function joinSpaceByTokenOrCode(tokenOrCode) {
    const clean = String(tokenOrCode || '').trim();
    if (!clean) return { error: 'Enter an invite code or link' };

    // Extract ?space= or ?join= if user pasted a full URL
    let spaceId = null;
    let inviteCode = null;
    try {
      if (clean.includes('http') || clean.includes('?')) {
        const u = new URL(clean.startsWith('http') ? clean : 'https://pockettrack.app/' + clean);
        spaceId = u.searchParams.get('space');
        inviteCode = u.searchParams.get('join');
      }
    } catch (e) {}

    if (!spaceId && clean.startsWith('sp_')) spaceId = clean;
    if (!spaceId && !inviteCode) inviteCode = clean.toUpperCase();

    if (!hasFirestore()) {
      if (spaceId && state.spacesMap[spaceId]) {
        openSpaceDetail(spaceId, true);
        return { spaceId };
      }
      return { error: 'Cloud Firestore unavailable right now. Reconnect to join a shared link.' };
    }

    try {
      if (!spaceId && inviteCode) {
        const codeDoc = await db.collection('spaceInvites').doc(inviteCode).get();
        if (!codeDoc.exists) return { error: `Invite code "${inviteCode}" not found or expired.` };
        spaceId = codeDoc.data().spaceId;
      }
      if (!spaceId) return { error: 'Invalid group link or invite code.' };

      const spaceDoc = await db.collection('spaces').doc(spaceId).get();
      if (!spaceDoc.exists) return { error: 'This Split Group no longer exists.' };

      const data = { ...spaceDoc.data(), id: spaceDoc.id };
      state.spacesMap[spaceId] = data;
      addJoinedId(spaceId);
      saveSpaceLocalCache(spaceId);

      // Attach signed-in UID cleanly if missing
      const uid = getAuthUid();
      if (uid && (!Array.isArray(data.memberUids) || !data.memberUids.includes(uid))) {
        const nextUids = Array.isArray(data.memberUids) ? [...data.memberUids, uid] : [uid];
        data.memberUids = nextUids;
        await db.collection('spaces').doc(spaceId).update({ memberUids: nextUids }).catch(() => {});
      }

      openSpaceDetail(spaceId, !getMyMemberId(spaceId));
      return { spaceId };
    } catch (err) {
      return { error: 'Could not open group: ' + (err.message || 'Check connection') };
    }
  }

  function handleUrlInviteOnBoot() {
    try {
      const params = new URLSearchParams(window.location.search || '');
      const sp = params.get('space');
      const jc = params.get('join');
      if (!sp && !jc) return false;

      if (typeof window.setTab === 'function') window.setTab('ledger');
      if (typeof window.switchLedgerSubView === 'function') window.switchLedgerSubView('split');

      // Delay slightly until DOM + Firestore scripts finish loading
      setTimeout(() => {
        joinSpaceByTokenOrCode(sp || jc).then(res => {
          if (res && res.error) showToast(res.error, 'error');
        });
      }, 250);
      return true;
    } catch (e) { return false; }
  }

  // --- Optional Sync to Personal Wallet & Passbook ---
  async function syncEntryToPersonalWallet({ spaceId, splitEntryId, type, amountRupees, title, walletId }) {
    const synced = getWalletSyncedMap(spaceId);
    if (synced[splitEntryId]) {
      showToast('Already synced to your personal wallet', 'info');
      return;
    }

    const payload = {
      type: type, // 'expense' | 'income'
      cat: type === 'income' ? 'income' : 'friends',
      label: title,
      note: title,
      tag: '#SplitGroup',
      amt: Math.round(Number(amountRupees) * 100) / 100,
      walletId: walletId || 'bank',
      date: currentDateStr(),
      allowDuplicate: true
    };

    try {
      if (getAuthUid() && hasFirestore()) {
        const ref = await db.collection('users').doc(getAuthUid()).collection('entries').add(payload);
        markWalletSynced(spaceId, splitEntryId, ref.id);
      } else {
        // Guest Sandbox Mode fallback
        const guestEntry = { ...payload, _id: 'g_' + Date.now() };
        const list = (typeof window.entries !== 'undefined' && Array.isArray(window.entries)) ? window.entries : [];
        list.unshift(guestEntry);
        window.entries = list;
        if (typeof entries !== 'undefined') entries = list;
        try { localStorage.setItem('pockettrack_entries', JSON.stringify(list)); } catch (e) {}
        markWalletSynced(spaceId, splitEntryId, guestEntry._id);
        if (typeof window.renderEntries === 'function') window.renderEntries();
        if (typeof window.updateHeaderStats === 'function') window.updateHeaderStats();
        if (typeof window.renderHomeSnapshot === 'function') window.renderHomeSnapshot();
      }
      if (typeof window.renderWalletSwitcher === 'function') window.renderWalletSwitcher();
      showToast('Synced to your Personal Wallet', 'success');
    } catch (err) {
      showToast('Personal wallet sync failed: ' + err.message, 'error');
    }
  }

  function renderWalletOptionsHtml(selectedId) {
    const wallets = (typeof window.userWallets !== 'undefined' && window.userWallets.length)
      ? window.userWallets
      : [
          { id: 'bank', name: 'Bank / UPI' },
          { id: 'cash', name: 'Cash' },
          { id: 'card', name: 'Credit Card' }
        ];
    return wallets.map(w =>
      `<option value="${esc(w.id)}" ${w.id === selectedId ? 'selected' : ''}>${esc(w.name)}</option>`
    ).join('');
  }

  // --- Core Navigation & View Switching ---
  function openSpaceDetail(spaceId, promptIdentity) {
    state.activeSpaceId = spaceId;
    if (promptIdentity) state.showInvitePromptFor = spaceId;
    subscribeToActiveSpace(spaceId);
    renderSplitView();
    if (promptIdentity && state.spacesMap[spaceId] && !getMyMemberId(spaceId)) {
      state.showInvitePromptFor = null;
      openIdentityPickerModal(spaceId);
    }
  }

  function backToSpacesList() {
    detachSpaceListeners();
    state.activeSpaceId = null;
    renderSplitView();
  }

  // --- Modal Helper ---
  function openSheet(html) {
    closeSheet();
    const bd = document.createElement('div');
    bd.id = 'pt-sg-modal-backdrop';
    bd.className = 'pt-sg-backdrop';
    bd.innerHTML = `<div class="pt-sg-sheet">${html}</div>`;
    bd.addEventListener('click', e => {
      if (e.target === bd) closeSheet();
    });
    document.body.appendChild(bd);
    return bd;
  }

  function closeSheet() {
    const existing = document.getElementById('pt-sg-modal-backdrop');
    if (existing) existing.remove();
  }

  // --- Render Entry Point ---
  function renderSplitView() {
    injectStyles();
    const container = document.getElementById('ledger-split-subview');
    if (!container) return;

    if (state.activeSpaceId && state.spacesMap[state.activeSpaceId]) {
      renderSpaceDetail(container, state.spacesMap[state.activeSpaceId]);
    } else {
      state.activeSpaceId = null;
      renderSpacesList(container);
    }
  }

  // --- View 1: Group List ---
  function renderSpacesList(container) {
    const spaces = Object.values(state.spacesMap)
      .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));

    const listHtml = spaces.length ? spaces.map(sp => {
      const entries = state.entriesMap[sp.id] || [];
      const balState = window.SplitEngine.computeSpaceBalances(sp.members || [], entries);
      const myId = getMyMemberId(sp.id);
      const myBal = myId && balState.balancesByMember[myId] ? balState.balancesByMember[myId].netPaise : null;

      let myStatusHtml = `<span class="pt-sg-neutral pt-sg-num" style="font-size:12px;font-weight:700;">Total ${window.SplitEngine.formatINR(balState.totalSpendPaise)}</span>`;
      if (myBal !== null) {
        if (myBal > 1) {
          myStatusHtml = `<span class="pt-sg-pos pt-sg-num" style="font-size:13px;font-weight:800;">+${window.SplitEngine.formatINR(myBal)}</span><div style="font-size:9.5px;color:#34d399;">Gets back</div>`;
        } else if (myBal < -1) {
          myStatusHtml = `<span class="pt-sg-neg pt-sg-num" style="font-size:13px;font-weight:800;">${window.SplitEngine.formatINR(myBal)}</span><div style="font-size:9.5px;color:#f87171;">You owe</div>`;
        } else {
          myStatusHtml = `<span class="pt-sg-pos" style="font-size:11.5px;font-weight:700;">Settled</span>`;
        }
      }

      const initials = (sp.name || 'G').slice(0, 2);
      return `
        <div class="pt-sg-group-item" onclick="PocketSplit.openSpace('${esc(sp.id)}')">
          <div style="display:flex;align-items:center;gap:11px;min-width:0;">
            <div class="pt-sg-avatar">${esc(initials)}</div>
            <div style="min-width:0;">
              <div style="font-size:14px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(sp.name)}</div>
              <div style="font-size:11px;color:#94a3b8;">${(sp.members || []).length} members · Code <span class="pt-sg-num">${esc(sp.inviteCode)}</span></div>
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">${myStatusHtml}</div>
        </div>
      `;
    }).join('') : `
      <div style="text-align:center;padding:24px 12px;">
        <div style="width:44px;height:44px;border-radius:14px;background:rgba(139,92,246,0.16);border:1px solid rgba(167,139,250,0.3);color:#c4b5fd;display:grid;place-items:center;margin:0 auto 10px;">
          ${SVG.users}
        </div>
        <div style="font-size:14px;font-weight:800;color:#fff;margin-bottom:4px;">No Split Groups Yet</div>
        <p style="font-size:12px;color:#94a3b8;margin:0 0 14px;line-height:1.45;">
          Create a group for trips, flatmates, or family dinners — divide equal, exact or % bills and share a live link with no sign-in needed.
        </p>
        <button class="pt-sg-btn pt-sg-btn-primary" onclick="PocketSplit.openNewSpaceModal()">
          ${SVG.plus} <span>Create First Split Group</span>
        </button>
      </div>
    `;

    container.innerHTML = `
      <div class="pt-sg-root">
        <div class="pt-sg-card">
          <div class="pt-sg-header-row" style="margin-bottom:12px;">
            <div>
              <h3 class="pt-sg-title">Split Groups</h3>
              <p class="pt-sg-sub">Divide &amp; share live bills with friends and family</p>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="pt-sg-btn pt-sg-btn-sm" onclick="PocketSplit.openJoinModal()">Join Code</button>
              <button class="pt-sg-btn pt-sg-btn-primary pt-sg-btn-sm" onclick="PocketSplit.openNewSpaceModal()">
                ${SVG.plus} <span>New Group</span>
              </button>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${listHtml}
          </div>
        </div>
      </div>
    `;
  }

  // --- View 2: Group Detail ---
  function renderSpaceDetail(container, space) {
    const entries = state.entriesMap[space.id] || [];
    const balState = window.SplitEngine.computeSpaceBalances(space.members || [], entries);
    const transfers = window.SplitEngine.simplifyDebts(space.members || [], balState.balancesByMember);
    const rawObligations = window.SplitEngine.computeRawObligations(space.members || [], entries);
    const myId = getMyMemberId(space.id);
    const myMember = (space.members || []).find(m => m.id === myId);
    const myBal = myId && balState.balancesByMember[myId] ? balState.balancesByMember[myId] : null;
    const isCreator = !!(space.creatorUid && space.creatorUid === getAuthUid());

    // Sync pill
    const syncBadge = state.hasPendingWrite
      ? `<span class="pt-sg-badge pt-sg-badge-pending">Pending Sync</span>`
      : `<span class="pt-sg-badge pt-sg-badge-sync">Live Sync</span>`;

    // User Net Box
    let mySummaryHtml = '';
    if (myBal) {
      const cls = myBal.netPaise > 1 ? 'pt-sg-pos' : (myBal.netPaise < -1 ? 'pt-sg-neg' : 'pt-sg-pos');
      const netLabel = myBal.netPaise > 1 ? 'You Get Back' : (myBal.netPaise < -1 ? 'You Owe' : 'All Settled');
      const netText = myBal.netPaise > 1
        ? '+' + window.SplitEngine.formatINR(myBal.netPaise)
        : (myBal.netPaise < -1 ? window.SplitEngine.formatINR(myBal.netPaise) : window.SplitEngine.formatINR(0));
      mySummaryHtml = `
        <div class="pt-sg-row" style="margin-top:10px;background:rgba(0,0,0,0.4);">
          <div>
            <div style="font-size:12px;font-weight:700;color:#fff;">Viewing as ${esc(myMember ? myMember.name : 'Member')} <button onclick="PocketSplit.openIdentityPicker('${esc(space.id)}')" style="background:none;border:none;color:#a5b4fc;font-size:10.5px;text-decoration:underline;cursor:pointer;margin-left:4px;">Switch</button></div>
            <div style="font-size:10.5px;color:#94a3b8;" class="pt-sg-num">Paid ${window.SplitEngine.formatINR(myBal.paidPaise)} · Share ${window.SplitEngine.formatINR(myBal.sharePaise)}</div>
          </div>
          <div style="text-align:right;">
            <div class="${cls} pt-sg-num" style="font-size:15px;font-weight:800;">${netText}</div>
            <div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">${netLabel}</div>
          </div>
        </div>
      `;
    } else {
      mySummaryHtml = `
        <div class="pt-sg-row" style="margin-top:10px;background:rgba(139,92,246,0.14);border-color:rgba(167,139,250,0.35);">
          <div style="font-size:12px;color:#e2e8f0;">Select who you are in this group to see personal balances</div>
          <button class="pt-sg-btn pt-sg-btn-primary pt-sg-btn-sm" onclick="PocketSplit.openIdentityPicker('${esc(space.id)}')">Pick Name</button>
        </div>
      `;
    }

    // Settlement Transfers List
    const rowsToShow = state.simplifyOn ? transfers : rawObligations;
    let transfersHtml = '';
    if (rowsToShow.length === 0) {
      transfersHtml = `
        <div style="padding:14px;text-align:center;border-radius:14px;background:rgba(52,211,153,0.1);border:1px solid rgba(52,211,153,0.28);color:#6ee7b7;font-size:12.5px;font-weight:700;">
          All group balances are 100% settled!
        </div>
      `;
    } else {
      transfersHtml = rowsToShow.map((t, idx) => `
        <div class="pt-sg-row">
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:5px;font-size:12.5px;font-weight:700;color:#fff;flex-wrap:wrap;">
              <span>${esc(t.fromName)}</span>
              <span style="color:#e2b774;display:inline-flex;">${SVG.arrowRight}</span>
              <span style="color:#34d399;">${esc(t.toName)}</span>
            </div>
            <div style="font-size:11px;color:#94a3b8;" class="pt-sg-num">
              ${window.SplitEngine.formatINR(t.amountPaise)}${t.title ? ' · ' + esc(t.title) : ''}
            </div>
          </div>
          <button class="pt-sg-btn pt-sg-btn-gold pt-sg-btn-sm" onclick="PocketSplit.openSettlement('${esc(space.id)}', '${esc(t.fromMemberId)}', '${esc(t.toMemberId)}', ${t.amountPaise}, ${idx})">
            ${SVG.qr} <span>Pay UPI</span>
          </button>
        </div>
      `).join('');
    }

    // Member Balances
    const membersHtml = balState.balancesList.map(b => {
      const cls = b.netPaise > 1 ? 'pt-sg-pos' : (b.netPaise < -1 ? 'pt-sg-neg' : 'pt-sg-neutral');
      const netStr = b.netPaise > 1
        ? '+' + window.SplitEngine.formatINR(b.netPaise)
        : (b.netPaise < -1 ? window.SplitEngine.formatINR(b.netPaise) : 'Settled');
      const subLabel = b.vpa ? esc(b.vpa) : 'No UPI ID saved';
      return `
        <div class="pt-sg-row">
          <div style="display:flex;align-items:center;gap:9px;min-width:0;">
            <div class="pt-sg-avatar" style="width:30px;height:30px;font-size:11px;">${esc((b.name || '?').slice(0, 2))}</div>
            <div style="min-width:0;">
              <div style="font-size:12.5px;font-weight:700;color:#fff;">
                ${esc(b.name)}${b.memberId === myId ? ' <span style="font-size:10px;color:#a5b4fc;">(You)</span>' : ''}
              </div>
              <div style="font-size:10px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${subLabel} · <button onclick="PocketSplit.openEditMemberVpa('${esc(space.id)}', '${esc(b.memberId)}')" style="background:none;border:none;color:#f3d199;font-size:10px;cursor:pointer;padding:0;">${b.vpa ? 'Edit UPI' : '+ Add UPI'}</button>
              </div>
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div class="${cls} pt-sg-num" style="font-size:12.5px;font-weight:800;">${netStr}</div>
            <div style="font-size:9.5px;color:#94a3b8;" class="pt-sg-num">Paid ${window.SplitEngine.formatINR(b.paidPaise)}</div>
          </div>
        </div>
      `;
    }).join('');

    // Activity Feed
    const byId = {};
    (space.members || []).forEach(m => { byId[m.id] = m; });
    const feedHtml = entries.length ? entries.map(e => {
      if (e.type === 'settlement') {
        const fromName = (byId[e.fromMemberId] || {}).name || 'Member';
        const toName = (byId[e.toMemberId] || {}).name || 'Member';
        return `
          <div class="pt-sg-row">
            <div style="min-width:0;">
              <div style="font-size:12.5px;font-weight:700;color:#6ee7b7;">Settlement: ${esc(fromName)} to ${esc(toName)}</div>
              <div style="font-size:10.5px;color:#94a3b8;">${esc((e.method || 'upi').toUpperCase())} · ${esc(e.date)}${e.note ? ' · ' + esc(e.note) : ''}</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
              <span class="pt-sg-pos pt-sg-num" style="font-size:13px;font-weight:800;">${window.SplitEngine.formatINR(e.amountPaise)}</span>
              <button class="pt-sg-btn pt-sg-btn-icon" title="Delete settlement" onclick="PocketSplit.deleteEntry('${esc(space.id)}', '${esc(e.id)}')">${SVG.trash}</button>
            </div>
          </div>
        `;
      }

      const payerName = (byId[e.paidByMemberId] || {}).name || 'Member';
      const modeLabel = e.splitMode === 'exact' ? 'Exact' : (e.splitMode === 'percent' ? '%' : 'Equal');
      return `
        <div class="pt-sg-row">
          <div style="min-width:0;">
            <div style="font-size:12.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(e.title)}</div>
            <div style="font-size:10.5px;color:#94a3b8;">Paid by <strong style="color:#cbd5e1;">${esc(payerName)}</strong> · ${modeLabel} (${(e.splits || []).length} ways) · ${esc(e.date)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            <span class="pt-sg-num" style="font-size:13px;font-weight:800;color:#fff;">${window.SplitEngine.formatINR(e.amountPaise)}</span>
            <button class="pt-sg-btn pt-sg-btn-icon" title="Edit bill" onclick="PocketSplit.openBillModal('${esc(space.id)}', '${esc(e.id)}')">${SVG.edit}</button>
            <button class="pt-sg-btn pt-sg-btn-icon" title="Delete bill" onclick="PocketSplit.deleteEntry('${esc(space.id)}', '${esc(e.id)}')">${SVG.trash}</button>
          </div>
        </div>
      `;
    }).join('') : `<div style="text-align:center;font-size:12px;color:#94a3b8;padding:16px 0;">No bills recorded yet. Tap "Add Bill" below to start dividing.</div>`;

    container.innerHTML = `
      <div class="pt-sg-root">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <button class="pt-sg-btn pt-sg-btn-sm" onclick="PocketSplit.backToList()">
            ${SVG.back} <span>All Groups</span>
          </button>
          <div style="display:flex;gap:6px;align-items:center;">
            ${syncBadge}
            <button class="pt-sg-btn pt-sg-btn-icon" title="Share Invite Link" onclick="PocketSplit.openShareModal('${esc(space.id)}')">${SVG.share}</button>
            <button class="pt-sg-btn pt-sg-btn-icon" title="Group Settings" onclick="PocketSplit.openSettingsModal('${esc(space.id)}', ${isCreator})">${SVG.settings}</button>
          </div>
        </div>

        <!-- Group Overview Card -->
        <div class="pt-sg-card">
          <div class="pt-sg-header-row">
            <div>
              <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.5px;" class="pt-sg-num">${(space.members || []).length} Members · Code ${esc(space.inviteCode)}</div>
              <h3 class="pt-sg-title" style="font-size:18px;margin-top:2px;">${esc(space.name)}</h3>
            </div>
            <div style="text-align:right;">
              <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Pool Spend</div>
              <div class="pt-sg-num" style="font-size:17px;font-weight:800;color:#fff;">${window.SplitEngine.formatINR(balState.totalSpendPaise)}</div>
            </div>
          </div>

          ${mySummaryHtml}

          <div style="display:grid;grid-template-columns:1.3fr 1fr;gap:8px;margin-top:12px;">
            <button class="pt-sg-btn pt-sg-btn-primary" onclick="PocketSplit.openBillModal('${esc(space.id)}')">
              ${SVG.plus} <span>Add Bill</span>
            </button>
            <button class="pt-sg-btn pt-sg-btn-gold" onclick="PocketSplit.openShareModal('${esc(space.id)}')">
              ${SVG.share} <span>Invite / Share</span>
            </button>
          </div>
        </div>

        <!-- Smart Debt Minimization Card -->
        <div class="pt-sg-card pt-sg-card-gold">
          <div class="pt-sg-header-row" style="margin-bottom:8px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span style="color:#f3d199;display:inline-flex;">${SVG.bolt}</span>
              <strong style="font-size:13.5px;color:#fff;">Smart Debt Minimization</strong>
            </div>
            <button class="pt-sg-btn pt-sg-btn-sm ${state.simplifyOn ? 'pt-sg-btn-gold' : ''}" onclick="PocketSplit.toggleSimplify()">
              ${state.simplifyOn ? 'Simplified (' + transfers.length + ')' : 'Raw (' + rawObligations.length + ')'}
            </button>
          </div>
          <p style="font-size:11px;color:#cbd5e1;margin:0 0 10px;line-height:1.4;">
            ${state.simplifyOn
              ? `Minimized ${rawObligations.length} bill obligations into ${transfers.length} direct UPI transfer${transfers.length === 1 ? '' : 's'}.`
              : `Showing every individual bill share before net simplification.`}
          </p>
          <div style="display:flex;flex-direction:column;gap:7px;">
            ${transfersHtml}
          </div>
        </div>

        <!-- Members & UPI Card -->
        <div class="pt-sg-card">
          <div class="pt-sg-header-row" style="margin-bottom:10px;">
            <strong style="font-size:13px;color:#fff;">Members &amp; Balances</strong>
            <button class="pt-sg-btn pt-sg-btn-sm" onclick="PocketSplit.openAddMemberModal('${esc(space.id)}')">
              ${SVG.plus} <span>Add Person</span>
            </button>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${membersHtml}
          </div>
        </div>

        <!-- Group Bills & Settlements Feed -->
        <div class="pt-sg-card">
          <div class="pt-sg-header-row" style="margin-bottom:10px;">
            <strong style="font-size:13px;color:#fff;">Group Activity (${entries.length})</strong>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${feedHtml}
          </div>
        </div>
      </div>
    `;
  }

  // --- Modal 1: Create New Group ---
  function openNewSpaceModal() {
    const ledgerContacts = (typeof window.ledgerPeople !== 'undefined' && Array.isArray(window.ledgerPeople))
      ? window.ledgerPeople : [];
    const defaultName = (typeof currentUser !== 'undefined' && currentUser && currentUser.displayName)
      ? currentUser.displayName.split(' ')[0] : 'Me';
    const savedVpa = (typeof window.getUserUpiId === 'function') ? window.getUserUpiId() : '';

    const contactChips = ledgerContacts.length ? `
      <div style="margin-bottom:10px;">
        <div style="font-size:10.5px;color:#94a3b8;margin-bottom:5px;">Quick-add from Person Ledgers:</div>
        <div class="pt-sg-chip-grid">
          ${ledgerContacts.map(c => `<button type="button" class="pt-sg-chip" data-name="${esc(c.name)}" onclick="PocketSplit._appendMemberInput(this.dataset.name)">+ ${esc(c.name)}</button>`).join('')}
        </div>
      </div>
    ` : '';

    openSheet(`
      <div class="pt-sg-header-row" style="margin-bottom:14px;">
        <h3 class="pt-sg-title">Create Split Group</h3>
        <button class="pt-sg-btn pt-sg-btn-icon" onclick="PocketSplit.closeSheet()">${SVG.close}</button>
      </div>
      <div class="pt-sg-root" style="gap:10px;">
        <div class="pt-sg-field">
          <label>Group Name</label>
          <input id="sg-new-name" class="pt-sg-input" placeholder="e.g. Goa Trip, Flat 302, Family Dinner" maxlength="50"/>
        </div>
        <div class="pt-sg-field">
          <label>Your Display Name</label>
          <input id="sg-creator-name" class="pt-sg-input" value="${esc(defaultName)}" maxlength="24"/>
        </div>
        <div class="pt-sg-field">
          <label>Your UPI ID (Optional)</label>
          <input id="sg-creator-vpa" class="pt-sg-input" value="${esc(savedVpa)}" placeholder="e.g. name@okhdfcbank"/>
        </div>
        ${contactChips}
        <div class="pt-sg-field">
          <label>Other Friends / Family (comma-separated)</label>
          <input id="sg-new-members" class="pt-sg-input" placeholder="e.g. Aman, Priya, Rohan"/>
        </div>
        <button class="pt-sg-btn pt-sg-btn-primary" style="width:100%;margin-top:4px;padding:12px;" onclick="PocketSplit.submitNewSpace()">
          Create Group &amp; Get Invite Link
        </button>
      </div>
    `);
    setTimeout(() => document.getElementById('sg-new-name')?.focus(), 50);
  }

  function _appendMemberInput(name) {
    const el = document.getElementById('sg-new-members');
    if (!el) return;
    const parts = el.value.split(',').map(x => x.trim()).filter(Boolean);
    if (!parts.includes(name)) parts.push(name);
    el.value = parts.join(', ');
  }

  async function submitNewSpace() {
    const name = document.getElementById('sg-new-name')?.value.trim();
    const myName = (document.getElementById('sg-creator-name')?.value.trim() || 'Me').slice(0, 24);
    const myVpa = (document.getElementById('sg-creator-vpa')?.value.trim() || '');
    const othersRaw = document.getElementById('sg-new-members')?.value || '';

    if (!name) { showToast('Enter a group name', 'error'); return; }
    if (myVpa && !window.SplitEngine.isValidVpa(myVpa)) {
      showToast('Enter a valid UPI ID (e.g. name@bank) or leave blank', 'error'); return;
    }

    const uid = getAuthUid();
    const creatorMemberId = 'm_' + randomHex(4);
    const members = [{
      id: creatorMemberId,
      name: myName,
      vpa: myVpa,
      uid: uid,
      isVirtual: !uid
    }];

    othersRaw.split(',').map(s => s.trim()).filter(Boolean).forEach(friendName => {
      if (friendName.toLowerCase() !== myName.toLowerCase() && members.length < 50) {
        members.push({
          id: 'm_' + randomHex(4),
          name: friendName.slice(0, 24),
          vpa: '',
          uid: null,
          isVirtual: true
        });
      }
    });

    const spaceId = generateSpaceId();
    const inviteCode = generateInviteCode();

    const spaceDoc = {
      id: spaceId,
      name: name.slice(0, 60),
      inviteCode,
      inviteActive: true,
      creatorUid: uid || null,
      memberUids: uid ? [uid] : [],
      members,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    setMyMemberId(spaceId, creatorMemberId);
    if (myVpa && typeof window.setUserUpiId === 'function' && !window.getUserUpiId()) {
      window.setUserUpiId(myVpa);
    }

    await persistSpaceDoc(spaceDoc);
    if (hasFirestore()) {
      db.collection('spaceInvites').doc(inviteCode).set({
        spaceId,
        inviteActive: true
      }).catch(e => console.warn('Invite index write notice:', e.message));
    }

    closeSheet();
    openSpaceDetail(spaceId, false);
    showToast(`Created "${spaceDoc.name}"`, 'success');
  }

  // --- Modal 2: Join via Code or URL ---
  function openJoinModal() {
    openSheet(`
      <div class="pt-sg-header-row" style="margin-bottom:14px;">
        <h3 class="pt-sg-title">Join Shared Group</h3>
        <button class="pt-sg-btn pt-sg-btn-icon" onclick="PocketSplit.closeSheet()">${SVG.close}</button>
      </div>
      <div class="pt-sg-root" style="gap:12px;">
        <p style="font-size:12px;color:#94a3b8;margin:0;line-height:1.45;">
          Paste the invite link or short code (e.g. PT-8492A1) shared by your friend or family member. No sign-in required.
        </p>
        <div class="pt-sg-field">
          <label>Invite Code or Link</label>
          <input id="sg-join-input" class="pt-sg-input" placeholder="PT-XXXXXX or https://..."/>
        </div>
        <button class="pt-sg-btn pt-sg-btn-primary" style="width:100%;padding:12px;" onclick="PocketSplit.submitJoinCode()">
          Open Split Group
        </button>
      </div>
    `);
    setTimeout(() => document.getElementById('sg-join-input')?.focus(), 50);
  }

  async function submitJoinCode() {
    const val = document.getElementById('sg-join-input')?.value.trim();
    const res = await joinSpaceByTokenOrCode(val);
    if (res.error) { showToast(res.error, 'error'); return; }
    closeSheet();
  }

  // --- Modal 3: 1-Tap "Who are you?" Picker ---
  function openIdentityPickerModal(spaceId) {
    const space = state.spacesMap[spaceId];
    if (!space) return;
    const currentId = getMyMemberId(spaceId);

    const choices = (space.members || []).map(m => `
      <button class="pt-sg-row" style="width:100%;cursor:pointer;text-align:left;${m.id === currentId ? 'border-color:rgba(52,211,153,0.6);background:rgba(52,211,153,0.12);' : ''}" onclick="PocketSplit._pickIdentity('${esc(spaceId)}', '${esc(m.id)}')">
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="pt-sg-avatar" style="width:30px;height:30px;font-size:11px;">${esc(m.name.slice(0, 2))}</div>
          <div>
            <div style="font-size:13px;font-weight:700;color:#fff;">${esc(m.name)}</div>
            <div style="font-size:10px;color:#94a3b8;">${m.vpa ? esc(m.vpa) : 'Tap to view group as ' + esc(m.name)}</div>
          </div>
        </div>
        ${m.id === currentId ? '<span class="pt-sg-pos" style="font-size:11px;font-weight:700;">Selected</span>' : ''}
      </button>
    `).join('');

    openSheet(`
      <div class="pt-sg-header-row" style="margin-bottom:10px;">
        <h3 class="pt-sg-title">Who are you in ${esc(space.name)}?</h3>
        <button class="pt-sg-btn pt-sg-btn-icon" onclick="PocketSplit.closeSheet()">${SVG.close}</button>
      </div>
      <p style="font-size:12px;color:#94a3b8;margin:0 0 12px;">Tap your name so balances ("You owe / You get back") match you, or join as a new member.</p>
      <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:14px;">
        ${choices}
      </div>
      <div style="padding-top:12px;border-top:1px solid rgba(255,255,255,0.1);">
        <div style="font-size:11px;font-weight:700;color:#a5b4fc;margin-bottom:8px;">NOT IN THIS LIST? ADD YOURSELF:</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
          <input id="sg-self-name" class="pt-sg-input" placeholder="Your name"/>
          <input id="sg-self-vpa" class="pt-sg-input" placeholder="UPI ID (optional)"/>
        </div>
        <button class="pt-sg-btn pt-sg-btn-primary" style="width:100%;" onclick="PocketSplit._joinAsNewSelf('${esc(spaceId)}')">
          Join Group as New Member
        </button>
      </div>
    `);
  }

  function _pickIdentity(spaceId, memberId) {
    setMyMemberId(spaceId, memberId);
    closeSheet();
    renderSplitView();
  }

  async function _joinAsNewSelf(spaceId) {
    const space = state.spacesMap[spaceId];
    if (!space) return;
    const name = (document.getElementById('sg-self-name')?.value || '').trim().slice(0, 24);
    const vpa = (document.getElementById('sg-self-vpa')?.value || '').trim();
    if (!name) { showToast('Enter your name', 'error'); return; }
    if (vpa && !window.SplitEngine.isValidVpa(vpa)) { showToast('Invalid UPI ID format', 'error'); return; }

    const newMem = {
      id: 'm_' + randomHex(4),
      name,
      vpa,
      uid: getAuthUid(),
      isVirtual: !getAuthUid()
    };
    const nextMembers = [...(space.members || []), newMem];
    const uid = getAuthUid();
    const nextUids = Array.isArray(space.memberUids) ? [...space.memberUids] : [];
    if (uid && !nextUids.includes(uid)) nextUids.push(uid);

    const updated = { ...space, members: nextMembers, memberUids: nextUids };
    setMyMemberId(spaceId, newMem.id);
    await persistSpaceDoc(updated);
    closeSheet();
    renderSplitView();
    showToast(`Joined as ${name}`, 'success');
  }

  // --- Modal 4: Add Virtual/App Member or Edit Member VPA ---
  function openAddMemberModal(spaceId) {
    openSheet(`
      <div class="pt-sg-header-row" style="margin-bottom:14px;">
        <h3 class="pt-sg-title">Add Friend / Family Member</h3>
        <button class="pt-sg-btn pt-sg-btn-icon" onclick="PocketSplit.closeSheet()">${SVG.close}</button>
      </div>
      <div class="pt-sg-root" style="gap:10px;">
        <div class="pt-sg-field">
          <label>Name</label>
          <input id="sg-addm-name" class="pt-sg-input" placeholder="e.g. Mom, Kabir"/>
        </div>
        <div class="pt-sg-field">
          <label>UPI ID (Optional, for QR payouts)</label>
          <input id="sg-addm-vpa" class="pt-sg-input" placeholder="e.g. kabir@ybl"/>
        </div>
        <button class="pt-sg-btn pt-sg-btn-primary" style="width:100%;" onclick="PocketSplit.submitAddMember('${esc(spaceId)}')">Add Member</button>
      </div>
    `);
    setTimeout(() => document.getElementById('sg-addm-name')?.focus(), 50);
  }

  async function submitAddMember(spaceId) {
    const space = state.spacesMap[spaceId];
    if (!space) return;
    const name = (document.getElementById('sg-addm-name')?.value || '').trim().slice(0, 24);
    const vpa = (document.getElementById('sg-addm-vpa')?.value || '').trim();
    if (!name) { showToast('Enter a name', 'error'); return; }
    if (vpa && !window.SplitEngine.isValidVpa(vpa)) { showToast('Invalid UPI ID format', 'error'); return; }
    if ((space.members || []).some(m => m.name.toLowerCase() === name.toLowerCase())) {
      showToast('Member with that name already exists', 'error'); return;
    }

    const updated = {
      ...space,
      members: [...(space.members || []), { id: 'm_' + randomHex(4), name, vpa, uid: null, isVirtual: true }]
    };
    await persistSpaceDoc(updated);
    closeSheet();
    renderSplitView();
    showToast(`${name} added`, 'success');
  }

  function openEditMemberVpa(spaceId, memberId) {
    const space = state.spacesMap[spaceId];
    const member = space && (space.members || []).find(m => m.id === memberId);
    if (!member) return;

    openSheet(`
      <div class="pt-sg-header-row" style="margin-bottom:14px;">
        <h3 class="pt-sg-title">${esc(member.name)}'s UPI ID</h3>
        <button class="pt-sg-btn pt-sg-btn-icon" onclick="PocketSplit.closeSheet()">${SVG.close}</button>
      </div>
      <div class="pt-sg-root" style="gap:10px;">
        <p style="font-size:12px;color:#94a3b8;margin:0;">Save their UPI ID so anyone settling up can scan a valid QR code offline or open GPay / PhonePe.</p>
        <div class="pt-sg-field">
          <label>UPI VPA</label>
          <input id="sg-vpa-edit-input" class="pt-sg-input" value="${esc(member.vpa || '')}" placeholder="e.g. name@okhdfcbank"/>
        </div>
        <button class="pt-sg-btn pt-sg-btn-primary" style="width:100%;" onclick="PocketSplit.saveMemberVpa('${esc(spaceId)}', '${esc(memberId)}')">Save UPI ID</button>
      </div>
    `);
    setTimeout(() => document.getElementById('sg-vpa-edit-input')?.focus(), 50);
  }

  async function saveMemberVpa(spaceId, memberId) {
    const space = state.spacesMap[spaceId];
    if (!space) return;
    const vpa = (document.getElementById('sg-vpa-edit-input')?.value || '').trim();
    if (vpa && !window.SplitEngine.isValidVpa(vpa)) {
      showToast('Enter a valid UPI ID (e.g. name@okaxis) or leave empty', 'error'); return;
    }
    const members = (space.members || []).map(m => m.id === memberId ? { ...m, vpa } : m);
    await persistSpaceDoc({ ...space, members });
    closeSheet();
    renderSplitView();
    showToast('UPI ID updated', 'success');
  }

  // --- Modal 5: Add / Edit Group Bill (Equal | Exact | %) + Optional Wallet Sync ---
  const billDraft = {
    spaceId: null,
    editId: null,
    splitMode: 'equal',
    selectedIds: [],
    exactMap: {},   // memberId -> rupees string
    percentMap: {}  // memberId -> percent string
  };

  function openBillModal(spaceId, editEntryId) {
    const space = state.spacesMap[spaceId];
    if (!space || !(space.members || []).length) return;

    const existing = editEntryId
      ? (state.entriesMap[spaceId] || []).find(e => e.id === editEntryId && e.type === 'expense')
      : null;

    const allIds = space.members.map(m => m.id);
    billDraft.spaceId = spaceId;
    billDraft.editId = existing ? existing.id : null;
    billDraft.splitMode = existing ? (existing.splitMode || 'equal') : 'equal';
    billDraft.selectedIds = existing && Array.isArray(existing.splits)
      ? existing.splits.map(s => s.memberId) : [...allIds];
    billDraft.exactMap = {};
    billDraft.percentMap = {};

    if (existing && Array.isArray(existing.splits)) {
      existing.splits.forEach(s => {
        billDraft.exactMap[s.memberId] = String(window.SplitEngine.fromPaise(s.amountPaise));
        billDraft.percentMap[s.memberId] = String(s.percent || 0);
      });
    } else {
      const equalPct = (100 / allIds.length).toFixed(2);
      allIds.forEach(id => { billDraft.percentMap[id] = equalPct; });
    }

    const myId = getMyMemberId(spaceId);
    const defaultPayer = existing ? existing.paidByMemberId : (myId || allIds[0]);
    const payerOpts = space.members.map(m =>
      `<option value="${esc(m.id)}" ${m.id === defaultPayer ? 'selected' : ''}>${esc(m.name)}</option>`
    ).join('');

    const defaultWallet = (typeof window.activeWalletId !== 'undefined' && window.activeWalletId !== 'all')
      ? window.activeWalletId : 'bank';

    openSheet(`
      <div class="pt-sg-header-row" style="margin-bottom:12px;">
        <h3 class="pt-sg-title">${existing ? 'Edit Group Bill' : 'Add Group Bill'}</h3>
        <button class="pt-sg-btn pt-sg-btn-icon" onclick="PocketSplit.closeSheet()">${SVG.close}</button>
      </div>

      <div class="pt-sg-root" style="gap:10px;">
        <div class="pt-sg-field">
          <label>Description</label>
          <input id="sg-bill-title" class="pt-sg-input" value="${esc(existing ? existing.title : '')}" placeholder="e.g. Dinner, Cab, Groceries" maxlength="80"/>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div class="pt-sg-field">
            <label>Amount (INR)</label>
            <input id="sg-bill-amt" type="number" step="0.01" min="0.01" inputmode="decimal" class="pt-sg-input pt-sg-num" value="${existing ? window.SplitEngine.fromPaise(existing.amountPaise) : ''}" placeholder="0" oninput="PocketSplit._refreshBillSplitUI()"/>
          </div>
          <div class="pt-sg-field">
            <label>Paid By</label>
            <select id="sg-bill-payer" class="pt-sg-select">${payerOpts}</select>
          </div>
        </div>

        <div class="pt-sg-field">
          <label>Date</label>
          <input id="sg-bill-date" type="date" class="pt-sg-input" value="${esc(existing ? existing.date : currentDateStr())}"/>
        </div>

        <div>
          <label style="display:block;font-size:11px;font-weight:700;color:#a5b4fc;text-transform:uppercase;margin-bottom:6px;">Split Mode</label>
          <div class="pt-sg-seg">
            <button type="button" id="sg-mode-equal" class="${billDraft.splitMode === 'equal' ? 'active' : ''}" onclick="PocketSplit._setBillMode('equal')">Equal</button>
            <button type="button" id="sg-mode-exact" class="${billDraft.splitMode === 'exact' ? 'active' : ''}" onclick="PocketSplit._setBillMode('exact')">Exact INR</button>
            <button type="button" id="sg-mode-percent" class="${billDraft.splitMode === 'percent' ? 'active' : ''}" onclick="PocketSplit._setBillMode('percent')">Percent %</button>
          </div>
          <div id="sg-bill-split-body"></div>
          <div id="sg-bill-validation" style="font-size:11px;margin-top:6px;font-weight:700;"></div>
        </div>

        ${!existing ? `
          <div style="padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);">
            <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:#e2e8f0;cursor:pointer;margin:0;">
              <input type="checkbox" id="sg-sync-wallet-cb" onchange="document.getElementById('sg-sync-wallet-opts').style.display=this.checked?'grid':'none'"/>
              <span>Sync my cash outflow to Personal Wallet</span>
            </label>
            <div id="sg-sync-wallet-opts" style="display:none;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
              <select id="sg-sync-wallet-id" class="pt-sg-select" style="font-size:11.5px;padding:7px 9px;">${renderWalletOptionsHtml(defaultWallet)}</select>
              <select id="sg-sync-scope" class="pt-sg-select" style="font-size:11.5px;padding:7px 9px;">
                <option value="paid">Full amount paid</option>
                <option value="share">Only my share</option>
              </select>
            </div>
          </div>
        ` : ''}

        <button id="sg-bill-save-btn" class="pt-sg-btn pt-sg-btn-primary" style="width:100%;padding:12px;" onclick="PocketSplit.submitBill()">
          ${existing ? 'Update Bill' : 'Save & Split Bill'}
        </button>
      </div>
    `);
    _refreshBillSplitUI();
    setTimeout(() => document.getElementById('sg-bill-title')?.focus(), 50);
  }

  function _setBillMode(mode) {
    billDraft.splitMode = mode;
    ['equal', 'exact', 'percent'].forEach(m => {
      document.getElementById('sg-mode-' + m)?.classList.toggle('active', m === mode);
    });
    _refreshBillSplitUI();
  }

  function _toggleBillParticipant(memberId) {
    if (billDraft.selectedIds.includes(memberId)) {
      if (billDraft.selectedIds.length === 1) return;
      billDraft.selectedIds = billDraft.selectedIds.filter(id => id !== memberId);
    } else {
      billDraft.selectedIds.push(memberId);
    }
    _refreshBillSplitUI();
  }

  function _onExactOrPctInput(memberId, val) {
    if (billDraft.splitMode === 'exact') billDraft.exactMap[memberId] = val;
    else billDraft.percentMap[memberId] = val;
    _updateBillValidation();
  }

  function _distributePercentEvenly() {
    const space = state.spacesMap[billDraft.spaceId];
    if (!space) return;
    const ids = space.members.map(m => m.id);
    const n = ids.length;
    const each = (100 / n).toFixed(2);
    let running = 0;
    ids.forEach((id, i) => {
      if (i === n - 1) billDraft.percentMap[id] = String(Math.round((100 - running) * 100) / 100);
      else {
        billDraft.percentMap[id] = each;
        running += Number(each);
      }
    });
    _refreshBillSplitUI();
  }

  function _refreshBillSplitUI() {
    const body = document.getElementById('sg-bill-split-body');
    const space = state.spacesMap[billDraft.spaceId];
    if (!body || !space) return;

    if (billDraft.splitMode === 'equal') {
      body.innerHTML = `
        <div style="font-size:11px;color:#94a3b8;margin-bottom:6px;">Tap members to include in this equal split:</div>
        <div class="pt-sg-chip-grid">
          ${space.members.map(m => {
            const sel = billDraft.selectedIds.includes(m.id);
            return `<button type="button" class="pt-sg-chip ${sel ? 'selected' : ''}" onclick="PocketSplit._toggleBillParticipant('${esc(m.id)}')">${sel ? '✓ ' : ''}${esc(m.name)}</button>`;
          }).join('')}
        </div>
      `;
    } else if (billDraft.splitMode === 'exact') {
      body.innerHTML = `<div style="display:flex;flex-direction:column;gap:6px;">` +
        space.members.map(m => `
          <div class="pt-sg-row" style="padding:7px 10px;">
            <span style="font-size:12.5px;font-weight:700;color:#fff;">${esc(m.name)}</span>
            <input type="number" step="0.01" min="0" inputmode="decimal" class="pt-sg-input pt-sg-num" style="width:110px;padding:6px 8px;text-align:right;" value="${esc(billDraft.exactMap[m.id] || '')}" placeholder="0" oninput="PocketSplit._onExactOrPctInput('${esc(m.id)}', this.value)"/>
          </div>
        `).join('') + `</div>`;
    } else {
      body.innerHTML = `
        <div style="display:flex;justify-content:flex-end;margin-bottom:6px;">
          <button type="button" class="pt-sg-btn pt-sg-btn-sm" onclick="PocketSplit._distributePercentEvenly()">Split 100% Evenly</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;">` +
        space.members.map(m => `
          <div class="pt-sg-row" style="padding:7px 10px;">
            <span style="font-size:12.5px;font-weight:700;color:#fff;">${esc(m.name)}</span>
            <div style="display:flex;align-items:center;gap:4px;">
              <input type="number" step="0.01" min="0" inputmode="decimal" class="pt-sg-input pt-sg-num" style="width:88px;padding:6px 8px;text-align:right;" value="${esc(billDraft.percentMap[m.id] || '')}" placeholder="0" oninput="PocketSplit._onExactOrPctInput('${esc(m.id)}', this.value)"/>
              <span style="font-size:12px;color:#94a3b8;">%</span>
            </div>
          </div>
        `).join('') + `</div>`;
    }
    _updateBillValidation();
  }

  function _computeCurrentBillResult() {
    const space = state.spacesMap[billDraft.spaceId];
    const amtRupees = Number(document.getElementById('sg-bill-amt')?.value || 0);
    const amountPaise = window.SplitEngine.toPaise(amtRupees);
    const allIds = space ? space.members.map(m => m.id) : [];

    if (billDraft.splitMode === 'equal') {
      return window.SplitEngine.computeShares({
        amountPaise,
        splitMode: 'equal',
        participantIds: billDraft.selectedIds
      });
    }
    if (billDraft.splitMode === 'exact') {
      const exactPaiseMap = {};
      allIds.forEach(id => { exactPaiseMap[id] = window.SplitEngine.toPaise(billDraft.exactMap[id] || 0); });
      return window.SplitEngine.computeShares({
        amountPaise,
        splitMode: 'exact',
        participantIds: allIds,
        exactPaiseMap
      });
    }
    const percentMap = {};
    allIds.forEach(id => { percentMap[id] = Number(billDraft.percentMap[id] || 0); });
    return window.SplitEngine.computeShares({
      amountPaise,
      splitMode: 'percent',
      participantIds: allIds,
      percentMap
    });
  }

  function _updateBillValidation() {
    const el = document.getElementById('sg-bill-validation');
    if (!el) return;
    const res = _computeCurrentBillResult();
    if (res.error) {
      el.className = 'pt-sg-neg';
      el.textContent = res.error;
    } else if (billDraft.splitMode === 'equal' && res.splits.length) {
      el.className = 'pt-sg-pos pt-sg-num';
      el.textContent = `${window.SplitEngine.formatINR(res.splits[0].amountPaise)} per person (${res.splits.length} selected)`;
    } else {
      el.className = 'pt-sg-pos';
      el.textContent = 'Split shares match total exactly.';
    }
  }

  async function submitBill() {
    const spaceId = billDraft.spaceId;
    const space = state.spacesMap[spaceId];
    if (!space) return;

    const title = (document.getElementById('sg-bill-title')?.value || '').trim().slice(0, 100);
    const amtRupees = Number(document.getElementById('sg-bill-amt')?.value || 0);
    const amountPaise = window.SplitEngine.toPaise(amtRupees);
    const paidByMemberId = document.getElementById('sg-bill-payer')?.value;
    const date = document.getElementById('sg-bill-date')?.value || currentDateStr();

    if (!title) { showToast('Enter a bill description', 'error'); return; }
    const shareRes = _computeCurrentBillResult();
    if (shareRes.error) { showToast(shareRes.error, 'error'); return; }

    const entryId = billDraft.editId || ('ent_' + Date.now() + '_' + randomHex(2));
    const entry = {
      id: entryId,
      type: 'expense',
      title,
      amountPaise,
      paidByMemberId,
      splitMode: billDraft.splitMode,
      splits: shareRes.splits,
      date,
      updatedAt: Date.now()
    };

    const syncCb = document.getElementById('sg-sync-wallet-cb');
    const shouldSync = !billDraft.editId && syncCb && syncCb.checked;
    const syncWalletId = document.getElementById('sg-sync-wallet-id')?.value || 'bank';
    const syncScope = document.getElementById('sg-sync-scope')?.value || 'paid';
    const myId = getMyMemberId(spaceId);

    await persistSpaceEntry(spaceId, entry);

    if (shouldSync) {
      let syncPaise = amountPaise;
      if (syncScope === 'share') {
        const targetId = myId || paidByMemberId;
        const mySplit = shareRes.splits.find(s => s.memberId === targetId);
        syncPaise = mySplit ? mySplit.amountPaise : 0;
      }
      if (syncPaise > 0) {
        await syncEntryToPersonalWallet({
          spaceId,
          splitEntryId: entryId,
          type: 'expense',
          amountRupees: window.SplitEngine.fromPaise(syncPaise),
          title: `${title} (${space.name})`,
          walletId: syncWalletId
        });
      }
    }

    closeSheet();
    renderSplitView();
    showToast(billDraft.editId ? 'Bill updated' : 'Bill divided and saved', 'success');
  }

  // --- Modal 6: Clean Native UPI QR & Partial/Full Cash/UPI Settlement ---
  const settleDraft = { spaceId: null, fromId: null, toId: null, method: 'upi' };

  function openSettlement(spaceId, fromMemberId, toMemberId, suggestedPaise) {
    const space = state.spacesMap[spaceId];
    if (!space) return;
    const fromM = space.members.find(m => m.id === fromMemberId);
    const toM = space.members.find(m => m.id === toMemberId);
    if (!fromM || !toM) return;

    settleDraft.spaceId = spaceId;
    settleDraft.fromId = fromMemberId;
    settleDraft.toId = toMemberId;
    settleDraft.method = 'upi';

    const defaultAmt = window.SplitEngine.fromPaise(suggestedPaise);
    const defaultWallet = (typeof window.activeWalletId !== 'undefined' && window.activeWalletId !== 'all')
      ? window.activeWalletId : 'bank';

    openSheet(`
      <div class="pt-sg-header-row" style="margin-bottom:12px;">
        <h3 class="pt-sg-title">UPI / Cash Settlement</h3>
        <button class="pt-sg-btn pt-sg-btn-icon" onclick="PocketSplit.closeSheet()">${SVG.close}</button>
      </div>

      <div style="text-align:center;margin-bottom:12px;">
        <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.4px;">${esc(fromM.name)} pays ${esc(toM.name)}</div>
        <div style="display:flex;align-items:center;justify-content:center;gap:6px;margin:8px auto 6px;max-width:190px;">
          <span style="font-size:20px;font-weight:800;color:#34d399;">₹</span>
          <input id="sg-settle-amt" type="number" step="0.01" min="0.01" inputmode="decimal" class="pt-sg-input pt-sg-num" style="font-size:20px;font-weight:800;text-align:center;color:#34d399;padding:6px 10px;" value="${defaultAmt}" oninput="PocketSplit._refreshSettleQr()"/>
        </div>
        <div style="font-size:10.5px;color:#94a3b8;">Edit amount anytime for partial settlements</div>
      </div>

      <div class="pt-sg-seg" style="grid-template-columns:1fr 1fr;margin-bottom:10px;">
        <button type="button" id="sg-sm-upi" class="active" onclick="PocketSplit._setSettleMethod('upi')">UPI Payment</button>
        <button type="button" id="sg-sm-cash" onclick="PocketSplit._setSettleMethod('cash')">Cash Paid</button>
      </div>

      <div id="sg-qr-section">
        <div class="pt-sg-field" style="margin-bottom:10px;">
          <label>Recipient UPI ID (${esc(toM.name)})</label>
          <div style="display:flex;gap:6px;">
            <input id="sg-settle-vpa" class="pt-sg-input" value="${esc(toM.vpa || '')}" placeholder="Enter ${esc(toM.name)}'s UPI ID (e.g. name@okaxis)" oninput="PocketSplit._refreshSettleQr()"/>
            <button class="pt-sg-btn pt-sg-btn-sm" onclick="PocketSplit._saveVpaInline()">Save</button>
          </div>
        </div>

        <div id="sg-qr-card" style="background:#ffffff;border-radius:18px;padding:14px;text-align:center;margin-bottom:10px;color:#0f172a;">
          <canvas id="sg-qr-canvas" width="180" height="180" style="display:block;margin:0 auto;border-radius:8px;"></canvas>
          <div id="sg-qr-placeholder" style="display:none;padding:24px 10px;font-size:12px;color:#475569;line-height:1.45;">
            Add ${esc(toM.name)}'s UPI ID above to generate an instant offline scannable QR code.
          </div>
          <div style="font-size:10px;font-weight:700;color:#475569;margin-top:8px;letter-spacing:0.4px;">GPAY · PHONEPE · PAYTM · CRED · BHIM</div>
        </div>

        <div id="sg-upi-links-row" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
          <a id="sg-open-upi-link" href="#" class="pt-sg-btn pt-sg-btn-primary">Open UPI App</a>
          <button type="button" class="pt-sg-btn" onclick="PocketSplit._copySettleUpi()">${SVG.copy} <span>Copy UPI Link</span></button>
        </div>
      </div>

      <div class="pt-sg-field" style="margin-bottom:10px;">
        <label>Note (Optional)</label>
        <input id="sg-settle-note" class="pt-sg-input" placeholder="e.g. Paid after Goa trip" maxlength="60"/>
      </div>

      <div style="padding:9px 11px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);margin-bottom:12px;">
        <label style="display:flex;align-items:center;gap:8px;font-size:11.5px;color:#e2e8f0;cursor:pointer;margin:0;">
          <input type="checkbox" id="sg-settle-sync-cb" onchange="document.getElementById('sg-settle-wallet-row').style.display=this.checked?'block':'none'"/>
          <span>Also log settlement in my Personal Wallet</span>
        </label>
        <div id="sg-settle-wallet-row" style="display:none;margin-top:8px;">
          <select id="sg-settle-wallet-id" class="pt-sg-select" style="font-size:11.5px;padding:7px 9px;">${renderWalletOptionsHtml(defaultWallet)}</select>
        </div>
      </div>

      <button class="pt-sg-btn pt-sg-btn-emerald" style="width:100%;padding:12px;" onclick="PocketSplit.confirmSettlement()">
        ${SVG.check} <span>Mark as Settled</span>
      </button>
    `);
    _refreshSettleQr();
  }

  function _setSettleMethod(method) {
    settleDraft.method = method;
    document.getElementById('sg-sm-upi')?.classList.toggle('active', method === 'upi');
    document.getElementById('sg-sm-cash')?.classList.toggle('active', method === 'cash');
    const qrSec = document.getElementById('sg-qr-section');
    if (qrSec) qrSec.style.display = (method === 'upi') ? 'block' : 'none';
  }

  function _getCurrentSettleUpiUri() {
    const space = state.spacesMap[settleDraft.spaceId];
    const toM = space && space.members.find(m => m.id === settleDraft.toId);
    const vpa = (document.getElementById('sg-settle-vpa')?.value || '').trim();
    const amt = Number(document.getElementById('sg-settle-amt')?.value || 0);
    const amtPaise = window.SplitEngine.toPaise(amt);
    if (!vpa || amtPaise <= 0 || !window.SplitEngine.isValidVpa(vpa)) return null;
    return window.SplitEngine.buildUpiPayUri({
      vpa,
      name: toM ? toM.name : 'PocketTrack',
      amountPaise: amtPaise,
      note: space ? space.name : 'Split Settlement'
    });
  }

  function _refreshSettleQr() {
    const uri = _getCurrentSettleUpiUri();
    const canvas = document.getElementById('sg-qr-canvas');
    const ph = document.getElementById('sg-qr-placeholder');
    const linkRow = document.getElementById('sg-upi-links-row');
    const openLink = document.getElementById('sg-open-upi-link');

    if (!uri) {
      if (canvas) canvas.style.display = 'none';
      if (ph) ph.style.display = 'block';
      if (linkRow) linkRow.style.display = 'none';
      return;
    }

    if (canvas) canvas.style.display = 'block';
    if (ph) ph.style.display = 'none';
    if (linkRow) linkRow.style.display = 'grid';
    if (openLink) openLink.href = uri;

    if (window.PocketQR && canvas) {
      window.PocketQR.renderToCanvas(canvas, uri, { size: 180, quietModules: 3 });
    }
  }

  async function _saveVpaInline() {
    const space = state.spacesMap[settleDraft.spaceId];
    if (!space) return;
    const vpa = (document.getElementById('sg-settle-vpa')?.value || '').trim();
    if (!vpa || !window.SplitEngine.isValidVpa(vpa)) {
      showToast('Enter a valid UPI ID (e.g. name@bank)', 'error'); return;
    }
    const members = space.members.map(m => m.id === settleDraft.toId ? { ...m, vpa } : m);
    await persistSpaceDoc({ ...space, members });
    showToast('Saved recipient UPI ID', 'success');
    _refreshSettleQr();
  }

  function _copySettleUpi() {
    const uri = _getCurrentSettleUpiUri();
    if (!uri) { showToast('Enter a valid UPI ID and amount first', 'error'); return; }
    navigator.clipboard?.writeText(uri).then(() => showToast('UPI payment URL copied', 'success'));
  }

  async function confirmSettlement() {
    const space = state.spacesMap[settleDraft.spaceId];
    if (!space) return;
    const amtRupees = Number(document.getElementById('sg-settle-amt')?.value || 0);
    const amountPaise = window.SplitEngine.toPaise(amtRupees);
    if (amountPaise <= 0) { showToast('Enter a valid settlement amount', 'error'); return; }

    // Persist entered VPA if user typed a valid one without pressing Save
    const vpaInput = (document.getElementById('sg-settle-vpa')?.value || '').trim();
    const toM = space.members.find(m => m.id === settleDraft.toId);
    if (toM && vpaInput && vpaInput !== toM.vpa && window.SplitEngine.isValidVpa(vpaInput)) {
      const updatedMembers = space.members.map(m => m.id === toM.id ? { ...m, vpa: vpaInput } : m);
      await persistSpaceDoc({ ...space, members: updatedMembers });
    }

    const note = (document.getElementById('sg-settle-note')?.value || '').trim().slice(0, 60);
    const entryId = 'set_' + Date.now() + '_' + randomHex(2);
    const entry = {
      id: entryId,
      type: 'settlement',
      fromMemberId: settleDraft.fromId,
      toMemberId: settleDraft.toId,
      amountPaise,
      method: settleDraft.method,
      note,
      date: currentDateStr(),
      updatedAt: Date.now()
    };

    const syncCb = document.getElementById('sg-settle-sync-cb');
    const walletId = document.getElementById('sg-settle-wallet-id')?.value || 'bank';
    const shouldSync = syncCb && syncCb.checked;

    await persistSpaceEntry(space.id, entry);

    if (shouldSync) {
      const myId = getMyMemberId(space.id);
      const fromM = space.members.find(m => m.id === settleDraft.fromId);
      const isReceiving = myId === settleDraft.toId;
      await syncEntryToPersonalWallet({
        spaceId: space.id,
        splitEntryId: entryId,
        type: isReceiving ? 'income' : 'expense',
        amountRupees: amtRupees,
        title: isReceiving
          ? `Settlement from ${fromM ? fromM.name : 'Friend'} (${space.name})`
          : `Settled ${toM ? toM.name : 'Friend'} (${space.name})`,
        walletId
      });
    }

    closeSheet();
    renderSplitView();
    showToast('Settlement recorded', 'success');
  }

  // --- Modal 7: Invite Link & WhatsApp Summary Share ---
  function openShareModal(spaceId) {
    const space = state.spacesMap[spaceId];
    if (!space) return;
    const entries = state.entriesMap[spaceId] || [];
    const balState = window.SplitEngine.computeSpaceBalances(space.members || [], entries);
    const transfers = window.SplitEngine.simplifyDebts(space.members || [], balState.balancesByMember);
    const baseUrl = window.location.origin + window.location.pathname;
    const inviteUrl = `${baseUrl}?space=${encodeURIComponent(space.id)}`;

    const waText = window.SplitEngine.buildWhatsAppSummary({
      spaceName: space.name,
      totalSpendPaise: balState.totalSpendPaise,
      balancesList: balState.balancesList,
      transfers,
      inviteUrl,
      inviteCode: space.inviteCode
    });

    state.lastInviteUrl = inviteUrl;
    state.lastWaText = waText;

    openSheet(`
      <div class="pt-sg-header-row" style="margin-bottom:12px;">
        <h3 class="pt-sg-title">Share &amp; Invite</h3>
        <button class="pt-sg-btn pt-sg-btn-icon" onclick="PocketSplit.closeSheet()">${SVG.close}</button>
      </div>
      <div class="pt-sg-root" style="gap:10px;">
        <div class="pt-sg-row" style="flex-direction:column;align-items:stretch;gap:6px;">
          <div style="font-size:10.5px;color:#94a3b8;text-transform:uppercase;">Live Invite Link (No Login Needed)</div>
          <div style="font-size:11.5px;color:#e2e8f0;word-break:break-all;" class="pt-sg-num">${esc(inviteUrl)}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
            <span style="font-size:11px;color:#f3d199;" class="pt-sg-num">Code: <strong>${esc(space.inviteCode)}</strong></span>
            <button class="pt-sg-btn pt-sg-btn-sm" onclick="PocketSplit._copyLastInviteUrl()">${SVG.copy} Copy Link</button>
          </div>
        </div>

        <button class="pt-sg-btn pt-sg-btn-emerald" style="width:100%;padding:11px;" onclick="PocketSplit._shareLastWhatsApp()">
          ${SVG.share} <span>Send Summary &amp; Link on WhatsApp</span>
        </button>
        <button class="pt-sg-btn" style="width:100%;" onclick="PocketSplit._copyLastSummary()">
          ${SVG.copy} <span>Copy Full Settlement Summary</span>
        </button>
      </div>
    `);
  }

  // --- Modal 8: Settings (Creator Controls & Leave Group) ---
  function openSettingsModal(spaceId, isCreator) {
    const space = state.spacesMap[spaceId];
    if (!space) return;
    openSheet(`
      <div class="pt-sg-header-row" style="margin-bottom:12px;">
        <h3 class="pt-sg-title">Group Settings</h3>
        <button class="pt-sg-btn pt-sg-btn-icon" onclick="PocketSplit.closeSheet()">${SVG.close}</button>
      </div>
      <div class="pt-sg-root" style="gap:10px;">
        ${isCreator ? `
          <div class="pt-sg-row">
            <div>
              <div style="font-size:13px;font-weight:700;color:#fff;">Invite Link Access</div>
              <div style="font-size:11px;color:#94a3b8;">${space.inviteActive ? 'Active — invitees can view & add bills' : 'Locked — only creator can edit'}</div>
            </div>
            <button class="pt-sg-btn pt-sg-btn-sm" onclick="PocketSplit.toggleInviteLock('${esc(spaceId)}')">
              ${SVG.lock} <span>${space.inviteActive ? 'Lock' : 'Unlock'}</span>
            </button>
          </div>
        ` : ''}
        <button class="pt-sg-btn" style="width:100%;color:#f87171;border-color:rgba(248,113,113,0.35);" onclick="PocketSplit.leaveSpace('${esc(spaceId)}')">
          Remove Group From This Device
        </button>
      </div>
    `);
  }

  async function toggleInviteLock(spaceId) {
    const space = state.spacesMap[spaceId];
    if (!space) return;
    const nextActive = !space.inviteActive;
    await persistSpaceDoc({ ...space, inviteActive: nextActive });
    if (hasFirestore() && space.inviteCode) {
      db.collection('spaceInvites').doc(space.inviteCode).update({ inviteActive: nextActive }).catch(() => {});
    }
    closeSheet();
    renderSplitView();
    showToast(nextActive ? 'Invite link unlocked' : 'Invite link locked by creator', 'success');
  }

  function leaveSpace(spaceId) {
    removeJoinedId(spaceId);
    closeSheet();
    backToSpacesList();
    showToast('Removed group from this device', 'info');
  }

  function openQuickSplitEntry() {
    if (typeof window.setTab === 'function') window.setTab('ledger');
    if (typeof window.switchLedgerSubView === 'function') window.switchLedgerSubView('split');
    const spaces = Object.values(state.spacesMap);
    if (spaces.length === 1) {
      openSpaceDetail(spaces[0].id, false);
      openBillModal(spaces[0].id);
    } else if (spaces.length === 0) {
      openNewSpaceModal();
    }
  }

  // --- Initialization & Auth Hook ---
  loadAllLocalCaches();

  if (typeof firebase !== 'undefined' && firebase.auth) {
    firebase.auth().onAuthStateChanged(() => {
      syncSignedInUserSpaces();
      renderSplitView();
    });
  }

  window.PocketSplit = {
    render: renderSplitView,
    openSpace: openSpaceDetail,
    backToList: backToSpacesList,
    openNewSpaceModal,
    submitNewSpace,
    openJoinModal,
    submitJoinCode,
    openIdentityPicker: openIdentityPickerModal,
    _pickIdentity,
    _joinAsNewSelf,
    _appendMemberInput,
    openAddMemberModal,
    submitAddMember,
    openEditMemberVpa,
    saveMemberVpa,
    openBillModal,
    _setBillMode,
    _toggleBillParticipant,
    _onExactOrPctInput,
    _distributePercentEvenly,
    _refreshBillSplitUI,
    submitBill,
    deleteEntry: deleteSpaceEntry,
    openSettlement,
    _setSettleMethod,
    _refreshSettleQr,
    _saveVpaInline,
    _copySettleUpi,
    _copyLastInviteUrl: () => { if (state.lastInviteUrl) navigator.clipboard?.writeText(state.lastInviteUrl).then(() => showToast('Invite link copied', 'success')); },
    _copyLastSummary: () => { if (state.lastWaText) navigator.clipboard?.writeText(state.lastWaText).then(() => showToast('Summary text copied', 'success')); },
    _shareLastWhatsApp: () => { if (state.lastWaText) window.open('https://wa.me/?text=' + encodeURIComponent(state.lastWaText), '_blank'); },
    confirmSettlement,
    openShareModal,
    openSettingsModal,
    toggleInviteLock,
    leaveSpace,
    toggleSimplify: () => { state.simplifyOn = !state.simplifyOn; renderSplitView(); },
    closeSheet,
    openQuickSplitEntry,
    handleUrlInviteOnBoot
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', handleUrlInviteOnBoot);
  } else {
    handleUrlInviteOnBoot();
  }
})();
