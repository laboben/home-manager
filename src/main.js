import './styles.css';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, firebaseConfigured } from './firebase.js';
import { renderAuth } from './auth.js';

// Register the PWA service worker under the GitHub Pages base path.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(error => {
      console.error('Home Manager: service worker registration failed', error);
    });
  });
}

if (!firebaseConfigured) {
  renderAuth(null);
} else {
  onAuthStateChanged(auth, user => renderAuth(user));
}
