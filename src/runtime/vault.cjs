'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {atomic} = require('../core.cjs');
function assetKey(root, safeStorage) {
  if (!safeStorage?.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') return null;
  const file = path.join(root, 'asset-key.json');
  if (fs.existsSync(file)) {
    const stat=fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1 || stat.size > 16384) throw Error('Invalid protected asset key');
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (value.schema !== 'inferint.asset-key/1' || typeof value.encrypted !== 'string') throw Error('Unsupported protected asset key');
    const key = safeStorage.decryptString(Buffer.from(value.encrypted, 'base64'));
    if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Protected asset key is invalid');
    return key;
  }
  const key = crypto.randomBytes(32).toString('hex');
  atomic(file, {schema: 'inferint.asset-key/1', encrypted: safeStorage.encryptString(key).toString('base64')});
  return key;
}
module.exports = {assetKey};
