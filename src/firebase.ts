import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  deleteUser,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  reload,
  updateProfile,
  linkWithCredential,
  fetchSignInMethodsForEmail,
  onAuthStateChanged,
  getAdditionalUserInfo,
  type AuthCredential,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  orderBy,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface GoogleAuthOutcome {
  status: 'signed_in' | 'needs_password_link' | 'redirecting';
  user?: User;
  email?: string;
  pendingCredential?: AuthCredential;
  isNewUser?: boolean;
  photoURL?: string;
}

export interface EmailAuthOutcome {
  status: 'signed_in' | 'needs_google_link';
  user?: User;
  email?: string;
  pendingPassword?: string;
}

export interface FirestoreUserDirectoryRecord {
  uid: string;
  name: string;
  email: string;
  phone: string;
  handle: string;
  provider: string;
  createdAtMs: number;
  updatedAtMs: number;
}

const GOOGLE_REDIRECT_FLAG_KEY = 'dizi_google_redirect_pending';

export function isTopLevelWindow(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

export async function signInWithEmail(email: string, password: string): Promise<EmailAuthOutcome> {
  const cleanEmail = email.trim().toLowerCase();
  try {
    const result = await signInWithEmailAndPassword(auth, cleanEmail, password);
    return { status: 'signed_in', user: result.user };
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      try {
        const methods = await fetchSignInMethodsForEmail(auth, cleanEmail);
        if (methods.includes('google.com') && !methods.includes('password')) {
          return {
            status: 'needs_google_link',
            email: cleanEmail,
            pendingPassword: password,
          };
        }
      } catch {
        // Email Enumeration Protection may hide sign-in methods; fall through to standard error
      }
    }
    throw err;
  }
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName?: string
): Promise<EmailAuthOutcome> {
  const cleanEmail = email.trim().toLowerCase();
  try {
    const result = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    if (displayName && displayName.trim()) {
      try {
        await updateProfile(result.user, { displayName: displayName.trim() });
      } catch {
        // Ignore non-fatal profile displayName update failure
      }
    }
    return { status: 'signed_in', user: result.user };
  } catch (err: any) {
    if (err?.code === 'auth/email-already-in-use') {
      try {
        const methods = await fetchSignInMethodsForEmail(auth, cleanEmail);
        if (methods.includes('google.com') && !methods.includes('password')) {
          return {
            status: 'needs_google_link',
            email: cleanEmail,
            pendingPassword: password,
          };
        }
      } catch {
        // Email Enumeration Protection enabled: offer Google sign-in & link option safely
        return {
          status: 'needs_google_link',
          email: cleanEmail,
          pendingPassword: password,
        };
      }
    }
    throw err;
  }
}

export async function signInWithGooglePopup(): Promise<GoogleAuthOutcome> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const info = getAdditionalUserInfo(result);
    const googlePhoto =
      result.user.photoURL ||
      result.user.providerData.find((p) => p.providerId === 'google.com')?.photoURL ||
      undefined;
    return {
      status: 'signed_in',
      user: result.user,
      isNewUser: Boolean(info?.isNewUser),
      photoURL: googlePhoto,
    };
  } catch (err: any) {
    if (err?.code === 'auth/account-exists-with-different-credential') {
      const pendingCredential = GoogleAuthProvider.credentialFromError(err);
      const email = (err?.customData?.email as string | undefined) || '';
      if (pendingCredential && email) {
        return {
          status: 'needs_password_link',
          email,
          pendingCredential,
        };
      }
    }
    throw err;
  }
}

/**
 * Uses Firebase Auth popup flow consistently across local, iframe, and deployed origins
 * so cross-domain auth handlers never return to /login without committing session state.
 */
export async function signInWithGoogleSmart(): Promise<GoogleAuthOutcome> {
  try {
    sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG_KEY);
  } catch {}
  return signInWithGooglePopup();
}

/**
 * Completes a same-tab Google Sign-In redirect when returning from accounts.google.com.
 */
