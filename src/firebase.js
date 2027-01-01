import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

// Firebase Web configuration is public application metadata.
// Protect data with Firestore/Storage rules and restrict API key usage in Google Cloud.
const config = {
  apiKey: 'AIzaSyD3xgh-k02ju3tE4eIbHxF11DHYBC5mLfI',
  authDomain: 'home-manager-19d03.firebaseapp.com',
  projectId: 'home-manager-19d03',
  storageBucket: 'home-manager-19d03.firebasestorage.app',
  messagingSenderId: '217602382565',
  appId: '1:217602382565:web:b407f119f30f3cecc5d20c'
};

export const firebaseConfigured = true;
export const firebaseApp = getApps()[0] ?? initializeApp(config);
export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp);
export const storage = getStorage(firebaseApp);
