import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { db } from './firebase.js';

const collections = ['rooms', 'equipment', 'tasks', 'expenses', 'projects', 'documents', 'journal', 'members', 'settings'];
const restorableCollections = ['rooms', 'equipment', 'tasks', 'expenses', 'projects', 'documents', 'journal', 'settings'];
let pendingRestore = null;

function escapeHtml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function serializable(value) {
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value?.toDate === 'function') return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(serializable);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializable(item)]));
  }
  return value;
}

function snapshotRows(snapshot) {
  return snapshot.docs.map(item => ({ id: item.id, ...serializable(item.data()) }));
}

export function renderSettings(session = {}) {
  const isAdmin = session.role === 'admin';
  return `
    <section class="settings-intro panel">
      <div class="settings-intro-icon">⚙</div>
      <div><p class="eyebrow">PERSONNALISATION & SÉCURITÉ</p><h2>Paramètres de Home Manager</h2>
      <p class="muted">Gérez vos données et conservez une copie de votre espace familial.</p></div>
    </section>
    <section class="panel settings-card settings-collapsible-card">
      <details class="settings-collapsible">
        <summary class="settings-collapsible-summary"><span class="settings-card-icon">◐</span><span class="settings-collapsible-title"><strong>Apparence de l’application</strong><small>Choisissez le thème utilisé sur cet appareil.</small></span><span class="settings-collapsible-chevron" aria-hidden="true">⌄</span></summary>
        <div class="settings-collapsible-content">
      <label class="form-field settings-preference-field" for="app-theme-select"><span>Thème</span>
        <select id="app-theme-select" name="theme">
          <option value="system" ${(localStorage.getItem('hm-theme') || 'system') === 'system' ? 'selected' : ''}>Automatique (selon le téléphone)</option>
          <option value="light" ${localStorage.getItem('hm-theme') === 'light' ? 'selected' : ''}>Clair</option>
          <option value="dark" ${localStorage.getItem('hm-theme') === 'dark' ? 'selected' : ''}>Sombre</option>
        </select>
      </label>
      <p class="settings-preference-note">Ce réglage est enregistré uniquement sur cet appareil. Il ne modifie pas l’apparence des autres membres du foyer.</p>
        </div>
      </details>
    </section>
    <section class="panel settings-card dashboard-settings-card" id="dashboard-preferences-card">
      <details class="settings-collapsible">
        <summary class="settings-collapsible-summary"><span class="settings-card-icon">▦</span><span class="settings-collapsible-title"><strong>Mon tableau de bord</strong><small>Choisissez les rubriques visibles et leur ordre d’affichage.</small></span><span class="settings-collapsible-chevron" aria-hidden="true">⌄</span></summary>
        <div class="settings-collapsible-content">
      <form id="dashboard-preferences-form">
        <div class="dashboard-preference-list">
          <div class="dashboard-preference-row" data-dashboard-row="metrics">
            <label class="settings-check-row"><input type="checkbox" name="show-metrics" checked><span><strong>Indicateurs clés</strong><small>Pièces, équipements, tâches et dépenses</small></span></label>
            <div class="dashboard-order-actions"><button type="button" class="secondary-btn" data-dashboard-move="up" aria-label="Monter Indicateurs clés">↑</button><button type="button" class="secondary-btn" data-dashboard-move="down" aria-label="Descendre Indicateurs clés">↓</button></div>
          </div><div class="dashboard-preference-row" data-dashboard-row="quick">
            <label class="settings-check-row"><input type="checkbox" name="show-quick" checked><span><strong>Actions rapides</strong><small>Accès direct aux principales actions</small></span></label>
            <div class="dashboard-order-actions"><button type="button" class="secondary-btn" data-dashboard-move="up" aria-label="Monter Actions rapides">↑</button><button type="button" class="secondary-btn" data-dashboard-move="down" aria-label="Descendre Actions rapides">↓</button></div>
          </div><div class="dashboard-preference-row" data-dashboard-row="homeTasks">
            <label class="settings-check-row"><input type="checkbox" name="show-homeTasks" checked><span><strong>Logement et prochaines échéances</strong><small>Fiche logement et tâches à venir</small></span></label>
            <div class="dashboard-order-actions"><button type="button" class="secondary-btn" data-dashboard-move="up" aria-label="Monter Logement et prochaines échéances">↑</button><button type="button" class="secondary-btn" data-dashboard-move="down" aria-label="Descendre Logement et prochaines échéances">↓</button></div>
          </div><div class="dashboard-preference-row" data-dashboard-row="budgetProjects">
            <label class="settings-check-row"><input type="checkbox" name="show-budgetProjects" checked><span><strong>Budget et projets</strong><small>Dépenses sur 12 mois et projets à suivre</small></span></label>
            <div class="dashboard-order-actions"><button type="button" class="secondary-btn" data-dashboard-move="up" aria-label="Monter Budget et projets">↑</button><button type="button" class="secondary-btn" data-dashboard-move="down" aria-label="Descendre Budget et projets">↓</button></div>
          </div><div class="dashboard-preference-row" data-dashboard-row="deadlines">
            <label class="settings-check-row"><input type="checkbox" name="show-deadlines" checked><span><strong>Garanties et documents</strong><small>Échéances des équipements et documents</small></span></label>
            <div class="dashboard-order-actions"><button type="button" class="secondary-btn" data-dashboard-move="up" aria-label="Monter Garanties et documents">↑</button><button type="button" class="secondary-btn" data-dashboard-move="down" aria-label="Descendre Garanties et documents">↓</button></div>
          </div><div class="dashboard-preference-row" data-dashboard-row="journal">
            <label class="settings-check-row"><input type="checkbox" name="show-journal" checked><span><strong>Activités récentes</strong><small>Derniers événements du journal</small></span></label>
            <div class="dashboard-order-actions"><button type="button" class="secondary-btn" data-dashboard-move="up" aria-label="Monter Activités récentes">↑</button><button type="button" class="secondary-btn" data-dashboard-move="down" aria-label="Descendre Activités récentes">↓</button></div>
          </div>
        </div>
        <p class="settings-preference-note">Ces préférences sont personnelles et enregistrées sur cet appareil, pour ce compte uniquement.</p>
        <button class="primary-btn settings-save-preferences" type="submit">Enregistrer mon tableau de bord</button>
        <p id="dashboard-preferences-status" class="settings-status" role="status" aria-live="polite"></p>
      </form>
        </div>
      </details>
    </section>
    <section class="panel settings-card settings-collapsible-card" id="notification-preferences-card">
      <details class="settings-collapsible">
        <summary class="settings-collapsible-summary"><span class="settings-card-icon">♧</span><span class="settings-collapsible-title"><strong>Centre de notifications</strong><small>Choisissez les alertes affichées à tous les membres du foyer.</small></span><span class="settings-collapsible-chevron" aria-hidden="true">⌄</span></summary>
        <div class="settings-collapsible-content">
      <form id="notification-preferences-form" class="notification-preferences-form">
        <label class="settings-check-row"><input type="checkbox" name="enabled" checked><span><strong>Activer le centre de notifications</strong><small>Masquer toutes les alertes si cette option est désactivée.</small></span></label>
        <div class="settings-preference-options">
          <label class="settings-check-row"><input type="checkbox" name="tasks" checked><span><strong>Entretien et tâches</strong><small>Retards et échéances à venir.</small></span></label>
          <label class="settings-check-row"><input type="checkbox" name="warranties" checked><span><strong>Garanties des équipements</strong><small>Garanties arrivant à expiration.</small></span></label>
          <label class="settings-check-row"><input type="checkbox" name="documents" checked><span><strong>Documents</strong><small>Documents arrivant à expiration.</small></span></label>
          <label class="settings-check-row"><input type="checkbox" name="budgets" checked><span><strong>Budgets mensuels</strong><small>Alerte à partir de 80 % du plafond.</small></span></label>
        </div>
        <label class="form-field settings-preference-field" for="notification-lead-days"><span>Anticipation des échéances</span>
          <select id="notification-lead-days" name="leadDays"><option value="7">7 jours</option><option value="15">15 jours</option><option value="30" selected>30 jours</option></select>
        </label>
        ${isAdmin ? '<button class="primary-btn settings-save-preferences" type="submit">Enregistrer les préférences</button>' : '<p class="settings-readonly-note">Seul un administrateur peut modifier les préférences communes du foyer.</p>'}
        <p id="notification-preferences-status" class="settings-status" role="status" aria-live="polite"></p>
      </form>
        </div>
      </details>
    </section>
    <section class="panel settings-card settings-collapsible-card">
      <details class="settings-collapsible">
        <summary class="settings-collapsible-summary"><span class="settings-card-icon">▣</span><span class="settings-collapsible-title"><strong>Sauvegarde des données</strong><small>Téléchargez une copie complète des informations de votre foyer au format JSON.</small></span><span class="settings-collapsible-chevron" aria-hidden="true">⌄</span></summary>
        <div class="settings-collapsible-content">
      ${isAdmin ? `
        <div class="settings-backup-info"><strong>Contenu de la sauvegarde</strong><p>Logement, pièces, équipements, entretien, dépenses, budgets, projets, documents, journal et membres du foyer.</p><small>La sauvegarde est générée à la demande. Elle ne modifie aucune donnée dans votre compte.</small></div>
        <button class="primary-btn settings-export-btn" type="button" data-action="export-household-backup">↓ Télécharger la sauvegarde</button>
        <p id="backup-status" class="settings-status" role="status" aria-live="polite"></p>
        <div class="settings-restore-divider"></div>
        <div class="settings-card-heading"><span class="settings-card-icon">↥</span><div><h3>Restaurer une sauvegarde</h3><p class="muted">Importer les données d’un fichier JSON Home Manager.</p></div></div>
        <label class="settings-file-label" for="backup-file">Choisir un fichier de sauvegarde</label>
        <input id="backup-file" class="settings-file-input" type="file" accept=".json,application/json">
        <div id="restore-preview" class="settings-restore-preview" hidden></div>
        <button class="primary-btn settings-restore-btn" id="restore-backup-button" type="button" data-action="restore-household-backup" disabled>Restaurer les données sélectionnées</button>
        <p id="restore-status" class="settings-status" role="status" aria-live="polite"></p>
      ` : '<p class="settings-readonly-note">Seul un administrateur du foyer peut exporter une sauvegarde complète.</p>'}
        </div>
      </details>
    </section>
    <section class="panel settings-card">
      <div class="settings-card-heading"><span class="settings-card-icon">☁</span><div><h3>Stockage et confidentialité</h3><p class="muted">Vos données restent dans votre espace Firebase privé.</p></div></div>
      <ul class="settings-points"><li>La sauvegarde est préparée directement dans votre navigateur.</li><li>Aucun fichier n’est envoyé à un service externe.</li><li>Conservez le fichier téléchargé dans un endroit sûr : il contient des informations personnelles sur votre foyer.</li></ul>
    </section>
    <section class="panel settings-card settings-about">
      <div><h3>Home Manager</h3><p class="muted">Votre maison, simplement organisée.</p></div><span class="soft-tag">Version 0.2.0</span>
    </section>`;
}

