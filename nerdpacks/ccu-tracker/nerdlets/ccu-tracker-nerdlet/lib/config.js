// The account is chosen at runtime (picker at the top of the page) from the accounts the viewer can access in their own
// region, so the same code works in US and EU. Pick the organisation's main account: it holds the usage events
// (NrComputeUsage), and its NerdStorage keeps the budgets and paused list.
export const ACCOUNT_KEY = 'ccu-tracker:account';
let currentAccountId = null;
export const getAccountId = () => currentAccountId;
export const setAccountId = id => { currentAccountId = id; };
export const STORAGE_COLLECTION = 'ccu-tracker';
export const STORAGE_DOCUMENT = 'budget';
export const HISTORY_MONTHS = 9;
