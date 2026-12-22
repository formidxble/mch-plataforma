import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { Firestore } from '@google-cloud/firestore';
import { crearServidor } from './servidor';

const env = process.env;
const demo = env.MODO_DEMO === '1' || !!env.FIRESTORE_EMULATOR_HOST;
// El modo demostración deja entrar sin Google: solo se permite contra el emulador local.
if (demo && (!env.FIRESTORE_EMULATOR_HOST || env.K_SERVICE)) throw new Error('El modo demostración solo funciona con el emulador local.');
if (!demo && !(env.JWT_SECRET && env.GOOGLE_CLIENT_ID && env.DOMINIO)) throw new Error('Faltan JWT_SECRET, GOOGLE_CLIENT_ID o DOMINIO.');

const servidor = crearServidor(new Firestore(demo ? { projectId: 'demo-mch' } : {}), {
  demo, secreto: env.JWT_SECRET ?? randomBytes(32).toString('hex'), clienteGoogle: env.GOOGLE_CLIENT_ID ?? '',
  dominio: env.DOMINIO ?? '', carpetaPublica: join(import.meta.dirname, '..', 'publico'),
});
const puerto = Number(env.PORT ?? 8080);
servidor.listen(puerto, demo ? '127.0.0.1' : '0.0.0.0', () => console.log(`Abra http://localhost:${puerto}${demo ? ' (demostración con datos ficticios)' : ''}`));