export async function handleSettingsFileChange(file, session = {}) {
  pendingRestore = null;
  const preview = document.querySelector('#restore-preview');
  const button = document.querySelector('#restore-backup-button');
  const status = document.querySelector('#restore-status');
  if (button) button.disabled = true;
  if (!file) { if (preview) preview.hidden = true; return; }
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('Le fichier dépasse la limite de 10 Mo.');
    const backup = JSON.parse(await file.text());
    if (backup.format !== 'home-manager-backup' || backup.formatVersion !== 1 || !backup.data || typeof backup.data !== 'object') {
      throw new Error('Ce fichier ne correspond pas à une sauvegarde Home Manager reconnue.');
    }
    if (!session.householdId || backup.household?.id !== session.householdId) {
      throw new Error('Cette sauvegarde ne correspond pas au foyer actuellement connecté.');
    }
    for (const name of restorableCollections) {
      if (name === 'settings') {
        if (backup.data.settings !== undefined && (!Array.isArray(backup.data.settings) || backup.data.settings.some(row => !row || typeof row.id !== 'string' || !row.id || row.id.includes('/')))) throw new Error('La section des paramètres est invalide.');
      } else if (backup.data[name] !== undefined && (!Array.isArray(backup.data[name]) || backup.data[name].some(row => !row || typeof row.id !== 'string' || !row.id || row.id.includes('/') || typeof row !== 'object'))) {
        throw new Error('La section « ' + name + ' » est invalide.');
      }
    }
    if (backup.data.profile !== null && backup.data.profile !== undefined && (typeof backup.data.profile !== 'object' || Array.isArray(backup.data.profile))) throw new Error('La fiche du logement est invalide.');
    pendingRestore = backup;
    const counts = restorableCollections.reduce((sum, name) => sum + (Array.isArray(backup.data[name]) ? backup.data[name].length : 0), 0);
    if (preview) {
      preview.hidden = false;
      preview.innerHTML = '<strong>Fichier vérifié : ' + escapeHtml(file.name) + '</strong><p>Foyer : ' + escapeHtml(backup.household?.name || 'Mon foyer') + '</p><p>' + counts + ' enregistrement(s) à importer dans ' + restorableCollections.length + ' rubriques.</p><small>Les éléments existants portant le même identifiant seront mis à jour. Les autres seront conservés. Les membres et leurs accès ne seront jamais modifiés.</small>';
    }
    if (button) button.disabled = false;
    if (status) status.textContent = 'Fichier valide. Vérifiez le récapitulatif avant de lancer la restauration.';
  } catch (error) {
    if (preview) { preview.hidden = false; preview.textContent = error.message; }
    if (status) status.textContent = 'Import impossible.';
  }
}