export async function consumeGoogleRedirectResult(): Promise<GoogleAuthOutcome | null> {
  try {
    const result = await getRedirectResult(auth);
    try {
      sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG_KEY);
    } catch {}
    if (!result) return null;
    const info = getAdditionalUserInfo(result);
    const googlePhoto =
      result.user.photoURL ||
      result.user.providerData.find((p) => p.providerId === 'google.com')?.photoURL ||
      undefined;
    return {
      status: 'signed_in',
      user: result.user,
      isNewUser: Boolean(info?.isNewUser),
      photoURL: googlePhoto,
    };
  } catch (err: any) {
    try {
      sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG_KEY);
    } catch {}
    if (err?.code === 'auth/account-exists-with-different-credential') {
      const pendingCredential = GoogleAuthProvider.credentialFromError(err);
      const email = (err?.customData?.email as string | undefined) || '';
      if (pendingCredential && email) {
        return {
          status: 'needs_password_link',
          email,
          pendingCredential,
        };
      }
    }
    console.error('[Firebase] Redirect result error:', err);
    return null;
  }
}

/**
 * Securely links a pending Google credential to an existing Email/Password account
 * after the user proves ownership by signing in with their existing password.
 */
export async function linkPendingGoogleWithPassword(
  email: string,
  password: string,
  pendingCredential: AuthCredential
): Promise<User> {
  const result = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  await linkWithCredential(result.user, pendingCredential);
  return result.user;
}

/**
 * Securely links an Email/Password credential to an existing Google account
 * by signing in with Google first (proving Google ownership) and linking the password
 * to the exact same Firebase UID.
 */
export async function linkPasswordViaGooglePopup(
  expectedEmail: string,
  password: string
): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  const signedEmail = (result.user.email || '').trim().toLowerCase();
  const targetEmail = expectedEmail.trim().toLowerCase();
  if (!signedEmail || (targetEmail && signedEmail !== targetEmail)) {
    throw new Error('Please choose the same Google email address to link your password.');
  }
  const hasPasswordProviderFlag = result.user.providerData.some((p) => p.providerId === 'password');
  if (!hasPasswordProviderFlag) {
    const emailCred = EmailAuthProvider.credential(signedEmail, password);
    await linkWithCredential(result.user, emailCred);
  }
  return result.user;
}

export function hasPasswordProvider(user: User | null = auth.currentUser): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

export function hasGoogleProvider(user: User | null = auth.currentUser): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'google.com');
}

export const ADMIN_EMAIL = 'dawoodshahzad75@gmail.com';

export function isVerifiedAdminUser(user: User | null = auth.currentUser): boolean {
  if (!user || !user.email) return false;
  return user.email.trim().toLowerCase() === ADMIN_EMAIL && user.emailVerified === true;
}

export function getPrimaryAuthProvider(user: User | null = auth.currentUser): string {
  if (!user) return 'unknown';
  const hasGoogle = hasGoogleProvider(user);
  const hasPass = hasPasswordProvider(user);
  if (hasGoogle && hasPass) return 'google+password';
  if (hasGoogle) return 'google';
  if (hasPass) return 'password';
  return user.providerData[0]?.providerId || 'email';
}

export async function reauthenticateCurrentUserWithPassword(currentPassword: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('No signed-in account found.');
  }
  if (!hasPasswordProvider(user)) {
    throw new Error('This account uses Google Sign-In. Please verify with Google to reset your PIN.');
  }
  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);
}

export async function reauthenticateCurrentUserWithGoogle(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No signed-in account found.');
  }
  await reauthenticateWithPopup(user, googleProvider);
}

export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Please sign in to change your password.');
  }
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, newPassword);
}

export async function setPasswordForCurrentGoogleUser(newPassword: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Please sign in to set an account password.');
  }
  if (newPassword.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  const emailCred = EmailAuthProvider.credential(user.email, newPassword);
  try {
    await linkWithCredential(user, emailCred);
  } catch (err: any) {
    if (err?.code === 'auth/requires-recent-login') {
      await reauthenticateWithPopup(user, googleProvider);
      await linkWithCredential(user, emailCred);
      return;
    }
    throw err;
  }
}

