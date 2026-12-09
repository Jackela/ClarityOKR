// E2E only (#234): starts the real main process (path in E2E_REAL_MAIN) with a stand-in for
// Electron's safeStorage. On the Linux runners the real one only has Chromium's "basic_text"
// backend (no keyring), which the app rightly refuses to use; the stand-in lets the specs
// exercise the encrypted-file flow. The "ciphertext" is a marker plus the bytes XOR 0x5a: not
// the key text, and anything without the marker fails to decrypt (the unreadable-file states).
const { safeStorage } = require('electron');
const { pathToFileURL } = require('node:url');

const MAGIC = Buffer.from('E2EFAKE1:');

safeStorage.isAsyncEncryptionAvailable = async () => true;
safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret';
safeStorage.encryptStringAsync = async (text) =>
  Buffer.concat([MAGIC, Buffer.from(Buffer.from(text).map((b) => b ^ 0x5a))]);
safeStorage.decryptStringAsync = async (blob) => {
  if (!Buffer.from(blob).subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('not ciphertext');
  }
  return {
    result: Buffer.from(Buffer.from(blob).subarray(MAGIC.length).map((b) => b ^ 0x5a)).toString(),
    shouldReEncrypt: false,
  };
};

import(pathToFileURL(process.env.E2E_REAL_MAIN).href).catch((error) => {
  console.error(error);
  process.exit(1);
});