export async function handleSettingsAction(action, session = {}) {
  if (!['export-household-backup', 'restore-household-backup'].includes(action.dataset.action)) return;
  const restoring = action.dataset.action === 'restore-household-backup';
  const status = document.querySelector(restoring ? '#restore-status' : '#backup-status');
  const button = action;
  if (session.role !== 'admin') {
    if (status) status.textContent = 'Cette action est réservée aux administrateurs.';
    return;
  }
  const householdId = session.householdId;
  if (!householdId) {
    if (status) status.textContent = 'Aucun foyer actif.';
    return;
  }
  if (restoring) {
    if (!pendingRestore) { if (status) status.textContent = 'Sélectionnez d’abord un fichier valide.'; return; }
    const confirmed = window.confirm('Confirmer la restauration ? Les éléments portant le même identifiant seront mis à jour. Les autres données actuelles seront conservées. Les membres et leurs accès ne seront pas modifiés.');
    if (!confirmed) return;
    button.disabled = true;
    button.textContent = 'Restauration en cours…';
    try {
      const backup = pendingRestore;
      const base = ['households', householdId];
      let restored = 0;
      if (backup.data.profile) { await setDoc(doc(db, ...base, 'profile', 'main'), backup.data.profile, { merge: true }); restored++; }
      for (const name of restorableCollections) {
        const rows = Array.isArray(backup.data[name]) ? backup.data[name] : [];
        for (let i = 0; i < rows.length; i += 20) {
          await Promise.all(rows.slice(i, i + 20).map(row => setDoc(doc(db, ...base, name, row.id), Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'id')), { merge: true })));
          restored += rows.slice(i, i + 20).length;
        }
      }
      if (status) status.textContent = 'Restauration terminée : ' + restored + ' élément(s) importé(s). Les données non présentes dans la sauvegarde ont été conservées.';
      pendingRestore = null;
      const fileInput = document.querySelector('#backup-file'); if (fileInput) fileInput.value = '';
      const preview = document.querySelector('#restore-preview'); if (preview) preview.hidden = true;
    } catch (error) {
      if (status) status.textContent = 'Restauration interrompue : ' + error.message + '. Certaines données ont peut-être déjà été importées.';
    } finally {
      button.disabled = true;
      button.textContent = 'Restaurer les données sélectionnées';
    }
    return;
  }
  button.disabled = true;
  button.textContent = 'Préparation de la sauvegarde…';
  if (status) status.textContent = 'Récupération des données du foyer…';
  try {
    const base = ['households', householdId];
    const [householdSnap, profileSnap, ...snapshots] = await Promise.all([
      getDoc(doc(db, ...base)),
      getDoc(doc(db, ...base, 'profile', 'main')),
      ...collections.map(name => getDocs(collection(db, ...base, name)))
    ]);
    const data = {};
    collections.forEach((name, index) => { data[name] = snapshotRows(snapshots[index]); });
    data.profile = profileSnap.exists() ? serializable(profileSnap.data()) : null;
    const backup = {
      format: 'home-manager-backup',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      household: { id: householdId, name: session.householdName || householdSnap.data()?.name || 'Mon foyer', details: householdSnap.exists() ? serializable(householdSnap.data()) : null },
      data
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const date = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = 'home-manager-sauvegarde-' + date + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (status) status.textContent = 'Sauvegarde téléchargée avec succès. Conservez ce fichier dans un endroit sûr.';
  } catch (error) {
    if (status) status.textContent = 'Échec de la sauvegarde : ' + error.message;
  } finally {
    button.disabled = false;
    button.textContent = '↓ Télécharger la sauvegarde';
  }
}

