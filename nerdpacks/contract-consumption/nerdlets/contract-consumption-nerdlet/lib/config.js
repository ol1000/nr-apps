// Settings for this install.

// The account is chosen at runtime (picker at the top of the page) from the accounts the viewer can access in their own region,
// so the same code works in US and EU. Pick the organisation's MAIN account: usage events (NrConsumption, NrMTDConsumption) hold
// every account only there. Contract inputs are kept in that account's NerdStorage.
export const ACCOUNT_KEY = 'contract-consumption:account';
export const STORAGE_COLLECTION = 'contract-consumption';
export const STORAGE_DOCUMENT = 'contract';
