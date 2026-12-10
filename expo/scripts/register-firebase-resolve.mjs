import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register('./firebase-resolve-hook.mjs', import.meta.url);