export async function loadNotificationPreferences(session = {}) {
  const form = document.querySelector('#notification-preferences-form');
  if (!form || !session.householdId) return;
  try {
    const snap = await getDoc(doc(db, 'households', session.householdId, 'settings', 'notificationPreferences'));
    const prefs = snap.exists() ? snap.data() : {};
    for (const name of ['enabled','tasks','warranties','documents','budgets']) {
      const input = form.elements.namedItem(name);
      if (input) input.checked = prefs[name] !== false;
    }
    const lead = form.elements.namedItem('leadDays');
    if (lead) lead.value = ['7','15','30'].includes(String(prefs.leadDays)) ? String(prefs.leadDays) : '30';
    if (session.role !== 'admin') form.querySelectorAll('input,select').forEach(input => input.disabled = true);
  } catch (error) {
    const status = document.querySelector('#notification-preferences-status');
    if (status) status.textContent = 'Impossible de charger les préférences : ' + error.message;
  }
}
export async function saveNotificationPreferences(form, session = {}) {
  const status = document.querySelector('#notification-preferences-status');
  if (session.role !== 'admin' || !session.householdId) {
    if (status) status.textContent = 'Action réservée aux administrateurs.';
    return;
  }
  const value = name => Boolean(form.elements.namedItem(name)?.checked);
  const leadDays = Number(form.elements.namedItem('leadDays')?.value || 30);
  const button = form.querySelector('button[type="submit"]');
  if (button) { button.disabled = true; button.textContent = 'Enregistrement…'; }
  try {
    await setDoc(doc(db, 'households', session.householdId, 'settings', 'notificationPreferences'), {
      enabled: value('enabled'), tasks: value('tasks'), warranties: value('warranties'),
      documents: value('documents'), budgets: value('budgets'),
      leadDays: [7,15,30].includes(leadDays) ? leadDays : 30,
      updatedAt: new Date().toISOString(), updatedBy: session.user?.uid || ''
    }, { merge: true });
    if (status) status.textContent = 'Préférences enregistrées pour tout le foyer.';
    window.dispatchEvent(new CustomEvent('home-manager-notifications-refresh'));
  } catch (error) {
    if (status) status.textContent = 'Échec de l’enregistrement : ' + error.message;
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Enregistrer les préférences'; }
  }
}

