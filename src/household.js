import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase.js';

let membersCache = [];
let activeSession = null;

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function roleLabel(role) {
  return ({admin:'Administrateur', member:'Membre', reader:'Lecteur'})[role] || 'Rôle inconnu';
}
function joinedDate(value) {
  if (!value) return 'Date inconnue';
  const date = value.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date inconnue' : new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'long',year:'numeric'}).format(date);
}
function memberCard(member, session) {
  const isSelf = member.uid === session.user?.uid;
  const canManage = session.role === 'admin' && !isSelf;
  return `<article class="member-card">
    <div class="member-avatar">${escapeHtml((member.email || member.uid || '?').slice(0,1).toUpperCase())}</div>
    <div class="member-main"><h4>${escapeHtml(member.email || 'Adresse e-mail indisponible')}${isSelf ? ' <span class="member-you">(vous)</span>' : ''}</h4><p>Depuis le ${escapeHtml(joinedDate(member.joinedAt))}</p></div>
    <div class="member-role"><span class="role-pill role-${escapeHtml(member.role)}">${escapeHtml(roleLabel(member.role))}</span>
      ${canManage ? `<label class="member-role-select"><span>Modifier le rôle</span><select data-member-role="${escapeHtml(member.uid)}"><option value="admin" ${member.role==='admin'?'selected':''}>Administrateur</option><option value="member" ${member.role==='member'?'selected':''}>Membre</option><option value="reader" ${member.role==='reader'?'selected':''}>Lecteur</option></select></label><div class="member-actions"><button class="secondary-btn" data-action="save-member-role" data-member-id="${escapeHtml(member.uid)}">Enregistrer</button><button class="danger-btn" data-action="remove-member" data-member-id="${escapeHtml(member.uid)}">Supprimer du foyer</button></div>` : ''}
    </div>
  </article>`;
}
export async function renderHousehold(session) {
  activeSession = session;
  const host = document.querySelector('#page-body');
  if (!host) return;
  host.innerHTML = '<section class="panel loading-panel">Chargement des membres du foyer…</section>';
  try {
    if (!session.householdId) throw new Error('Aucun foyer actif dans votre session. Reconnectez-vous.');
    const snapshot = await getDocs(collection(db,'households',session.householdId,'members'));
    if (!document.querySelector('#page-body')) return;
    membersCache = snapshot.docs.map(item => ({id:item.id, ...item.data(), uid:item.data().uid || item.id}))
      .sort((a,b) => (a.role === 'admin' ? -1 : 0) - (b.role === 'admin' ? -1 : 0) || String(a.email || '').localeCompare(String(b.email || ''),'fr'));
    const admins = membersCache.filter(member => member.role === 'admin').length;
    host.innerHTML = `
      <section class="member-summary">
        <div><strong>${membersCache.length}</strong><span>${membersCache.length > 1 ? 'personnes dans le foyer' : 'personne dans le foyer'}</span></div>
        <div><strong>${admins}</strong><span>${admins > 1 ? 'administrateurs' : 'administrateur'}</span></div>
      </section>
      <section class="panel member-info-panel"><div class="form-section-heading"><div><p class="eyebrow">ESPACE PARTAGÉ</p><h3>Les membres de votre foyer</h3></div><span class="soft-tag">${session.role === 'admin' ? 'Gestion des accès' : 'Consultation'}</span></div>
        <p class="muted member-help">${session.role === 'admin' ? 'Vous pouvez modifier le rôle des autres membres ou leur retirer l’accès au foyer.' : 'Vous pouvez consulter les personnes qui ont accès à cet espace.'}</p>
        <div class="member-list">${membersCache.length ? membersCache.map(member => memberCard(member,session)).join('') : '<div class="empty-members">Aucun membre trouvé.</div>'}</div>
      </section>
      <section class="panel member-invite-note"><div class="form-section-heading"><div><p class="eyebrow">INVITATION SÉCURISÉE</p><h3>Inviter une personne</h3></div></div><p>Générez un lien nominatif à envoyer depuis votre messagerie. La personne devra utiliser cette adresse e-mail et la vérifier avant de rejoindre le foyer.</p><form id="member-invite-form" class="member-invite-form"><label>Adresse e-mail<input name="email" type="email" required maxlength="254" placeholder="noemie@exemple.fr"></label><label>Rôle<select name="role"><option value="member">Membre</option><option value="reader">Lecteur</option></select></label><button class="primary-btn" type="submit">Générer le lien d’invitation</button><p id="member-invite-message" class="auth-message" aria-live="polite"></p></form><div id="member-invite-result"></div></section>`;

  } catch (error) {
    host.innerHTML = `<section class="panel error-panel"><h3>Impossible de charger les membres</h3><p>${escapeHtml(error.message)}</p><button class="secondary-btn" data-action="retry-household">Réessayer</button></section>`;
  }
}
export async function handleHouseholdAction(action, session) {
  const type = action.dataset.action;
  if (type === 'retry-household') return renderHousehold(session);
  if (session.role !== 'admin') return alert('Seul un administrateur peut gérer les accès.');
  const memberId = action.dataset.memberId;
  const member = membersCache.find(item => item.uid === memberId);
  if (!member) return;
  if (memberId === session.user?.uid) return alert('Vous ne pouvez pas modifier ou retirer votre propre accès depuis cette page.');
  if (type === 'save-member-role') {
    const select = document.querySelector(`[data-member-role="${CSS.escape(memberId)}"]`);
    const role = select?.value;
    if (!['admin','member','reader'].includes(role)) return;
    if (role === member.role) return;
    if (member.role === 'admin' && role !== 'admin' && membersCache.filter(item => item.role === 'admin').length <= 1) {
      return alert('Le foyer doit conserver au moins un administrateur.');
    }
    try {
      await updateDoc(doc(db,'households',session.householdId,'members',memberId),{role,updatedAt:serverTimestamp()});
      await renderHousehold(session);
    } catch (error) { alert(`Modification du rôle impossible : ${error.message}`); }
  }
  if (type === 'remove-member') {
    if (member.role === 'admin' && membersCache.filter(item => item.role === 'admin').length <= 1) {
      return alert('Le foyer doit conserver au moins un administrateur.');
    }
    if (!confirm(`Supprimer ${member.email || 'ce membre'} du foyer ? Cette personne perdra immédiatement l’accès aux données partagées. Son compte Home Manager ne sera pas supprimé.`)) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db,'households',session.householdId,'members',memberId));
      batch.update(doc(db,'users',memberId),{householdId:null,removedAt:serverTimestamp()});
      await batch.commit();
      await renderHousehold(session);
    } catch (error) { alert(`Suppression du membre impossible : ${error.message}`); }
  }
}

