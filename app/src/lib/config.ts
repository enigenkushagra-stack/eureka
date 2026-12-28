/** Everything to change before launch lives here. */
export const APP_NAME = 'Eureka';
/** Printed on the share card. Replace with the real domain. */
export const SHORT_LINK = 'eureka.example';
export const TERMS_URL = 'https://eureka.example/terms';
export const PRIVACY_URL = 'https://eureka.example/privacy';

// The published website is served by the API server, so it talks to its own address.
const hosted = !__DEV__ && typeof window !== 'undefined' && window.location?.origin;
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? (hosted || 'http://localhost:8787');
export const REVENUECAT = {
  ios: process.env.EXPO_PUBLIC_RC_IOS ?? '',
  android: process.env.EXPO_PUBLIC_RC_ANDROID ?? '',
};
/** Unlocks paid features without a store. Needs the server to run with DEV_PRO=1 too. */
export const DEV_PRO = __DEV__ && process.env.EXPO_PUBLIC_DEV_PRO === '1';