const dashboardSections = ['metrics','quick','homeTasks','budgetProjects','deadlines','journal'];
function dashboardPreferenceKey(session) { return 'hm-dashboard-' + String(session.user?.uid || 'guest'); }
export function loadDashboardPreferences(session = {}) {
  const form = document.querySelector('#dashboard-preferences-form');
  if (!form) return;
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(dashboardPreferenceKey(session)) || '{}') || {}; } catch {}
  const visible = prefs.visible || {};
  dashboardSections.forEach(id => {
    const input = form.elements.namedItem('show-' + id);
    if (input) input.checked = visible[id] !== false;
  });
  const order = Array.isArray(prefs.order) ? prefs.order.filter(id => dashboardSections.includes(id)) : [];
  const normalized = [...order, ...dashboardSections.filter(id => !order.includes(id))];
  const list = form.querySelector('.dashboard-preference-list');
  normalized.forEach(id => { const row = list?.querySelector('[data-dashboard-row="' + id + '"]'); if (row) list.appendChild(row); });
  updateDashboardMoveButtons(form);
}
function updateDashboardMoveButtons(form) {
  const rows = [...form.querySelectorAll('[data-dashboard-row]')];
  rows.forEach((row,index) => {
    const up = row.querySelector('[data-dashboard-move="up"]');
    const down = row.querySelector('[data-dashboard-move="down"]');
    if (up) up.disabled = index === 0;
    if (down) down.disabled = index === rows.length - 1;
  });
}
export function moveDashboardPreference(button) {
  const row = button.closest('[data-dashboard-row]');
  const form = button.closest('#dashboard-preferences-form');
  if (!row || !form) return;
  if (button.dataset.dashboardMove === 'up' && row.previousElementSibling) row.parentNode.insertBefore(row,row.previousElementSibling);
  if (button.dataset.dashboardMove === 'down' && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling,row);
  updateDashboardMoveButtons(form);
}
export function saveDashboardPreferences(form, session = {}) {
  const status = document.querySelector('#dashboard-preferences-status');
  const visible = {};
  dashboardSections.forEach(id => { visible[id] = Boolean(form.elements.namedItem('show-' + id)?.checked); });
  const order = [...form.querySelectorAll('[data-dashboard-row]')].map(row => row.dataset.dashboardRow);
  try {
    localStorage.setItem(dashboardPreferenceKey(session), JSON.stringify({visible,order}));
    if (status) status.textContent = 'Votre tableau de bord a été personnalisé.';
    window.dispatchEvent(new CustomEvent('home-manager-dashboard-preferences-changed'));
  } catch (error) {
    if (status) status.textContent = 'Impossible d’enregistrer ces préférences : ' + error.message;
  }
}