/**
 * Re-authenticates the user BEFORE destructive online account deletion so we never
 * wipe Cloudflare D1 / Firestore records if Firebase later rejects `deleteUser`
 * with `auth/requires-recent-login`.
 */
export async function reauthenticateCurrentUserForDelete(reauthPassword?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('No signed-in account found.');

  if (reauthPassword && user.email && hasPasswordProvider(user)) {
    const cred = EmailAuthProvider.credential(user.email, reauthPassword);
    await reauthenticateWithCredential(user, cred);
    return;
  }

  if (hasGoogleProvider(user)) {
    await reauthenticateWithPopup(user, googleProvider);
    return;
  }

  if (hasPasswordProvider(user)) {
    throw Object.assign(new Error('Please enter your account password to confirm deletion.'), {
      code: 'auth/requires-password-reauth',
    });
  }
}

export async function deleteCurrentFirebaseUser(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('No signed-in account found.');
  await deleteUser(user);
}

export function requiresEmailVerification(user: User | null = auth.currentUser): boolean {
  if (!user) return false;
  return !user.emailVerified && hasPasswordProvider(user) && !hasGoogleProvider(user);
}

export async function sendVerificationEmailToCurrentUser(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No signed-in account found to verify.');
  }
  await sendEmailVerification(user);
}

export async function checkCurrentUserEmailVerified(): Promise<{ verified: boolean; user: User | null }> {
  const user = auth.currentUser;
  if (!user) return { verified: false, user: null };
  await reload(user);
  const refreshed = auth.currentUser;
  if (refreshed?.emailVerified) {
    try {
      await refreshed.getIdToken(true);
    } catch {
      // Non-fatal token refresh error
    }
    return { verified: true, user: refreshed };
  }
  return { verified: false, user: refreshed };
}

export async function sendResetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export const TV_SESSION_TOKEN_STORAGE_KEY = 'dizi_tv_session_token';

export function getStoredTvSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = localStorage.getItem(TV_SESSION_TOKEN_STORAGE_KEY);
    return val && val.startsWith('tvsess_') ? val : null;
  } catch {
    return null;
  }
}

export function setStoredTvSessionToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token && token.startsWith('tvsess_')) {
      localStorage.setItem(TV_SESSION_TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TV_SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {}
}

export async function getFreshIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) {
    return getStoredTvSessionToken();
  }
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return getStoredTvSessionToken();
  }
}

// =========================================================================
// Firestore User Directory (/users/{uid}) — Admin Directory + Creation Timestamp
// =========================================================================

export async function syncUserDirectoryToFirestore(params: {
  uid: string;
  name?: string;
  email?: string;
  phone?: string;
  handle?: string;
  provider?: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.uid) return;

  const path = `users/${params.uid}`;
  const userRef = doc(db, 'users', params.uid);

  const cleanName = (params.name ?? currentUser.displayName ?? '').trim().slice(0, 120);
  const cleanEmail = (params.email ?? currentUser.email ?? '').trim().toLowerCase().slice(0, 254);
  const cleanPhone = (params.phone ?? '').trim().slice(0, 40);
  const cleanHandle = (params.handle ?? '').trim().slice(0, 80);
  const cleanProvider = (params.provider || getPrimaryAuthProvider(currentUser)).trim().slice(0, 32);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: params.uid,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        handle: cleanHandle,
        provider: cleanProvider,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        handle: cleanHandle,
        provider: cleanProvider,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, path);
    } catch {
      // Structured error already logged by handleFirestoreError; keep UI resilient
    }
  }
}

export async function deleteUserDirectoryFromFirestore(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.DELETE, path);
    } catch {
      // Non-fatal if doc did not exist or was already cleaned up
    }
  }
}

function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof (val as Timestamp)?.toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

