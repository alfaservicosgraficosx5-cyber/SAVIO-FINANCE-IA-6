import { initializeApp, getApps, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  type Auth,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  enableNetwork,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseAppletConfig from '../../firebase-applet-config.json';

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

interface ResolvedFirebaseConfig extends FirebaseOptions {
  firestoreDatabaseId?: string;
}

export const resolvedFirebaseConfig: ResolvedFirebaseConfig = {
  apiKey: firebaseAppletConfig.apiKey,
  authDomain: firebaseAppletConfig.authDomain,
  projectId: firebaseAppletConfig.projectId,
  storageBucket: firebaseAppletConfig.storageBucket,
  messagingSenderId: firebaseAppletConfig.messagingSenderId,
  appId: firebaseAppletConfig.appId,
  firestoreDatabaseId: (firebaseAppletConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId,
};

export const app: FirebaseApp =
  getApps().length === 0 ? initializeApp(resolvedFirebaseConfig) : getApps()[0];

export const firebaseApp: FirebaseApp = app;

export const auth: Auth = getAuth(app);
export const firebaseAuth: Auth = auth;

if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
  void setPersistence(auth, browserLocalPersistence).catch(() => {
    // Non-fatal in private browsing / headless test runners
  });
}

// Named database configured by firebase-applet-config.json (critical for production reads/writes).
// experimentalAutoDetectLongPolling prevents false "client is offline" failures when WebChannel
// streaming is blocked or throttled in embedded preview iframes, proxies, or mobile networks.
function createFirestoreInstance(): Firestore {
  const dbId = resolvedFirebaseConfig.firestoreDatabaseId;
  try {
    return dbId
      ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, dbId)
      : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  } catch {
    return dbId ? getFirestore(app, dbId) : getFirestore(app);
  }
}

export const firestore: Firestore = createFirestoreInstance();

export const firestoreDb: Firestore = firestore;

export const storage: FirebaseStorage = getStorage(app);

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isClientOfflineError(error: unknown): boolean {
  if (!error) return false;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    msg.includes('the client is offline') ||
    msg.includes('client is offline') ||
    code === 'unavailable'
  );
}

export async function testFirestoreConnection(): Promise<{
  reachable: boolean;
  offline: boolean;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { reachable: false, offline: true };
  }

  try {
    await getDocFromServer(doc(firestore, 'test', 'connection'));
    return { reachable: true, offline: false };
  } catch (error) {
    if (isClientOfflineError(error)) {
      try {
        await enableNetwork(firestore).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 400));
        await getDocFromServer(doc(firestore, 'test', 'connection'));
        return { reachable: true, offline: false };
      } catch (retryError) {
        if (isClientOfflineError(retryError)) {
          console.warn(
            'Firestore client temporarily offline; keeping local persistence active until network recovers.'
          );
          return { reachable: false, offline: true };
        }
        // Permission denied or missing test doc still confirms server reachability
        return { reachable: true, offline: false };
      }
    }
    // Permission denied or missing test doc still confirms server reachability
    return { reachable: true, offline: false };
  }
}