document.addEventListener('submit', async event => {
  if (event.target?.id !== 'member-invite-form') return;
  event.preventDefault();
  const form = event.target;
  const session = activeSession;
  if (!session?.householdId || session.role !== 'admin') return;
  const data = new FormData(form);
  const email = String(data.get('email') || '').trim().toLowerCase();
  const role = String(data.get('role') || 'member');
  const message = document.querySelector('#member-invite-message');
  const result = document.querySelector('#member-invite-result');
  const button = form.querySelector('button[type="submit"]');
  if (!email || !['member','reader'].includes(role)) return;
  button.disabled = true; button.textContent = 'Création…';
  try {
    if (membersCache.some(item => String(item.email || '').toLowerCase() === email)) throw new Error('Cette adresse e-mail appartient déjà à un membre du foyer.');
    const ref = await addDoc(collection(db,'households',session.householdId,'invitations'), {
      email, role, createdBy: session.user.uid, createdAt: serverTimestamp()
    });
    const url = new URL(window.location.href);
    url.searchParams.set('invitation', ref.id);
    url.searchParams.set('household', session.householdId);
    result.innerHTML = `<div class="invite-link-box"><p>Invitation créée pour <b>${escapeHtml(email)}</b>.</p><input id="generated-invite-link" readonly value="${escapeHtml(url.toString())}"><button type="button" class="secondary-btn" data-action="copy-invite-link">Copier le lien</button><p class="muted">Envoyez ce lien à la personne invitée. Il est nominatif et ne peut être utilisé que par cette adresse vérifiée.</p></div>`;
    message.textContent = 'Lien prêt à être envoyé.'; message.className = 'auth-message success';
    form.reset();
  } catch (error) {
    message.textContent = error.message || 'Impossible de créer l’invitation.'; message.className = 'auth-message error';
  } finally { button.disabled = false; button.textContent = 'Générer le lien d’invitation'; }
});
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action="copy-invite-link"]');
  if (!button) return;
  const input = document.querySelector('#generated-invite-link');
  if (!input) return;
  try { await navigator.clipboard.writeText(input.value); button.textContent = 'Lien copié'; }
  catch { input.focus(); input.select(); document.execCommand('copy'); button.textContent = 'Lien copié'; }
});
