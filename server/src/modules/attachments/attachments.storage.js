import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors.js';

export const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024;

const FILE_TYPES = {
  pdf: { mimeType: 'application/pdf', extension: 'pdf' },
  png: { mimeType: 'image/png', extension: 'png' },
  jpeg: { mimeType: 'image/jpeg', extension: 'jpg' },
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function detectAttachmentType(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') return FILE_TYPES.pdf;
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return FILE_TYPES.png;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return FILE_TYPES.jpeg;
  }
  return null;
}

export function sanitizeOriginalName(filename) {
  const basename = String(filename || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .normalize('NFC');
  const sanitized = basename
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 255);
  return sanitized || 'attachment';
}

function getStorageFilePath(storagePath) {
  const [companyId, filename, ...extra] = String(storagePath).split('/');
  if (
    extra.length ||
    !UUID_PATTERN.test(companyId || '') ||
    !/^[0-9a-f-]{36}\.(pdf|png|jpg)$/i.test(filename || '')
  ) {
    throw new AppError(500, 'Chemin de stockage invalide.', 'INVALID_STORAGE_PATH');
  }

  const root = path.resolve(process.cwd(), env.uploadsDir);
  const filePath = path.resolve(root, companyId, filename);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    throw new AppError(500, 'Chemin de stockage invalide.', 'INVALID_STORAGE_PATH');
  }
  return filePath;
}

export async function writeAttachment(companyId, fileType, buffer) {
  const storagePath = `${companyId}/${randomUUID()}.${fileType.extension}`;
  const filePath = getStorageFilePath(storagePath);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, buffer, { flag: 'wx' });
  return storagePath;
}

export async function readAttachment(storagePath) {
  try {
    return await readFile(getStorageFilePath(storagePath));
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new AppError(404, 'Fichier de pièce jointe introuvable.', 'ATTACHMENT_NOT_FOUND');
    }
    throw error;
  }
}

export async function removeAttachment(storagePath) {
  try {
    await unlink(getStorageFilePath(storagePath));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}
