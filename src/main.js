import './styles.css';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, firebaseConfigured } from './firebase.js';
import { renderAuth } from './auth.js';

if (!firebaseConfigured) {
  renderAuth(null);
} else {
  onAuthStateChanged(auth, user => renderAuth(user));
}
