import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithCustomToken } from 'firebase/auth';

// Existing public Firebase web configuration.
// Independent of the Node.js product backend.
// Public Firebase client configuration supplied at build time.
// GitHub Actions provides VITE_FIREBASE_WEB_CONFIG.
const rawFirebaseConfig = import.meta.env.VITE_FIREBASE_WEB_CONFIG;

if (!rawFirebaseConfig) {
    throw new Error('Firebase build configuration is missing.');
}

const firebaseConfig = JSON.parse(rawFirebaseConfig);

for (const key of [
    'apiKey',
    'authDomain',
    'projectId',
    'appId'
]) {
    if (
        typeof firebaseConfig[key] !== 'string' ||
        !firebaseConfig[key].trim()
    ) {
        throw new Error(`Missing Firebase configuration field: ${key}`);
    }
}

const app = initializeApp(firebaseConfig);

// GR_STORE_DIRECT_FIRESTORE
// Explicitly designated Store database.
const expectedDatabaseId = 'ai-studio-651a0f3d-4a43-4ea0-9e3b-cb50262d1ace';

if (firebaseConfig.projectId !== 'ai-studio-applet-webapp-79ead') {
    throw new Error('Incorrect Store Firebase project.');
}

if (
    firebaseConfig.firestoreDatabaseId !== undefined &&
    firebaseConfig.firestoreDatabaseId !== expectedDatabaseId
) {
    throw new Error('Incorrect Store Firestore database.');
}

export const db = getFirestore(app, expectedDatabaseId);

export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();

// Auth Helpers
export const loginWithGoogle = () => signInWithPopup(auth, googleProvider);
export const loginWithEmailAndPassword = (email: string, password: string) => signInWithEmailAndPassword(auth, email, password);
export const registerWithEmailAndPassword = (email: string, password: string) => createUserWithEmailAndPassword(auth, email, password);
export const loginWithCustomToken = (token: string) => signInWithCustomToken(auth, token);
export const logout = () => signOut(auth);
