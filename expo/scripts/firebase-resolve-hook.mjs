/** Node ESM needs an extension; Metro resolves `./firebase` → `firebase.native.js`. */
export async function resolve(specifier, context, nextResolve) {
  if (
    specifier === './firebase'
    || specifier === '../firebase'
    || specifier.endsWith('/data/firebase')
    || /(?:^|\/)firebase$/.test(specifier)
  ) {
    return nextResolve(`${specifier}.js`, context);
  }
  return nextResolve(specifier, context);
}
