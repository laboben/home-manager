import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from './firebase.js';

const collections = ['rooms', 'equipment', 'tasks', 'expenses', 'projects', 'documents', 'journal', 'members', 'settings'];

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
    <section class="panel settings-card">
      <div class="settings-card-heading"><span class="settings-card-icon">▣</span><div><h3>Sauvegarde des données</h3><p class="muted">Téléchargez une copie complète des informations de votre foyer au format JSON.</p></div></div>
      ${isAdmin ? `
        <div class="settings-backup-info"><strong>Contenu de la sauvegarde</strong><p>Logement, pièces, équipements, entretien, dépenses, budgets, projets, documents, journal et membres du foyer.</p><small>La sauvegarde est générée à la demande. Elle ne modifie aucune donnée dans votre compte.</small></div>
        <button class="primary-btn settings-export-btn" type="button" data-action="export-household-backup">↓ Télécharger la sauvegarde</button>
        <p id="backup-status" class="settings-status" role="status" aria-live="polite"></p>
      ` : '<p class="settings-readonly-note">Seul un administrateur du foyer peut exporter une sauvegarde complète.</p>'}
    </section>
    <section class="panel settings-card">
      <div class="settings-card-heading"><span class="settings-card-icon">☁</span><div><h3>Stockage et confidentialité</h3><p class="muted">Vos données restent dans votre espace Firebase privé.</p></div></div>
      <ul class="settings-points"><li>La sauvegarde est préparée directement dans votre navigateur.</li><li>Aucun fichier n’est envoyé à un service externe.</li><li>Conservez le fichier téléchargé dans un endroit sûr : il contient des informations personnelles sur votre foyer.</li></ul>
    </section>
    <section class="panel settings-card settings-about">
      <div><h3>Home Manager</h3><p class="muted">Votre maison, simplement organisée.</p></div><span class="soft-tag">Version 0.2.0</span>
    </section>`;
}

export async function handleSettingsAction(action, session = {}) {
  if (action.dataset.action !== 'export-household-backup') return;
  const status = document.querySelector('#backup-status');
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
