// The account is chosen at runtime from the accounts the viewer can access in their own region. Scan results, history and
// the ignore list live in that account's NerdStorage, with this browser's localStorage as a fallback.
export const ACCOUNT_KEY = 'sensitive-data-scanner:account';
export const SETTINGS_KEY = 'sensitive-data-scanner:settings';
export const STORAGE_COLLECTION = 'sensitive-data-scanner';
export const HISTORY_LIMIT = 30;
export const DEFAULT_CCU_CAP = 5;
