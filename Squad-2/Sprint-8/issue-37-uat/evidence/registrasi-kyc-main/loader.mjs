import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/headers') return { url: new URL('./stubs/next-headers.mjs', import.meta.url).href, shortCircuit: true };
  if (specifier === 'next/cache') return { url: new URL('./stubs/next-cache.mjs', import.meta.url).href, shortCircuit: true };
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL && !/\.[a-zA-Z0-9]+(?:\?.*)?$/.test(specifier)) {
    const candidate = new URL(`${specifier}.ts`, context.parentURL);
    if (candidate.protocol === 'file:' && fs.existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
