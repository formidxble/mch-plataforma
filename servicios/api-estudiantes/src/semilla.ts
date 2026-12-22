import { Firestore } from '@google-cloud/firestore';
import { sembrar } from './datos-ficticios';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Los datos ficticios solo se cargan en el emulador local.');
await sembrar(new Firestore({ projectId: 'demo-mch' }));
