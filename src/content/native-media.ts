/** Pure shared syntax boundary for the content-addressed native image ID. */
export const NATIVE_MEDIA_ID_PREFIX = "native-image:";
const HEX_64 = /^[0-9a-f]{64}$/;

export function isValidContentHash(value: string): boolean {
  return HEX_64.test(value);
}

export function isValidNativeMediaId(value: string): boolean {
  return (
    value.startsWith(NATIVE_MEDIA_ID_PREFIX) &&
    isValidContentHash(value.slice(NATIVE_MEDIA_ID_PREFIX.length))
  );
}
