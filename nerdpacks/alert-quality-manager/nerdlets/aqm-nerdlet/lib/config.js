// The account is chosen at runtime from the accounts the viewer can access. Reviews (tuning log) live in that
// account's NerdStorage, with this browser's localStorage as a fallback.
export const ACCOUNT_KEY = 'alert-quality-manager:account';
export const SETTINGS_KEY = 'alert-quality-manager:settings';
export const STORAGE_COLLECTION = 'alert-quality-manager';
export const CLEANUP_LOOKBACK = '90 days ago';
