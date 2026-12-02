/** Lowercase hexadecimal encoding of bytes, such as a SHA-256 digest. */
export function hex(bytes: ArrayBuffer): string {
  let result = "";

  for (const byte of new Uint8Array(bytes)) result += byte.toString(16).padStart(2, "0");

  return result;
}
