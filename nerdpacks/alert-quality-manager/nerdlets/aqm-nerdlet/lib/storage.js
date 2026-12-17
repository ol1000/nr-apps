// NerdStorage documents (account scope) with a localStorage fallback. Only the tuning log is ever saved:
// condition id, name, status, note, and the baseline rate at the moment of review.
import { AccountStorageQuery, AccountStorageMutation } from 'nr1';
import { STORAGE_COLLECTION } from './config';

const localKey = (accountId, doc) => `alert-quality-manager:${accountId}:${doc}`;

export async function readDoc(accountId, documentId) {
  try {
    const res = await AccountStorageQuery.query({ accountId, collection: STORAGE_COLLECTION, documentId });
    if (res && res.error) throw res.error;
    if (res && res.data) return res.data;
  } catch (e) { /* fall back to this browser's copy */ }
  try { return JSON.parse(window.localStorage.getItem(localKey(accountId, documentId)) || 'null'); } catch (e) { return null; }
}

/** -> 'account' | 'browser' | 'failed' */
export async function writeDoc(accountId, documentId, document) {
  const local = () => { try { window.localStorage.setItem(localKey(accountId, documentId), JSON.stringify(document)); return true; } catch (e) { return false; } };
  try {
    const res = await AccountStorageMutation.mutate({ accountId, actionType: AccountStorageMutation.ACTION_TYPE.WRITE_DOCUMENT, collection: STORAGE_COLLECTION, documentId, document });
    if (res && res.error) throw res.error;
    local();
    return 'account';
  } catch (e) {
    return local() ? 'browser' : 'failed';
  }
}
