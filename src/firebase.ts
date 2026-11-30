import { initializeApp } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, User, signOut } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize Firebase App
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Provider Setup
export const provider = new GoogleAuthProvider();

// Add required Workspace scopes
provider.addScope('https://www.googleapis.com/auth/spreadsheets');
provider.addScope('https://www.googleapis.com/auth/drive');
provider.addScope('https://www.googleapis.com/auth/drive.file');
provider.addScope('https://www.googleapis.com/auth/userinfo.email');
provider.addScope('https://www.googleapis.com/auth/userinfo.profile');
provider.addScope('https://www.googleapis.com/auth/chat.spaces.create');
provider.addScope('https://www.googleapis.com/auth/chat.messages.create');

let isSigningIn = false;
let cachedAccessToken: string | null = null;

// Initialize Auth listener and restore token only if not expired
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  const savedToken = sessionStorage.getItem('oauth_access_token');
  const savedExpiresAt = Number(sessionStorage.getItem('oauth_token_expires_at') || '0');
  if (savedToken && savedExpiresAt > Date.now()) {
    cachedAccessToken = savedToken;
  } else {
    cachedAccessToken = null;
    sessionStorage.removeItem('oauth_access_token');
    sessionStorage.removeItem('oauth_token_expires_at');
  }

  return onAuthStateChanged(auth, async (user: User | null) => {
    const currentExpiresAt = Number(sessionStorage.getItem('oauth_token_expires_at') || '0');
    if (user && cachedAccessToken && currentExpiresAt > Date.now()) {
      if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      sessionStorage.removeItem('oauth_access_token');
      sessionStorage.removeItem('oauth_token_expires_at');
      if (onAuthFailure) onAuthFailure();
    }
  });
};

// Sign in with Google Popup
export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain access token from Google sign-in credential.');
    }

    cachedAccessToken = credential.accessToken;
    sessionStorage.setItem('oauth_access_token', cachedAccessToken);
    sessionStorage.setItem('oauth_token_expires_at', String(Date.now() + 50 * 60 * 1000));
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    console.error('Google Sign-In Error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => {
  const expiresAt = Number(sessionStorage.getItem('oauth_token_expires_at') || '0');
  if (!cachedAccessToken || (expiresAt && Date.now() >= expiresAt)) {
    return null;
  }
  return cachedAccessToken;
};

export const handleSignOut = async () => {
  await signOut(auth);
  cachedAccessToken = null;
  sessionStorage.removeItem('oauth_access_token');
  sessionStorage.removeItem('oauth_token_expires_at');
};

