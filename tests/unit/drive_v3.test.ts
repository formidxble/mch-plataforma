import { beforeEach, describe, expect, it } from 'vitest';
import {
  assertUploadAllowed,
  base64ByteLength,
  DRIVE_LIMITS,
  quotaStatus,
  readFile,
  relocateFile,
  uploadFile,
} from '../../backends/shared/drive_v3';
import { isApiError } from '../../backends/shared/errors';
import { FakeDrive } from './simulator/fake_services';

const CARPETA = 'carpeta_evidencias_01';
const OTRA = 'carpeta_material_0002';
const MB = 1024 * 1024;

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return isApiError(e) ? e.code : 'NO_API_ERROR';
  }
  return undefined;
}

const b64 = (bytes: number) => Buffer.alloc(bytes, 7).toString('base64');

describe('drive_v3 · cuota', () => {
  it('clasifica ok / warn / blocked con umbrales 80 % y 95 %', () => {
    expect(quotaStatus({ limit: 100, usage: 50 }).level).toBe('ok');
    expect(quotaStatus({ limit: 100, usage: 80 }).level).toBe('warn');
    expect(quotaStatus({ limit: 100, usage: 95 })).toEqual({ usage: 95, limit: 100, ratio: 0.95, level: 'blocked' });
  });

  it('sin límite informado (almacenamiento agrupado) nunca bloquea', () => {
    expect(quotaStatus({ limit: null, usage: 10 ** 15 })).toEqual({ usage: 10 ** 15, limit: null, ratio: null, level: 'ok' });
  });

  it('rechaza umbrales incoherentes', () => {
    expect(codeOf(() => quotaStatus({ limit: 1, usage: 0 }, { warn: 0.9, block: 0.8 }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => quotaStatus({ limit: 1, usage: 0 }, { warn: 0, block: 0.8 }))).toBe('VALIDATION_ERROR');
  });

  it('bloquea si la subida haría cruzar el umbral crítico', () => {
    const drive = new FakeDrive();
    drive.quota = { limit: 100 * MB, usage: 94 * MB };
    expect(assertUploadAllowed(drive, 0.5 * MB).level).toBe('warn');
    expect(codeOf(() => assertUploadAllowed(drive, 1 * MB))).toBe('QUOTA_BLOCKED');
  });
});

describe('drive_v3 · base64', () => {
  it('calcula bytes sin decodificar', () => {
    for (const n of [1, 2, 3, 4, 5, 1000]) expect(base64ByteLength(b64(n))).toBe(n);
  });

  it('rechaza base64 no canónico, base64url o vacío', () => {
    for (const bad of ['', 'abc', 'ab$=', 'aGVsbG8', 'a-_b', 'aGVsbG9=', 'QR==']) {
      expect(codeOf(() => base64ByteLength(bad)), bad).toBe('VALIDATION_ERROR');
    }
  });
});

describe('drive_v3 · subida', () => {
  let drive: FakeDrive;
  beforeEach(() => {
    drive = new FakeDrive();
  });

  it('sube a la carpeta indicada y suma uso de cuota', () => {
    const meta = uploadFile(drive, { name: '  certificado.pdf ', mimeType: 'application/pdf', dataBase64: b64(2048), folderId: CARPETA });
    expect(meta).toMatchObject({ name: 'certificado.pdf', mimeType: 'application/pdf', size: 2048, parents: [CARPETA], trashed: false });
    expect(drive.quota.usage).toBe(2048);
  });

  it('valida nombre, tipo, carpeta y tamaño antes de llamar a Drive', () => {
    const ok = { name: 'a.pdf', mimeType: 'application/pdf', dataBase64: b64(10), folderId: CARPETA };
    expect(codeOf(() => uploadFile(drive, { ...ok, name: '' }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => uploadFile(drive, { ...ok, name: 'x'.repeat(201) }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => uploadFile(drive, { ...ok, name: 'a\nb.pdf' }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => uploadFile(drive, { ...ok, mimeType: 'application/x-msdownload' }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => uploadFile(drive, { ...ok, mimeType: 'application/vnd.google-apps.document' }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => uploadFile(drive, { ...ok, folderId: '../raiz' }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => uploadFile(drive, { ...ok, dataBase64: 123 }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => uploadFile(drive, { ...ok, dataBase64: 'no es base64' }))).toBe('VALIDATION_ERROR');
    expect(drive.calls).toMatchObject({ getQuota: 0, createFile: 0 });
  });

  it('rechaza archivos sobre el máximo sin consultar cuota', () => {
    const limits = { ...DRIVE_LIMITS, maxUploadBytes: 1000 };
    expect(codeOf(() => uploadFile(drive, { name: 'a.png', mimeType: 'image/png', dataBase64: b64(1001), folderId: CARPETA }, { limits }))).toBe('VALIDATION_ERROR');
    expect(drive.calls.getQuota).toBe(0);
  });

  it('con cuota bloqueada responde QUOTA_BLOCKED y no crea nada', () => {
    drive.quota = { limit: 1000, usage: 960 };
    expect(codeOf(() => uploadFile(drive, { name: 'a.png', mimeType: 'image/png', dataBase64: b64(10), folderId: CARPETA }))).toBe('QUOTA_BLOCKED');
    expect(drive.calls.createFile).toBe(0);
  });

  it('el máximo de subida cabe en el cuerpo que acepta el router', () => {
    const base64Chars = Math.ceil(DRIVE_LIMITS.maxUploadBytes / 3) * 4;
    expect(base64Chars + 100_000).toBeLessThanOrEqual(14_500_000);
  });
});

describe('drive_v3 · lectura autorizada', () => {
  let drive: FakeDrive;
  beforeEach(() => {
    drive = new FakeDrive();
  });

  it('lee archivos de una carpeta permitida', () => {
    const f = drive.seed({ parents: [CARPETA] }, b64(30));
    const res = readFile(drive, f.id, { allowedFolderIds: [CARPETA] });
    expect(res.meta.id).toBe(f.id);
    expect(res.dataBase64).toBe(b64(30));
  });

  it('niega con FORBIDDEN fuera de carpetas permitidas, en papelera o inexistente (sin distinguir)', () => {
    const fuera = drive.seed({ parents: [OTRA] });
    const papelera = drive.seed({ parents: [CARPETA], trashed: true });
    for (const id of [fuera.id, papelera.id, 'no_existe_000000']) {
      expect(codeOf(() => readFile(drive, id, { allowedFolderIds: [CARPETA] }))).toBe('FORBIDDEN');
    }
    expect(codeOf(() => readFile(drive, fuera.id, { allowedFolderIds: [] }))).toBe('FORBIDDEN');
    expect(drive.calls.readFileBase64).toBe(0);
  });

  it('no descarga documentos nativos de Google ni archivos sobre el máximo', () => {
    const doc = drive.seed({ parents: [CARPETA], mimeType: 'application/vnd.google-apps.document', size: 0 });
    const grande = drive.seed({ parents: [CARPETA], size: 20 * MB });
    expect(codeOf(() => readFile(drive, doc.id, { allowedFolderIds: [CARPETA] }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => readFile(drive, grande.id, { allowedFolderIds: [CARPETA] }))).toBe('VALIDATION_ERROR');
    expect(drive.calls.readFileBase64).toBe(0);
  });

  it('valida el formato del fileId', () => {
    expect(codeOf(() => readFile(drive, 'a/b', { allowedFolderIds: [CARPETA] }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => readFile(drive, undefined, { allowedFolderIds: [CARPETA] }))).toBe('VALIDATION_ERROR');
  });
});

describe('drive_v3 · reubicación', () => {
  it('deja una sola carpeta padre y es idempotente', () => {
    const drive = new FakeDrive();
    const f = drive.seed({ parents: [CARPETA, 'carpeta_extra_000003'] });
    expect(relocateFile(drive, f.id, OTRA)).toBe(true);
    expect(drive.getFile(f.id).parents).toEqual([OTRA]);
    expect(relocateFile(drive, f.id, OTRA)).toBe(false);
    expect(drive.calls.setParents).toBe(1);
  });

  it('si ya estaba en el destino solo quita las otras carpetas', () => {
    const drive = new FakeDrive();
    const f = drive.seed({ parents: [OTRA, CARPETA] });
    expect(relocateFile(drive, f.id, OTRA)).toBe(true);
    expect(drive.getFile(f.id).parents).toEqual([OTRA]);
  });

  it('no mueve archivos en papelera ni acepta destinos inválidos', () => {
    const drive = new FakeDrive();
    const f = drive.seed({ parents: [CARPETA], trashed: true });
    expect(codeOf(() => relocateFile(drive, f.id, OTRA))).toBe('FORBIDDEN');
    expect(codeOf(() => relocateFile(drive, f.id, ''))).toBe('VALIDATION_ERROR');
  });
});
