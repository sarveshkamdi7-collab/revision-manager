        // Spaced Repetition Pattern Intervals (in Days)
        const REVISION_INTERVALS = [1, 3, 7, 21, 30];

        // Local-calendar date helpers (avoid UTC day-shift bugs)
        function pad2(n) { return String(n).padStart(2, '0'); }

        function toLocalDateStr(date) {
            return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
        }

        function parseDateOnly(str) {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || '');
            if (!m) return null;
            const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
            const date = new Date(y, mo, d);
            if (date.getFullYear() !== y || date.getMonth() !== mo || date.getDate() !== d) return null;
            return date;
        }

        function todayStr() {
            return toLocalDateStr(new Date());
        }

        function addDays(dateStr, days) {
            const base = parseDateOnly(dateStr);
            if (!base) return '';
            const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
            return toLocalDateStr(next);
        }

        // Theme management
        const THEME_KEY = 'sr_theme';

        function applyTheme(theme) {
            document.documentElement.setAttribute('data-theme', theme);
            const toggle = document.getElementById('theme-toggle');
            if (toggle) {
                const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
                toggle.setAttribute('aria-label', label);
                toggle.setAttribute('title', label);
            }
        }

        function initTheme() {
            const stored = localStorage.getItem(THEME_KEY);
            const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
            applyTheme(stored || (prefersLight ? 'light' : 'dark'));
        }

        function toggleTheme() {
            const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
            localStorage.setItem(THEME_KEY, next);
            applyTheme(next);
        }

        initTheme();

        // Sample initial data if localStorage empty
        const initialSampleData = [
            {
                id: "1",
                title: "Calculus: Integration by Parts & Trigonometric Substitution",
                subject: "Mathematics",
                lastRevised: addDays(todayStr(), -2), // 2 days ago
                nextDueDate: addDays(todayStr(), -1), // 1 day ago (Overdue)
                revisionCount: 1,
                notes: "Remember the LIATE rule for choosing u and dv. Practice exercises 4.2 to 4.5."
            },
            {
                id: "2",
                title: "Electromagnetic Induction & Faraday's Law",
                subject: "Physics",
                lastRevised: todayStr(),
                nextDueDate: addDays(todayStr(), 1), // Tomorrow
                revisionCount: 0,
                notes: "Lenz's law gives direction of induced current. E = -dPhi/dt."
            },
            {
                id: "3",
                title: "Aldehydes and Ketones Nucleophilic Addition",
                subject: "Chemistry",
                lastRevised: addDays(todayStr(), -5),
                nextDueDate: addDays(todayStr(), 2),
                revisionCount: 2,
                notes: "Grignard reagents, cyanohydrin formation, hemiacetals vs acetals."
            }
        ];

        let topics = [];
        let currentFilter = 'all';
        let currentSort = 'urgency';

        // Revision session + streak state
        const STREAK_KEY = 'sr_streak';
        const RATINGS = ['again', 'hard', 'good', 'easy'];
        let streak = { count: 0, last: null };
        const study = {
            ids: [],
            index: 0,
            revealed: false,
            active: false,
            counts: { again: 0, hard: 0, good: 0, easy: 0 }
        };
        let studyLastFocused = null;

        // Per-user cloud sync state (Firestore + localStorage fallback)
        const TOPICS_KEY = 'sr_topics';
        const FIREBASE_VERSION = '10.12.2';
        const sync = {
            mode: 'local',
            uid: null,
            gen: 0,
            loading: false,
            remoteEmpty: false,
            pendingLocal: [],
            fs: null,
            db: null,
            collectionRef: null,
            unsubscribe: null,
            writeQueue: []
        };

        function userStorageKey(uid) {
            return uid ? `${TOPICS_KEY}:${uid}` : TOPICS_KEY;
        }

        function readStoredTopics(key) {
            const raw = localStorage.getItem(key);
            if (!raw) return null;
            try {
                const parsed = JSON.parse(raw);
                return Array.isArray(parsed) ? parsed : null;
            } catch (e) {
                return null;
            }
        }

        function renderAll() {
            updateSubjectDropdowns();
            renderTopics();
            updateStats();
        }

        function setSyncStatus(message, kind) {
            const status = document.getElementById('sync-status');
            if (!status) return;
            status.textContent = message || '';
            status.classList.toggle('error', kind === 'error');
            status.classList.toggle('ok', kind === 'ok');
        }

        function updateCloudButton(forceHide) {
            const btn = document.getElementById('cloud-sync-btn');
            if (!btn) return;
            const show = !forceHide && sync.mode === 'cloud' && !!sync.fs &&
                (sync.remoteEmpty || sync.pendingLocal.length > 0);
            btn.hidden = !show;
        }

        // ---- Study streak ----

        function loadStreak() {
            try {
                const raw = JSON.parse(localStorage.getItem(STREAK_KEY) || 'null');
                if (raw && Number.isFinite(raw.count) && typeof raw.last === 'string') {
                    streak = { count: Math.max(0, Math.floor(raw.count)), last: raw.last };
                }
            } catch (e) {
                streak = { count: 0, last: null };
            }
            const today = todayStr();
            if (streak.last && streak.last !== today && streak.last !== addDays(today, -1)) {
                streak = { count: 0, last: null };
                localStorage.setItem(STREAK_KEY, JSON.stringify(streak));
            }
        }

        function recordStudyDay() {
            const today = todayStr();
            loadStreak();
            if (streak.last === today) return;
            streak.count = streak.last === addDays(today, -1) ? streak.count + 1 : 1;
            streak.last = today;
            localStorage.setItem(STREAK_KEY, JSON.stringify(streak));
            updateStreakDisplay();
        }

        function updateStreakDisplay() {
            const el = document.getElementById('stat-streak');
            if (el) el.textContent = streak.count;
        }

        // Initialize App
        document.addEventListener('DOMContentLoaded', () => {
            const stored = readStoredTopics(TOPICS_KEY);
            if (stored) {
                topics = stored;
            } else {
                topics = initialSampleData;
                localStorage.setItem(TOPICS_KEY, JSON.stringify(topics));
            }

            // Delegated card actions (no inline handlers => safe ids)
            document.getElementById('topics-container').addEventListener('click', (e) => {
                const btn = e.target.closest('[data-action]');
                if (!btn) return;
                const id = btn.getAttribute('data-id');
                if (btn.dataset.action === 'edit') editTopic(id);
                else if (btn.dataset.action === 'delete') deleteTopic(id);
                else if (btn.dataset.action === 'revise') markRevised(id);
                else if (btn.dataset.action === 'recall') startStudySession(id);
            });

            // Keyboard support for sidebar nav items
            document.querySelectorAll('.sidebar .nav-item').forEach((item, i) => {
                item.setAttribute('role', 'button');
                item.setAttribute('tabindex', '0');
                item.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        item.click();
                    }
                });
            });

            // Escape closes the active modal and returns focus
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    const studyModal = document.getElementById('study-modal');
                    if (studyModal && studyModal.classList.contains('active')) {
                        e.preventDefault();
                        closeStudy();
                        return;
                    }
                    const modal = document.getElementById('topic-modal');
                    if (modal && modal.classList.contains('active')) {
                        e.preventDefault();
                        closeModal();
                    }
                }
            });

            // Click on backdrop closes the topic modal
            document.getElementById('topic-modal').addEventListener('click', (e) => {
                if (e.target.id === 'topic-modal') closeModal();
            });

            document.getElementById('study-modal').addEventListener('click', (e) => {
                if (e.target.id === 'study-modal') closeStudy();
            });

            document.getElementById('study-ratings').addEventListener('click', (e) => {
                const btn = e.target.closest('[data-rating]');
                if (btn) rateStudyTopic(btn.dataset.rating);
            });

            loadStreak();
            updateSubjectDropdowns();
            syncNavState();
            renderTopics();
            updateStats();
            wireAuthSync();
        });

        function saveToLocalStorage() {
            localStorage.setItem(userStorageKey(sync.mode === 'cloud' ? sync.uid : null), JSON.stringify(topics));
        }

        // ---- Auth <-> cloud sync wiring ----

        function wireAuthSync() {
            document.addEventListener('auth:changed', onAuthChanged);
            const ready = window.whenFirebaseReady
                ? window.whenFirebaseReady()
                : Promise.resolve({ ok: false, app: null });
            ready.catch(() => null).then(() => onAuthChanged());
        }

        function onAuthChanged(event) {
            const user = event && 'detail' in event
                ? event.detail
                : (window.getCurrentUser ? window.getCurrentUser() : null);
            const uid = user && user.uid ? user.uid : null;
            if (uid) enterCloudMode(uid);
            else enterLocalMode();
        }

        function stopCloudListener() {
            if (sync.unsubscribe) {
                try { sync.unsubscribe(); } catch (e) { /* ignore */ }
                sync.unsubscribe = null;
            }
        }

        function enterLocalMode() {
            sync.gen++;
            stopCloudListener();
            sync.mode = 'local';
            sync.uid = null;
            sync.loading = false;
            sync.remoteEmpty = false;
            sync.pendingLocal = [];
            sync.writeQueue = [];
            sync.fs = null;
            sync.db = null;
            sync.collectionRef = null;

            topics = readStoredTopics(TOPICS_KEY) || initialSampleData;
            saveToLocalStorage();
            setSyncStatus('');
            updateCloudButton(true);
            renderAll();
        }

        async function enterCloudMode(uid) {
            if (sync.mode === 'cloud' && sync.uid === uid && (sync.fs || sync.loading)) return;

            const token = ++sync.gen;
            stopCloudListener();
            sync.mode = 'cloud';
            sync.uid = uid;
            sync.loading = true;
            sync.remoteEmpty = false;
            sync.pendingLocal = [];
            sync.writeQueue = [];
            sync.fs = null;
            sync.db = null;
            sync.collectionRef = null;

            // Instant local fallback: per-user cache, then guest data.
            const localFallback = readStoredTopics(userStorageKey(uid)) || readStoredTopics(TOPICS_KEY);
            topics = localFallback || initialSampleData;
            renderAll();
            setSyncStatus('Connecting to cloud...');
            updateCloudButton();

            try {
                const ready = window.whenFirebaseReady
                    ? await window.whenFirebaseReady()
                    : { ok: false, app: null };
                if (token !== sync.gen) return;
                if (!ready || !ready.ok || !ready.app) throw new Error('Firebase is not available.');

                const version = window.firebaseVersion || FIREBASE_VERSION;
                const fs = await import(`https://www.gstatic.com/firebasejs/${version}/firebase-firestore.js`);
                if (token !== sync.gen) return;

                const db = fs.getFirestore(ready.app);
                const collectionRef = fs.collection(db, 'users', uid, 'topics');

                sync.fs = fs;
                sync.db = db;
                sync.collectionRef = collectionRef;
                sync.loading = false;

                // Flush any edits made while the SDK was still loading.
                flushWriteQueue();

                // Live listener keeps every signed-in device in sync automatically.
                let isFirstSnapshot = true;
                sync.unsubscribe = fs.onSnapshot(collectionRef, (snapshot) => {
                    if (token !== sync.gen) return;
                    // Skip local echoes until the server acknowledges our writes.
                    if (snapshot.metadata && snapshot.metadata.hasPendingWrites) return;

                    if (isFirstSnapshot) {
                        isFirstSnapshot = false;
                        const seed = (localFallback || []).filter((t) => t && t.id != null);

                        if (snapshot.empty) {
                            // Nothing in the cloud yet - upload local topics automatically.
                            if (seed.length > 0) {
                                topics = seed;
                                saveToLocalStorage();
                                renderAll();
                                setSyncStatus('Uploading local topics to cloud...');
                                pushTopicsToCloud()
                                    .then(() => {
                                        setSyncStatus(
                                            `Saved ${topics.length} topic${topics.length === 1 ? '' : 's'} to cloud.`,
                                            'ok'
                                        );
                                    })
                                    .catch((err) => {
                                        console.warn('Auto cloud save failed; saved locally.', err);
                                        setSyncStatus('Cloud save failed - saved locally.', 'error');
                                    });
                                return;
                            }
                        } else {
                            // Cloud has data - keep any local-only topics by uploading them too.
                            const cloudIds = new Set(snapshot.docs.map((d) => d.id));
                            const extras = seed.filter((t) => !cloudIds.has(String(t.id)));
                            extras.forEach((topic) => {
                                try {
                                    const ref = fs.doc(db, 'users', uid, 'topics', String(topic.id));
                                    fs.setDoc(ref, cloudTopicData(topic), { merge: true }).catch(() => { });
                                } catch (e) { /* ignore */ }
                            });
                        }
                    }

                    const remoteTopics = snapshot.docs.map((d) => normalizeCloudTopic(d.id, d.data()));
                    topics = remoteTopics;
                    saveToLocalStorage();
                    renderAll();
                    sync.remoteEmpty = false;
                    sync.pendingLocal = [];
                    setSyncStatus(
                        remoteTopics.length > 0
                            ? `Synced ${remoteTopics.length} topic${remoteTopics.length === 1 ? '' : 's'} with cloud.`
                            : 'Cloud is empty.',
                        'ok'
                    );
                    updateCloudButton();
                }, (err) => {
                    if (token !== sync.gen) return;
                    console.warn('Cloud listener failed.', err);
                    setSyncStatus('Cloud sync paused - saved locally.', 'error');
                });
            } catch (err) {
                if (token !== sync.gen) return;
                console.warn('Cloud sync unavailable; using local data.', err);
                sync.fs = null;
                sync.db = null;
                sync.collectionRef = null;
                setSyncStatus('Cloud unavailable - using local data.', 'error');
            } finally {
                if (token === sync.gen) {
                    sync.loading = false;
                    updateCloudButton();
                }
            }
        }

        function normalizeCloudTopic(id, data) {
            const d = data || {};
            return {
                id: String(id),
                title: typeof d.title === 'string' ? d.title : 'Untitled topic',
                subject: typeof d.subject === 'string' ? d.subject : 'General',
                lastRevised: (typeof d.lastRevised === 'string' && parseDateOnly(d.lastRevised)) ? d.lastRevised : todayStr(),
                nextDueDate: (typeof d.nextDueDate === 'string' && parseDateOnly(d.nextDueDate)) ? d.nextDueDate : todayStr(),
                revisionCount: Number.isFinite(d.revisionCount) ? Math.max(0, Math.floor(d.revisionCount)) : 0,
                notes: typeof d.notes === 'string' ? d.notes : ''
            };
        }

        function cloudTopicData(topic) {
            return {
                title: typeof topic.title === 'string' ? topic.title : '',
                subject: typeof topic.subject === 'string' ? topic.subject : '',
                lastRevised: (typeof topic.lastRevised === 'string' && parseDateOnly(topic.lastRevised)) ? topic.lastRevised : todayStr(),
                nextDueDate: (typeof topic.nextDueDate === 'string' && parseDateOnly(topic.nextDueDate)) ? topic.nextDueDate : todayStr(),
                revisionCount: Number.isFinite(topic.revisionCount) ? Math.max(0, Math.floor(topic.revisionCount)) : 0,
                notes: typeof topic.notes === 'string' ? topic.notes : ''
            };
        }

        function queueTopicWrite(topic) {
            if (!topic) return;
            sync.writeQueue = sync.writeQueue.filter(
                (w) => String(w.type === 'set' ? w.topic.id : w.id) !== String(topic.id)
            );
            sync.writeQueue.push({ type: 'set', topic: { ...topic } });
        }

        function queueTopicDelete(id) {
            sync.writeQueue = sync.writeQueue.filter(
                (w) => String(w.type === 'set' ? w.topic.id : w.id) !== String(id)
            );
            sync.writeQueue.push({ type: 'delete', id: String(id) });
        }

        function flushWriteQueue() {
            if (!sync.fs || sync.mode !== 'cloud' || sync.writeQueue.length === 0) return;
            const queued = sync.writeQueue.slice();
            sync.writeQueue = [];
            queued.forEach((item) => {
                try {
                    const id = String(item.type === 'set' ? item.topic.id : item.id);
                    const ref = sync.fs.doc(sync.db, 'users', sync.uid, 'topics', id);
                    if (item.type === 'set') {
                        sync.fs.setDoc(ref, cloudTopicData(item.topic), { merge: true })
                            .catch(() => queueTopicWrite(item.topic));
                    } else {
                        sync.fs.deleteDoc(ref).catch(() => queueTopicDelete(item.id));
                    }
                } catch (e) {
                    if (item.type === 'set') queueTopicWrite(item.topic);
                    else queueTopicDelete(item.id);
                }
            });
        }

        function cloudUpsert(topic) {
            if (sync.mode !== 'cloud' || !topic) return;
            if (!sync.fs) {
                queueTopicWrite(topic);
                updateCloudButton();
                return;
            }
            try {
                const ref = sync.fs.doc(sync.db, 'users', sync.uid, 'topics', String(topic.id));
                sync.fs.setDoc(ref, cloudTopicData(topic), { merge: true })
                    .then(() => setSyncStatus('Saved to cloud.', 'ok'))
                    .catch((err) => {
                        console.warn('Cloud save failed; saved locally.', err);
                        queueTopicWrite(topic);
                        setSyncStatus('Cloud save failed - will retry.', 'error');
                    });
            } catch (err) {
                console.warn('Cloud save failed; saved locally.', err);
                queueTopicWrite(topic);
            }
        }

        function cloudDelete(id) {
            if (sync.mode !== 'cloud') return;
            if (!sync.fs) {
                queueTopicDelete(id);
                updateCloudButton();
                return;
            }
            try {
                const ref = sync.fs.doc(sync.db, 'users', sync.uid, 'topics', String(id));
                sync.fs.deleteDoc(ref)
                    .then(() => setSyncStatus('Saved to cloud.', 'ok'))
                    .catch((err) => {
                        console.warn('Cloud delete failed; removed locally.', err);
                        queueTopicDelete(id);
                        setSyncStatus('Cloud delete failed - will retry.', 'error');
                    });
            } catch (err) {
                console.warn('Cloud delete failed; removed locally.', err);
                queueTopicDelete(id);
            }
        }

        async function pushTopicsToCloud() {
            if (!sync.fs || sync.mode !== 'cloud') return;
            const fs = sync.fs;
            const snapshot = await fs.getDocs(sync.collectionRef);
            const batch = fs.writeBatch(sync.db);
            const keep = new Set(topics.map((t) => String(t.id)));

            snapshot.docs.forEach((d) => {
                if (!keep.has(d.id)) batch.delete(d.ref);
            });
            topics.forEach((topic) => {
                const ref = fs.doc(sync.db, 'users', sync.uid, 'topics', String(topic.id));
                batch.set(ref, cloudTopicData(topic), { merge: true });
            });
            await batch.commit();
        }

        async function syncLocalToCloud() {
            if (sync.mode !== 'cloud' || !sync.fs) {
                showToast('Sign in to sync topics to the cloud.');
                return;
            }
            const btn = document.getElementById('cloud-sync-btn');
            if (btn) btn.disabled = true;
            setSyncStatus('Uploading local topics...');
            try {
                if (sync.pendingLocal.length > 0) {
                    const ids = new Set(topics.map((t) => String(t.id)));
                    sync.pendingLocal.forEach((topic) => {
                        if (!ids.has(String(topic.id))) topics.push(topic);
                    });
                    sync.pendingLocal = [];
                    saveToLocalStorage();
                    renderAll();
                }
                await pushTopicsToCloud();
                sync.remoteEmpty = false;
                setSyncStatus(`Synced ${topics.length} topic${topics.length === 1 ? '' : 's'} to cloud.`, 'ok');
                showToast(`Uploaded ${topics.length} topic${topics.length === 1 ? '' : 's'} to cloud.`);
            } catch (err) {
                console.warn('Cloud upload failed.', err);
                setSyncStatus('Cloud upload failed. Topics remain saved locally.', 'error');
            } finally {
                if (btn) btn.disabled = false;
                updateCloudButton();
            }
        }

        function cloudReplaceIfNeeded() {
            if (sync.mode !== 'cloud' || !sync.fs) return;
            setSyncStatus('Updating cloud...');
            pushTopicsToCloud()
                .then(() => {
                    sync.remoteEmpty = false;
                    sync.pendingLocal = [];
                    setSyncStatus('Imported topics synced to cloud.', 'ok');
                    updateCloudButton();
                })
                .catch((err) => {
                    console.warn('Cloud replace failed; saved locally.', err);
                    setSyncStatus('Imported locally; cloud sync failed.', 'error');
                });
        }

        // Calculate next due date according to revision stage
        function calculateNextDue(lastRevisedDateStr, revisionCount) {
            const stageIndex = Math.min(revisionCount, REVISION_INTERVALS.length - 1);
            return addDays(lastRevisedDateStr, REVISION_INTERVALS[stageIndex]);
        }

        // Render Cards Grid
        function renderTopics() {
            const container = document.getElementById('topics-container');
            const searchVal = document.getElementById('search-input').value.toLowerCase();
            const subjectVal = document.getElementById('subject-filter').value;

            const today = todayStr();

            let filtered = topics.filter(topic => {
                const matchesSearch = topic.title.toLowerCase().includes(searchVal) || (topic.notes && topic.notes.toLowerCase().includes(searchVal));
                const matchesSubject = subjectVal === 'all' || topic.subject === subjectVal;
                
                let matchesStatus = true;
                if (currentFilter === 'due') {
                    matchesStatus = topic.nextDueDate <= today;
                } else if (currentFilter === 'done') {
                    matchesStatus = topic.nextDueDate > today;
                }

                return matchesSearch && matchesSubject && matchesStatus;
            });

            const ordered = filtered.slice().sort((a, b) => {
                const byTitle = String(a.title || '').localeCompare(String(b.title || ''));
                if (currentSort === 'revised') {
                    return String(b.lastRevised || '').localeCompare(String(a.lastRevised || '')) || byTitle;
                }
                if (currentSort === 'subject') {
                    return String(a.subject || '').localeCompare(String(b.subject || '')) || byTitle;
                }
                if (currentSort === 'stage') {
                    return (Number(a.revisionCount) || 0) - (Number(b.revisionCount) || 0)
                        || String(a.nextDueDate || '').localeCompare(String(b.nextDueDate || ''));
                }
                return String(a.nextDueDate || '').localeCompare(String(b.nextDueDate || '')) || byTitle;
            });

            if (filtered.length === 0) {
                container.innerHTML = `
                    <div class="empty-state">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>
                        <h3>No topics found</h3>
                        <p>Try adjusting your search filters or click "Add Topic" to create one.</p>
                    </div>
                `;
                return;
            }

            container.innerHTML = ordered.map(topic => {
                const isOverdue = topic.nextDueDate < today;
                const isDueToday = topic.nextDueDate === today;
                
                let statusClass = 'up-to-date';
                let dueText = `Due on ${topic.nextDueDate}`;
                let dueBadgeClass = 'status-upcoming';

                if (isOverdue) {
                    statusClass = 'overdue';
                    dueText = `Overdue (${topic.nextDueDate})`;
                    dueBadgeClass = 'status-overdue';
                } else if (isDueToday) {
                    statusClass = 'due-today';
                    dueText = 'Due Today!';
                    dueBadgeClass = 'status-today';
                }

                // Stage Bars
                const completedStages = Math.min(topic.revisionCount, REVISION_INTERVALS.length);
                const subjectHue = getSubjectHue(topic.subject);
                let barsHtml = '';
                for (let i = 0; i < 5; i++) {
                    let barClass = 'step-bar';
                    if (i < topic.revisionCount) {
                        barClass += ' completed';
                    } else if (i === topic.revisionCount) {
                        barClass += ' active';
                    }
                    barsHtml += `<div class="${barClass}" title="${REVISION_INTERVALS[i]}-day interval"></div>`;
                }

                return `
                    <div class="topic-card ${statusClass}">
                        <div>
                            <div class="card-header">
                                <span class="subject-badge" style="--badge-hue: ${subjectHue}">${escapeHtml(topic.subject)}</span>
                                <div class="card-actions">
                                    <button type="button" class="action-icon-btn" data-action="recall" data-id="${escapeHtml(topic.id)}" title="Recall" aria-label="Start recall for ${escapeHtml(topic.title)}">
                                        <svg style="width:16px;height:16px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 2a7 7 0 0 0-4 12.7V17a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-2.3A7 7 0 0 0 12 2z"></path><line x1="10" y1="22" x2="14" y2="22"></line></svg>
                                    </button>
                                    <button type="button" class="action-icon-btn" data-action="edit" data-id="${escapeHtml(topic.id)}" title="Edit" aria-label="Edit ${escapeHtml(topic.title)}">
                                        <svg style="width:16px;height:16px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                    </button>
                                    <button type="button" class="action-icon-btn" data-action="delete" data-id="${escapeHtml(topic.id)}" title="Delete" aria-label="Delete ${escapeHtml(topic.title)}">
                                        <svg style="width:16px;height:16px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                    </button>
                                </div>
                            </div>
                            <h3 class="topic-title">${escapeHtml(topic.title)}</h3>
                            <p class="topic-notes">${escapeHtml(topic.notes || 'No notes added.')}</p>
                            
                            <div class="revision-stepper">
                                <div class="stepper-title">
                                    <span>Pattern: 1d → 3d → 7d → 21d → 30d</span>
                                    <span><strong>${topic.revisionCount}</strong> revisions</span>
                                </div>
                                <div class="stepper-bars">
                                    ${barsHtml}
                                </div>
                                <div class="stepper-progress" role="progressbar" aria-label="Revision progress" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${completedStages}">
                                    <span style="width: ${(completedStages / REVISION_INTERVALS.length) * 100}%"></span>
                                </div>
                            </div>
                        </div>

                        <div class="card-footer">
                            <div class="due-info">
                                <span class="due-label">Next Revision</span>
                                <span class="due-date ${dueBadgeClass}">${escapeHtml(dueText)}</span>
                            </div>
                            <button type="button" class="btn btn-sm btn-success" data-action="revise" data-id="${escapeHtml(topic.id)}" aria-label="Mark ${escapeHtml(topic.title)} as revised today">
                                Mark Revised Today
                            </button>
                        </div>
                    </div>
                `;
            }).join('');
        }

        // Action: Mark Topic as Revised
        function markRevised(id) {
            const topic = topics.find(t => t.id === id);
            if (!topic) return;

            const today = todayStr();
            topic.revisionCount += 1;
            topic.lastRevised = today;
            topic.nextDueDate = calculateNextDue(today, topic.revisionCount);

            saveToLocalStorage();
            cloudUpsert(topic);
            recordStudyDay();
            renderTopics();
            updateStats();
        }

        // ---- Revision session / recall mode ----

        function setSort(value) {
            currentSort = value;
            renderTopics();
        }

        function startStudySession(id = null) {
            const today = todayStr();
            let queue;
            if (id) {
                const topic = topics.find(t => String(t.id) === String(id));
                queue = topic ? [topic] : [];
            } else {
                queue = topics.filter(t => t.nextDueDate && t.nextDueDate <= today);
            }

            if (queue.length === 0) {
                showToast(id ? 'Topic not found.' : 'No topics are due for revision right now.');
                return;
            }

            study.ids = queue.map(t => String(t.id));
            study.index = 0;
            study.revealed = false;
            study.active = true;
            study.counts = { again: 0, hard: 0, good: 0, easy: 0 };
            studyLastFocused = document.activeElement;
            document.getElementById('study-modal').classList.add('active');
            renderStudy();
        }

        function closeStudy() {
            const modal = document.getElementById('study-modal');
            if (!modal.classList.contains('active')) return;
            modal.classList.remove('active');
            study.active = false;
            study.ids = [];
            study.index = 0;
            study.revealed = false;
            if (studyLastFocused && typeof studyLastFocused.focus === 'function') {
                studyLastFocused.focus();
            }
            studyLastFocused = null;
        }

        function revealStudyAnswer() {
            study.revealed = true;
            renderStudy();
        }

        function renderStudy() {
            const activeEl = document.getElementById('study-active');
            const doneEl = document.getElementById('study-done');
            const progressEl = document.getElementById('study-progress');
            if (!activeEl || !doneEl) return;

            if (study.index >= study.ids.length) {
                activeEl.hidden = true;
                doneEl.hidden = false;
                progressEl.textContent = 'Session complete';
                const c = study.counts;
                document.getElementById('study-summary').textContent =
                    `Again ${c.again} | Hard ${c.hard} | Good ${c.good} | Easy ${c.easy}`;
                const doneBtn = doneEl.querySelector('.btn');
                if (doneBtn) doneBtn.focus();
                return;
            }

            const topic = topics.find(t => String(t.id) === String(study.ids[study.index]));
            if (!topic) {
                study.index++;
                renderStudy();
                return;
            }

            activeEl.hidden = false;
            doneEl.hidden = true;
            progressEl.textContent = `Topic ${study.index + 1} of ${study.ids.length}`;

            const subjectEl = document.getElementById('study-subject');
            subjectEl.textContent = topic.subject || 'General';
            subjectEl.style.setProperty('--badge-hue', getSubjectHue(topic.subject));

            document.getElementById('study-topic-title').textContent = topic.title || 'Untitled topic';
            document.getElementById('study-notes').textContent = topic.notes || 'No notes added for this topic.';
            document.getElementById('study-notes').hidden = !study.revealed;
            document.getElementById('study-reveal').hidden = study.revealed;
            document.getElementById('study-ratings').hidden = !study.revealed;

            if (study.revealed) {
                document.querySelector('#study-ratings .rating-btn').focus();
            } else {
                document.getElementById('study-reveal').focus();
            }
        }

        function rateStudyTopic(rating) {
            if (!study.active || !RATINGS.includes(rating)) return;
            const topic = topics.find(t => String(t.id) === String(study.ids[study.index]));
            if (topic) {
                const today = todayStr();
                let count = Number.isFinite(topic.revisionCount) ? Math.max(0, Math.floor(topic.revisionCount)) : 0;
                if (rating === 'again') count = 0;
                else if (rating === 'hard') count = Math.max(0, count);
                else if (rating === 'good') count = Math.min(REVISION_INTERVALS.length, count + 1);
                else if (rating === 'easy') count = Math.min(REVISION_INTERVALS.length, count + 2);

                topic.revisionCount = count;
                topic.lastRevised = today;
                topic.nextDueDate = rating === 'hard'
                    ? addDays(today, REVISION_INTERVALS[0])
                    : calculateNextDue(today, count);

                saveToLocalStorage();
                cloudUpsert(topic);
                recordStudyDay();
                study.counts[rating] += 1;
                renderTopics();
                updateStats();
            }

            study.index++;
            study.revealed = false;
            renderStudy();
        }

        // Modal Controls
        let lastFocusedElement = null;

        function openModal(id = null) {
            const modal = document.getElementById('topic-modal');
            const form = document.getElementById('topic-form');
            const modalTitle = document.getElementById('modal-title');

            form.reset();
            if (id) {
                const topic = topics.find(t => t.id === id);
                if (topic) {
                    document.getElementById('topic-id').value = topic.id;
                    document.getElementById('topic-name').value = topic.title;
                    document.getElementById('topic-subject').value = topic.subject;
                    document.getElementById('topic-date').value = topic.lastRevised;
                    document.getElementById('topic-notes').value = topic.notes || '';
                    modalTitle.innerText = 'Edit Topic';
                }
            } else {
                document.getElementById('topic-id').value = '';
                document.getElementById('topic-date').value = todayStr();
                modalTitle.innerText = 'Add New Topic';
            }

            lastFocusedElement = document.activeElement;
            modal.classList.add('active');
            window.setTimeout(() => document.getElementById('topic-name').focus(), 0);
        }

        function closeModal() {
            const modal = document.getElementById('topic-modal');
            if (!modal.classList.contains('active')) return;
            modal.classList.remove('active');
            if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
                lastFocusedElement.focus();
            }
            lastFocusedElement = null;
        }

        // Save Form Input
        function saveTopic(e) {
            e.preventDefault();
            const id = document.getElementById('topic-id').value;
            const title = document.getElementById('topic-name').value;
            const subject = document.getElementById('topic-subject').value;
            const lastRevised = document.getElementById('topic-date').value;
            const notes = document.getElementById('topic-notes').value;

            let savedTopic = null;
            if (id) {
                const topic = topics.find(t => t.id === id);
                if (topic) {
                    topic.title = title;
                    topic.subject = subject;
                    topic.lastRevised = lastRevised;
                    topic.notes = notes;
                    topic.nextDueDate = calculateNextDue(lastRevised, topic.revisionCount);
                    savedTopic = topic;
                }
            } else {
                const newTopic = {
                    id: Date.now().toString(),
                    title,
                    subject,
                    lastRevised,
                    nextDueDate: calculateNextDue(lastRevised, 0),
                    revisionCount: 0,
                    notes
                };
                topics.push(newTopic);
                savedTopic = newTopic;
            }

            saveToLocalStorage();
            if (savedTopic) cloudUpsert(savedTopic);
            updateSubjectDropdowns();
            renderTopics();
            updateStats();
            closeModal();
        }

        function editTopic(id) {
            openModal(id);
        }

        function deleteTopic(id) {
            const index = topics.findIndex(t => t.id === id);
            if (index === -1) return;
            const removed = topics[index];
            topics.splice(index, 1);
            saveToLocalStorage();
            cloudDelete(removed.id);
            updateSubjectDropdowns();
            renderTopics();
            updateStats();

            showToast(`Deleted "${removed.title}".`, {
                label: 'Undo',
                onAction: () => {
                    topics.splice(index, 0, removed);
                    saveToLocalStorage();
                    cloudUpsert(removed);
                    updateSubjectDropdowns();
                    renderTopics();
                    updateStats();
                }
            });
        }

        // Toast notifications (with optional Undo action)
        let toastTimer = null;

        function showToast(message, action = null) {
            const region = document.getElementById('toast-region');
            if (!region) return;
            region.innerHTML = '';

            const toast = document.createElement('div');
            toast.className = 'toast';

            const msg = document.createElement('span');
            msg.className = 'toast-message';
            msg.textContent = message;
            toast.appendChild(msg);

            const dismiss = () => {
                clearTimeout(toastTimer);
                toast.classList.remove('visible');
                window.setTimeout(() => toast.remove(), 200);
            };

            if (action) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'btn btn-sm btn-secondary toast-action';
                btn.textContent = action.label;
                btn.addEventListener('click', () => {
                    dismiss();
                    action.onAction();
                });
                toast.appendChild(btn);
            }

            region.appendChild(toast);
            requestAnimationFrame(() => toast.classList.add('visible'));
            toastTimer = window.setTimeout(dismiss, 6000);
        }

        // Update Dashboard Analytics
        function updateStats() {
            const today = todayStr();
            
            const total = topics.length;
            const dueCount = topics.filter(t => t.nextDueDate <= today).length;
            const overdueCount = topics.filter(t => t.nextDueDate < today).length;
            const updatedCount = topics.filter(t => t.nextDueDate > today).length;
            const totalRevisions = topics.reduce((acc, curr) => acc + (Number(curr.revisionCount) || 0), 0);

            document.getElementById('stat-total').innerText = total;
            document.getElementById('stat-due').innerText = dueCount;
            document.getElementById('stat-overdue').innerText = overdueCount;
            document.getElementById('stat-updated').innerText = updatedCount;
            document.getElementById('stat-revisions').innerText = totalRevisions;
            updateStreakDisplay();
        }

        // Dynamic Subjects Filter & Suggestions
        function updateSubjectDropdowns() {
            const subjects = [...new Set(topics.map(t => t.subject))];
            
            // Filter dropdown
            const filterSelect = document.getElementById('subject-filter');
            const currentSelected = filterSelect.value;
            filterSelect.innerHTML = '<option value="all">All Subjects</option>' + 
                subjects.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
            filterSelect.value = subjects.includes(currentSelected) ? currentSelected : 'all';

            // Datalist suggestions in Modal
            const datalist = document.getElementById('subject-suggestions');
            datalist.innerHTML = subjects.map(s => `<option value="${escapeHtml(s)}">`).join('');
        }

        // Nav Filter handlers
        function syncNavState() {
            document.querySelectorAll('.tab-btn').forEach(btn => {
                btn.classList.toggle('active', btn.id === `tab-${currentFilter}`);
            });
            document.querySelectorAll('.mobile-nav-btn[data-filter]').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.filter === currentFilter);
            });
            document.querySelectorAll('.sidebar .nav-item[data-filter]').forEach(item => {
                item.classList.toggle('active', item.dataset.filter === currentFilter);
            });
        }

        function setFilter(filter) {
            currentFilter = filter;
            syncNavState();
            renderTopics();
        }

        function filterByNav(filter) {
            setFilter(filter);
        }

        function switchTab(tab) {
            if (tab === 'dashboard') {
                setFilter('all');
            }
        }

        function exportData() {
            const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(topics, null, 2));
            const downloadAnchor = document.createElement('a');
            downloadAnchor.setAttribute("href", dataStr);
            downloadAnchor.setAttribute("download", `revision_manager_backup_${todayStr()}.json`);
            document.body.appendChild(downloadAnchor);
            downloadAnchor.click();
            downloadAnchor.remove();
        }

        // Import JSON backup with validation (replaces current topics, Undo-able)
        function triggerImport() {
            document.getElementById('import-file').click();
        }

        function importData(event) {
            const file = event.target.files && event.target.files[0];
            event.target.value = '';
            if (!file) return;

            const reader = new FileReader();
            reader.onload = () => {
                let parsed;
                try {
                    parsed = JSON.parse(reader.result);
                } catch (e) {
                    showToast('Import failed: file is not valid JSON.');
                    return;
                }
                if (!Array.isArray(parsed)) {
                    showToast('Import failed: expected a JSON array of topics.');
                    return;
                }

                const seenIds = new Set();
                const validated = [];
                for (const raw of parsed) {
                    if (!raw || typeof raw !== 'object') continue;
                    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
                    const subject = typeof raw.subject === 'string' ? raw.subject.trim() : '';
                    const lastRevised = typeof raw.lastRevised === 'string' ? raw.lastRevised : '';
                    if (!title || !subject || !parseDateOnly(lastRevised)) continue;

                    const revisionCount = Number.isFinite(raw.revisionCount)
                        ? Math.max(0, Math.floor(raw.revisionCount))
                        : 0;
                    const nextDueDate = (typeof raw.nextDueDate === 'string' && parseDateOnly(raw.nextDueDate))
                        ? raw.nextDueDate
                        : calculateNextDue(lastRevised, revisionCount);

                    let id = raw.id != null ? String(raw.id) : '';
                    if (!id || seenIds.has(id)) id = `${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
                    seenIds.add(id);

                    validated.push({
                        id,
                        title,
                        subject,
                        lastRevised,
                        nextDueDate,
                        revisionCount,
                        notes: typeof raw.notes === 'string' ? raw.notes : ''
                    });
                }

                if (validated.length === 0) {
                    showToast('Import failed: no valid topics found.');
                    return;
                }

                const previousTopics = topics;
                topics = validated;
                saveToLocalStorage();
                updateSubjectDropdowns();
                renderTopics();
                updateStats();
                cloudReplaceIfNeeded();

                showToast(`Imported ${validated.length} topic${validated.length === 1 ? '' : 's'}.`, {
                    label: 'Undo',
                    onAction: () => {
                        topics = previousTopics;
                        saveToLocalStorage();
                        updateSubjectDropdowns();
                        renderTopics();
                        updateStats();
                        cloudReplaceIfNeeded();
                    }
                });
            };
            reader.onerror = () => showToast('Import failed: could not read the file.');
            reader.readAsText(file);
        }

        function getSubjectHue(subject) {
            let hash = 0;
            const str = subject || '';
            for (let i = 0; i < str.length; i++) {
                hash = str.charCodeAt(i) + ((hash << 5) - hash);
                hash |= 0;
            }
            return Math.abs(hash) % 360;
        }

        function escapeHtml(str) {
            if (str === null || str === undefined || str === '') return '';
            return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
        }
