export const cookieJar = new Map();
export async function cookies() {
  return {
    get: (key) => cookieJar.has(key) ? { value: cookieJar.get(key) } : undefined,
    set: (key, value) => cookieJar.set(key, value),
  };
}
