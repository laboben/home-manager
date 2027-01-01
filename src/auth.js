import { createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc, collection, writeBatch, serverTimestamp } from 'firebase/firestore';
import { auth, db, firebaseConfigured } from './firebase.js';

const root = document.querySelector('#app');
let mode = 'login';
let busy = false;

function escapeHtml(value='') {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function message(text, type='error') {
  const node = document.querySelector('#auth-message');
  if (node) { node.textContent = text; node.className = 'auth-message ' + type; }
}
function shell(content) {
  root.innerHTML = `<main class="auth-shell"><section class="auth-card"><div class="auth-brand"><span class="auth-mark">⌂</span><div><b>home<span>manager</span></b><small>LA MAISON BIEN ORGANISÉE</small></div></div>${content}<p class="auth-foot">Vos informations restent privées et accessibles aux membres autorisés de votre foyer.</p></section></main>`;
}
function renderForm() {
  shell(`<p class="eyebrow">VOTRE ESPACE PERSONNEL</p><h1>${mode==='login'?'Bon retour chez vous':'Créer votre compte'}</h1><p class="auth-subtitle">${mode==='login'?'Connectez-vous pour retrouver votre maison.':'Commencez par créer votre accès personnel à Home Manager.'}</p><form id="auth-form"><label>Adresse e-mail<input name="email" type="email" autocomplete="email" required placeholder="vous@exemple.fr"></label><label>Mot de passe<input name="password" type="password" minlength="8" autocomplete="${mode==='login'?'current-password':'new-password'}" required placeholder="8 caractères minimum"></label>${mode==='register'?'<label>Confirmer le mot de passe<input name="confirm" type="password" minlength="8" autocomplete="new-password" required placeholder="Retapez le mot de passe"></label>':''}<button class="auth-submit" type="submit">${mode==='login'?'Se connecter':'Créer mon compte'}</button><p id="auth-message" class="auth-message" aria-live="polite"></p></form><div class="auth-links">${mode==='login'?'<button type="button" data-auth="reset">Mot de passe oublié ?</button>':''}<button type="button" data-auth="switch">${mode==='login'?'Créer un compte':'J’ai déjà un compte'}</button></div>`);
  document.querySelector('#auth-form').addEventListener('submit', submit);
}
async function submit(event) {
  event.preventDefault(); if (busy) return;
  const form = new FormData(event.currentTarget);
  const email = String(form.get('email')||'').trim().toLowerCase();
  const password = String(form.get('password')||'');
  busy = true;
  const button = event.currentTarget.querySelector('button[type=submit]');
  button.disabled = true; button.textContent = 'Veuillez patienter…';
  try {
    if (mode === 'register') {
      if (password !== form.get('confirm')) throw new Error('Les deux mots de passe ne correspondent pas.');
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await sendEmailVerification(credential.user);
      renderVerification(credential.user);
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (error) {
    const known = {'auth/email-already-in-use':'Cette adresse e-mail possède déjà un compte.','auth/invalid-email':'Adresse e-mail invalide.','auth/weak-password':'Le mot de passe doit contenir au moins 8 caractères.','auth/invalid-credential':'Adresse e-mail ou mot de passe incorrect.','auth/too-many-requests':'Trop de tentatives. Réessayez plus tard.'};
    message(known[error.code] || error.message || 'Une erreur est survenue.');
    button.disabled = false; button.textContent = mode==='login'?'Se connecter':'Créer mon compte';
  } finally { busy = false; }
}
function renderVerification(user) {
  shell(`<p class="eyebrow">DERNIÈRE ÉTAPE</p><h1>Vérifiez votre adresse e-mail</h1><p class="auth-subtitle">Un lien de vérification a été envoyé à <b>${escapeHtml(user.email)}</b>. Ouvrez-le, puis revenez ici.</p><button class="auth-submit" id="check-verification">J’ai vérifié mon adresse</button><button class="auth-secondary" id="resend-verification">Renvoyer le lien</button><p id="auth-message" class="auth-message" aria-live="polite"></p><button class="auth-text-button" id="logout">Changer de compte</button>`);
  document.querySelector('#check-verification').onclick = async () => { await user.reload(); if (user.emailVerified) location.reload(); else message('La vérification n’est pas encore détectée. Ouvrez le lien reçu puis réessayez.','info'); };
  document.querySelector('#resend-verification').onclick = async () => { try { await sendEmailVerification(user); message('Nouveau lien envoyé.','success'); } catch(e) { message(e.message); } };
  document.querySelector('#logout').onclick = () => signOut(auth);
}
function renderOnboarding(user) {
  shell(`<p class="eyebrow">VOTRE ESPACE MAISON</p><h1>Créer votre foyer</h1><p class="auth-subtitle">Votre compte est prêt. Donnez un nom à votre espace pour commencer à organiser votre logement.</p><form id="household-form"><label>Nom du foyer<input name="name" required maxlength="70" placeholder="Ex. Maison familiale"></label><button class="auth-submit" type="submit">Créer mon foyer</button><p id="auth-message" class="auth-message" aria-live="polite"></p></form><button class="auth-text-button" id="logout">Se déconnecter</button>`);
  document.querySelector('#logout').onclick = () => signOut(auth);
  document.querySelector('#household-form').onsubmit = async e => {
    e.preventDefault(); const button=e.currentTarget.querySelector('button'); button.disabled=true; button.textContent='Création…';
    try {
      const name = new FormData(e.currentTarget).get('name').trim();
      const householdRef = doc(collection(db,'households'));
      const batch = writeBatch(db);
      batch.set(householdRef,{name,createdBy:user.uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
      batch.set(doc(db,'households',householdRef.id,'members',user.uid),{uid:user.uid,email:user.email,role:'admin',joinedAt:serverTimestamp()});
      batch.set(doc(db,'users',user.uid),{email:user.email,householdId:householdRef.id,createdAt:serverTimestamp()});
      await batch.commit();
      location.reload();
    } catch(error) { message(error.message); button.disabled=false; button.textContent='Créer mon foyer'; }
  };
}
async function acceptInvitation(user, token) {
  const params = new URLSearchParams(location.search);
  const householdId = params.get('household');
  if (!householdId) throw new Error('Lien d’invitation incomplet. Demandez un nouveau lien à l’administrateur.');
  const invitationRef = doc(db,'households',householdId,'invitations',token);
  const invitation = await getDoc(invitationRef);
  if (!invitation.exists()) throw new Error('Cette invitation est introuvable ou a déjà été utilisée.');
  const data = invitation.data();
  if (String(data.email || '').toLowerCase() !== String(user.email || '').toLowerCase()) {
    throw new Error('Cette invitation a été envoyée à une autre adresse e-mail. Connectez-vous avec l’adresse invitée.');
  }
  if (!['member','reader'].includes(data.role)) throw new Error('Le rôle de cette invitation est invalide.');
  const batch = writeBatch(db);
  batch.set(doc(db,'households',householdId,'members',user.uid), {
    uid:user.uid,email:user.email,role:data.role,invitationId:token,joinedAt:serverTimestamp()
  });
  batch.set(doc(db,'users',user.uid), {email:user.email,householdId,invitationId:token,createdAt:serverTimestamp()});
  batch.delete(invitationRef);
  await batch.commit();
}
export async function renderAuth(user) {
  if (!firebaseConfigured) {
    shell('<p class="eyebrow">CONFIGURATION REQUISE</p><h1>Connexion Firebase non configurée</h1><p class="auth-subtitle">Les paramètres Firebase doivent être ajoutés dans le fichier .env.local avant de pouvoir utiliser les comptes.</p>');
    return;
  }
  if (!user) { renderForm(); return; }
  if (!user.emailVerified) { renderVerification(user); return; }
  try {
    const account = await getDoc(doc(db,'users',user.uid));
    if (!account.exists() || !account.data().householdId) {
      const params = new URLSearchParams(location.search);
      const token = params.get('invitation');
      if (token) {
        shell('<p class="eyebrow">INVITATION AU FOYER</p><h1>Rejoindre le foyer</h1><p class="auth-subtitle">Vérification de votre invitation…</p><p id="auth-message" class="auth-message" aria-live="polite"></p>');
        try {
          await acceptInvitation(user,token);
          const cleanUrl = new URL(location.href);
          cleanUrl.searchParams.delete('invitation'); cleanUrl.searchParams.delete('household');
          history.replaceState({},'',cleanUrl);
          location.reload();
        } catch(error) {
          shell('<h1>Invitation impossible à accepter</h1><p class="auth-subtitle" id="invite-error"></p><button class="auth-text-button" id="logout">Se déconnecter</button>');
          document.querySelector('#invite-error').textContent=error.message;
          document.querySelector('#logout').onclick=()=>signOut(auth);
        }
        return;
      }
      renderOnboarding(user); return;
    }
    const membership = await getDoc(doc(db,'households',account.data().householdId,'members',user.uid));
    if (!membership.exists()) { shell('<h1>Accès au foyer indisponible</h1><p class="auth-subtitle">Votre compte ne possède plus d’adhésion valide à ce foyer. Contactez son administrateur.</p><button class="auth-text-button" id="logout">Se déconnecter</button>'); document.querySelector('#logout').onclick=()=>signOut(auth); return; }
    const { renderApp } = await import('./app.js');
    renderApp({user, householdId:account.data().householdId, role:membership.data().role});
  } catch(error) { shell(`<h1>Impossible de charger votre espace</h1><p class="auth-subtitle">${escapeHtml(error.message)}</p><button class="auth-text-button" id="logout">Se déconnecter</button>`); document.querySelector('#logout').onclick=()=>signOut(auth); }
}
document.addEventListener('click', async event => {
  const button=event.target.closest('[data-auth]');
  if (!button) return;
  if (button.dataset.auth==='switch') { mode=mode==='login'?'register':'login'; renderForm(); }
  if (button.dataset.auth==='reset') {
    const email=document.querySelector('input[name=email]')?.value.trim();
    if (!email) { message('Saisissez d’abord votre adresse e-mail.','info'); return; }
    try { await sendPasswordResetEmail(auth,email); message('Lien de réinitialisation envoyé.','success'); } catch(e) { message(e.message); }
  }
});