export async function fetchAllUsersFromFirestore(): Promise<FirestoreUserDirectoryRecord[]> {
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      return {
        uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
        name: typeof d.name === 'string' ? d.name : '',
        email: typeof d.email === 'string' ? d.email : '',
        phone: typeof d.phone === 'string' ? d.phone : '',
        handle: typeof d.handle === 'string' ? d.handle : '',
        provider: typeof d.provider === 'string' ? d.provider : 'email',
        createdAtMs: timestampToMs(d.createdAt),
        updatedAtMs: timestampToMs(d.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// =========================================================================
// Firestore Content Requests (/contentRequests/{requestId})
// =========================================================================

export type ContentRequestStatus = 'pending' | 'reviewed' | 'added';

export interface FirestoreContentRequestRecord {
  id: string;
  uid: string;
  userName: string;
  userEmail: string;
  userHandle: string;
  message: string;
  status: ContentRequestStatus;
  platform: 'mobile' | 'desktop';
  createdAtMs: number;
  updatedAtMs: number;
}

export async function submitContentRequestToFirestore(params: {
  message: string;
  userName?: string;
  userHandle?: string;
  platform: 'mobile' | 'desktop';
}): Promise<FirestoreContentRequestRecord> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in to submit a content request.');
  }

  const cleanMessage = params.message.trim().slice(0, 500);
  if (!cleanMessage) {
    throw new Error('Please write what content you would like to request.');
  }

  const randomPart = Math.random().toString(36).slice(2, 10);
  const requestId = `req_${Date.now()}_${randomPart}`;
  const path = `contentRequests/${requestId}`;
  const reqRef = doc(db, 'contentRequests', requestId);

  const cleanName = (params.userName || currentUser.displayName || 'Viewer').trim().slice(0, 120);
  const cleanEmail = (currentUser.email || '').trim().toLowerCase().slice(0, 254);
  const cleanHandle = (params.userHandle || '').trim().replace(/^@+/, '').slice(0, 80);
  const cleanPlatform: 'mobile' | 'desktop' = params.platform === 'mobile' ? 'mobile' : 'desktop';

  try {
    await setDoc(reqRef, {
      id: requestId,
      uid: currentUser.uid,
      userName: cleanName,
      userEmail: cleanEmail,
      userHandle: cleanHandle,
      message: cleanMessage,
      status: 'pending' as ContentRequestStatus,
      platform: cleanPlatform,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const now = Date.now();
    return {
      id: requestId,
      uid: currentUser.uid,
      userName: cleanName,
      userEmail: cleanEmail,
      userHandle: cleanHandle,
      message: cleanMessage,
      status: 'pending',
      platform: cleanPlatform,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchAllContentRequestsFromFirestore(): Promise<FirestoreContentRequestRecord[]> {
  const path = 'contentRequests';
  try {
    const q = query(collection(db, 'contentRequests'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const rawStatus = typeof d.status === 'string' ? d.status : 'pending';
      const status: ContentRequestStatus =
        rawStatus === 'reviewed' || rawStatus === 'added' ? rawStatus : 'pending';
      const platform: 'mobile' | 'desktop' = d.platform === 'mobile' ? 'mobile' : 'desktop';
      return {
        id: typeof d.id === 'string' ? d.id : docSnap.id,
        uid: typeof d.uid === 'string' ? d.uid : '',
        userName: typeof d.userName === 'string' ? d.userName : '',
        userEmail: typeof d.userEmail === 'string' ? d.userEmail : '',
        userHandle: typeof d.userHandle === 'string' ? d.userHandle : '',
        message: typeof d.message === 'string' ? d.message : '',
        status,
        platform,
        createdAtMs: timestampToMs(d.createdAt),
        updatedAtMs: timestampToMs(d.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateContentRequestStatusInFirestore(
  requestId: string,
  status: ContentRequestStatus
): Promise<void> {
  const path = `contentRequests/${requestId}`;
  try {
    await updateDoc(doc(db, 'contentRequests', requestId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteContentRequestFromFirestore(requestId: string): Promise<void> {
  const path = `contentRequests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'contentRequests', requestId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export type SupportMessageType = 'dmca' | 'contact';
export type SupportMessageStatus = 'pending' | 'reviewed' | 'resolved';

export interface FirestoreSupportMessageRecord {
  id: string;
  type: SupportMessageType;
  name: string;
  email: string;
  subject: string;
  url: string;
  message: string;
  uid: string;
  status: SupportMessageStatus;
  createdAtMs: number;
  updatedAtMs: number;
}

export async function submitSupportMessageToFirestore(payload: {
  type: SupportMessageType;
  name: string;
  email: string;
  subject?: string;
  url?: string;
  message: string;
}): Promise<FirestoreSupportMessageRecord> {
  const cleanType: SupportMessageType = payload.type === 'dmca' ? 'dmca' : 'contact';
  const cleanName = (payload.name || '').trim().slice(0, 120);
  const cleanEmail = (payload.email || '').trim().toLowerCase().slice(0, 254);
  const cleanSubject = (payload.subject || (cleanType === 'dmca' ? 'DMCA Takedown Notice' : 'General Inquiry')).trim().slice(0, 180);
  const cleanUrl = (payload.url || '').trim().slice(0, 500);
  const cleanMessage = (payload.message || '').trim().slice(0, 2000);

  if (!cleanName) throw new Error('Please enter your name or organization.');
  if (!cleanEmail || cleanEmail.length < 3 || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (!cleanMessage) throw new Error('Please enter your message before submitting.');

  const currentUser = auth.currentUser;
  const cleanUid = currentUser?.uid ? currentUser.uid.trim().slice(0, 128) : '';
  const randomSuffix = Math.random().toString(36).slice(2, 10);
  const messageId = `${cleanType}_${Date.now()}_${randomSuffix}`.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
  const path = `supportMessages/${messageId}`;

  try {
    await setDoc(doc(db, 'supportMessages', messageId), {
      id: messageId,
      type: cleanType,
      name: cleanName,
      email: cleanEmail,
      subject: cleanSubject,
      url: cleanUrl,
      message: cleanMessage,
      uid: cleanUid,
      status: 'pending' as SupportMessageStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const now = Date.now();
    return {
      id: messageId,
      type: cleanType,
      name: cleanName,
      email: cleanEmail,
      subject: cleanSubject,
      url: cleanUrl,
      message: cleanMessage,
      uid: cleanUid,
      status: 'pending',
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchAllSupportMessagesFromFirestore(): Promise<FirestoreSupportMessageRecord[]> {
  const path = 'supportMessages';
  try {
    const q = query(collection(db, 'supportMessages'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const type: SupportMessageType = d.type === 'dmca' ? 'dmca' : 'contact';
      const rawStatus = typeof d.status === 'string' ? d.status : 'pending';
      const status: SupportMessageStatus =
        rawStatus === 'reviewed' || rawStatus === 'resolved' ? rawStatus : 'pending';
      return {
        id: typeof d.id === 'string' ? d.id : docSnap.id,
        type,
        name: typeof d.name === 'string' ? d.name : '',
        email: typeof d.email === 'string' ? d.email : '',
        subject: typeof d.subject === 'string' ? d.subject : '',
        url: typeof d.url === 'string' ? d.url : '',
        message: typeof d.message === 'string' ? d.message : '',
        uid: typeof d.uid === 'string' ? d.uid : '',
        status,
        createdAtMs: timestampToMs(d.createdAt),
        updatedAtMs: timestampToMs(d.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateSupportMessageStatusInFirestore(
  messageId: string,
  status: SupportMessageStatus
): Promise<void> {
  const path = `supportMessages/${messageId}`;
  try {
    await updateDoc(doc(db, 'supportMessages', messageId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSupportMessageFromFirestore(messageId: string): Promise<void> {
  const path = `supportMessages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'supportMessages', messageId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function formatFirebaseAuthError(error: unknown): string {
  const code = (error as any)?.code || '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. If you signed up with Google, click Google to sign in.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in or continue with Google to link.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/requires-recent-login':
      return 'For security, please re-confirm your credentials and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed. Please try again.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups and try again.';
    case 'auth/unauthorized-domain': {
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      return `Google Sign-In is not authorized for "${currentHost}". Add this domain in Firebase Console → Authentication → Settings → Authorized domains.`;
    }
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console. You can sign in with Google right now.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection.';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Authentication failed. Please try again.';
  }
}

export { onAuthStateChanged, type AuthCredential, type User };

