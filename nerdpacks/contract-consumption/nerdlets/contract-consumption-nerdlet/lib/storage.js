// Contract inputs: shared account storage (NerdStorage), with this browser's localStorage as a fallback.
import { AccountStorageQuery, AccountStorageMutation } from 'nr1';
import { STORAGE_COLLECTION, STORAGE_DOCUMENT } from './config';

const localKey = accountId => `contract-consumption:${accountId}`;

const readLocal = accountId => {
  try { return JSON.parse(window.localStorage.getItem(localKey(accountId)) || 'null'); } catch (e) { return null; }
};
const writeLocal = (accountId, cfg) => {
  try { window.localStorage.setItem(localKey(accountId), JSON.stringify(cfg)); return true; } catch (e) { return false; }
};

/** -> { config | null, source: 'account' | 'browser' | 'none' } */
export async function loadConfig(accountId) {
  try {
    const res = await AccountStorageQuery.query({ accountId, collection: STORAGE_COLLECTION, documentId: STORAGE_DOCUMENT });
    if (res && res.data) return { config: res.data, source: 'account' };
    if (res && res.error) throw res.error;
  } catch (e) { /* fall through to the browser copy */ }
  const local = readLocal(accountId);
  return local ? { config: local, source: 'browser' } : { config: null, source: 'none' };
}

/** -> 'account' | 'browser' | 'failed' */
export async function saveConfig(accountId, cfg) {
  try {
    const res = await AccountStorageMutation.mutate({
      accountId,
      actionType: AccountStorageMutation.ACTION_TYPE.WRITE_DOCUMENT,
      collection: STORAGE_COLLECTION,
      documentId: STORAGE_DOCUMENT,
      document: cfg
    });
    if (res && res.error) throw res.error;
    writeLocal(accountId, cfg);
    return 'account';
  } catch (e) {
    return writeLocal(accountId, cfg) ? 'browser' : 'failed';
  }
}
