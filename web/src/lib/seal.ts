// Locks an AI key in the browser. Only the reading program has the other half (collector/vault.py).
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export const canSeal = () => typeof crypto !== "undefined" && !!crypto.subtle && !!process.env.NEXT_PUBLIC_READER_KEY;

export async function seal(secret: string, owner: string, provider: string): Promise<string> {
  const utf8 = new TextEncoder();
  const lock = await crypto.subtle.importKey("spki", bytes(process.env.NEXT_PUBLIC_READER_KEY!), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  // The label ties the locked key to this person and provider: copied to another row, it does not open.
  const out = await crypto.subtle.encrypt({ name: "RSA-OAEP", label: utf8.encode(`${owner}:${provider}`) }, lock, utf8.encode(secret));
  return btoa(String.fromCharCode(...new Uint8Array(out)));
}
