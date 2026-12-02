import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithCustomToken } from 'firebase/auth';

import { GR_API_BASE } from '../config/api';

async function loadFirebaseConfig() {
    const response = await fetch(
        `${GR_API_BASE}/store/api/config/firebase`,
        {
            method: 'GET',
            cache: 'no-store',
            credentials: 'omit'
        }
    );

    if (!response.ok) {
        throw new Error(
            `Firebase configuration unavailable: ${response.status}`
        );
    }

    const config = await response.json();

    for (const key of [
        'apiKey',
        'authDomain',
        'projectId',
        'appId'
    ]) {
        if (
            typeof config[key] !== 'string' ||
            !config[key].trim()
        ) {
            throw new Error(
                `Missing Firebase configuration field: ${key}`
            );
        }
    }

    return config;
}

const firebaseConfig = await loadFirebaseConfig();

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();

// Auth Helpers
export const loginWithGoogle = () => signInWithPopup(auth, googleProvider);
export const loginWithEmailAndPassword = (email: string, password: string) => signInWithEmailAndPassword(auth, email, password);
export const registerWithEmailAndPassword = (email: string, password: string) => createUserWithEmailAndPassword(auth, email, password);
export const loginWithCustomToken = (token: string) => signInWithCustomToken(auth, token);
export const logout = () => signOut(auth);
