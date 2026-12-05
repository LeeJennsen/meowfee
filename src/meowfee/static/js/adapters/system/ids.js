// adapters/system/ids — IdGeneratorPort: random UUIDs (crypto.randomUUID), 32 hex characters.

/** @returns {import("../../application/ports.js").IdGeneratorPort} */
export function cryptoIds(cryptoImpl = globalThis.crypto) {
  return {
    newId() {
      if (cryptoImpl?.randomUUID) return cryptoImpl.randomUUID().replace(/-/g, "");
      const b = new Uint8Array(16);
      cryptoImpl.getRandomValues(b);
      return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    },
  };
}
