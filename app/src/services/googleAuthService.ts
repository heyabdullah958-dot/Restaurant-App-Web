import { Platform, TurboModuleRegistry } from 'react-native';
import type * as GoogleSigninModuleType from '@react-native-google-signin/google-signin';

export const GOOGLE_WEB_CLIENT_ID = (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '').trim();

export type GoogleNativeSignInResult =
  | { status: 'success'; idToken: string }
  | { status: 'cancelled' }
  | { status: 'in_progress' }
  | { status: 'error'; message: string };

let isConfigured = false;

const getGoogleSigninModule = (): typeof GoogleSigninModuleType | null => {
  if (Platform.OS === 'web') return null;
  try {
    // Guard against TurboModuleRegistry.getEnforcing('RNGoogleSignin') throwing in Expo Go or legacy binaries
    const nativeMod = TurboModuleRegistry.get('RNGoogleSignin');
    if (!nativeMod) {
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-google-signin/google-signin') as typeof GoogleSigninModuleType;
  } catch {
    return null;
  }
};

export const configureGoogleSignIn = (): boolean => {
  if (!GOOGLE_WEB_CLIENT_ID) {
    return false;
  }
  const mod = getGoogleSigninModule();
  if (!mod) {
    return false;
  }
  if (!isConfigured) {
    mod.GoogleSignin.configure({
      webClientId: GOOGLE_WEB_CLIENT_ID,
      offlineAccess: false,
      forceCodeForRefreshToken: false,
    });
    isConfigured = true;
  }
  return true;
};

export const signInWithGoogleNative = async (): Promise<GoogleNativeSignInResult> => {
  if (Platform.OS === 'web') {
    return {
      status: 'error',
      message: 'Google Sign-In is only available on mobile devices.',
    };
  }

  if (!GOOGLE_WEB_CLIENT_ID) {
    return {
      status: 'error',
      message: 'Google Sign-In is not configured yet. Please sign in with your username/email or try again later.',
    };
  }

  const mod = getGoogleSigninModule();
  if (!mod) {
    return {
      status: 'error',
      message: 'Google Sign-In requires a native Android/iOS build (not supported in Expo Go).',
    };
  }

  try {
    configureGoogleSignIn();

    if (Platform.OS === 'android') {
      await mod.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }

    const response = await mod.GoogleSignin.signIn();

    if (mod.isCancelledResponse(response)) {
      return { status: 'cancelled' };
    }

    if (mod.isSuccessResponse(response)) {
      const idToken = response.data?.idToken;
      if (idToken) {
        return { status: 'success', idToken };
      }
      return {
        status: 'error',
        message: 'Google did not return an identity token. Please verify the Web Client ID configuration.',
      };
    }

    return {
      status: 'error',
      message: 'Unable to complete Google Sign-In. Please try again.',
    };
  } catch (error: any) {
    const code = error?.code != null ? String(error.code) : '';
    const rawMessage = String(error?.message || '');

    if (code === String(mod.statusCodes.SIGN_IN_CANCELLED) || rawMessage.includes('SIGN_IN_CANCELLED')) {
      return { status: 'cancelled' };
    }

    if (code === String(mod.statusCodes.IN_PROGRESS)) {
      return { status: 'in_progress' };
    }

    if (code === String(mod.statusCodes.PLAY_SERVICES_NOT_AVAILABLE)) {
      return {
        status: 'error',
        message: 'Google Play Services is unavailable or needs to be updated on this device.',
      };
    }

    if (code === '10' || rawMessage.includes('DEVELOPER_ERROR')) {
      return {
        status: 'error',
        message: __DEV__
          ? 'Google Sign-In DEVELOPER_ERROR (Code 10): Ensure Android OAuth SHA-1 and EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID match com.getfood.customer.'
          : 'Google Sign-In configuration error. Please update the app or sign in with your email and password.',
      };
    }

    return {
      status: 'error',
      message: rawMessage || 'Google Sign-In failed. Please try again.',
    };
  }
};

export const signOutGoogleSafely = async (): Promise<void> => {
  const mod = getGoogleSigninModule();
  if (!mod) return;
  try {
    configureGoogleSignIn();
    await mod.GoogleSignin.signOut();
  } catch {
    // No-op if user was not signed in with Google or native sign-out fails
  }
};
