import { AppError } from '../../shared/errors.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { attachmentsRepository } from './attachments.repository.js';
import {
  detectAttachmentType,
  MAX_ATTACHMENT_SIZE,
  readAttachment,
  removeAttachment,
  sanitizeOriginalName,
  writeAttachment,
} from './attachments.storage.js';

function decodeMulterFilename(filename) {
  const value = String(filename || '');
  const decoded = Buffer.from(value, 'latin1').toString('utf8');
  // Multer/busboy can expose UTF-8 header bytes as latin1. Correct Unicode
  // names usually become invalid UTF-8 here, so keep those original values.
  return decoded !== value && !decoded.includes('\uFFFD') ? decoded : value;
}

function validateFile(file) {
  if (!file) {
    throw new AppError(400, 'Aucun fichier fourni.', 'NO_FILE_PROVIDED');
  }
  const sizeBytes = Buffer.isBuffer(file.buffer) ? file.buffer.length : Number(file.size || 0);
  if (sizeBytes > MAX_ATTACHMENT_SIZE || Number(file.size || 0) > MAX_ATTACHMENT_SIZE) {
    throw new AppError(413, 'Le fichier ne peut pas dépasser 5 Mo.', 'FILE_TOO_LARGE');
  }

  const fileType = detectAttachmentType(file.buffer);
  if (!fileType) {
    throw new AppError(
      400,
      'Type de fichier non accepté. Utilisez un PDF, PNG ou JPG/JPEG valide.',
      'UNSUPPORTED_FILE_TYPE'
    );
  }
  return {
    fileType,
    sizeBytes,
    originalName: sanitizeOriginalName(decodeMulterFilename(file.originalname)),
  };
}

async function requireInvoice(invoiceId, companyId) {
  if (!(await attachmentsRepository.invoiceExists(invoiceId, companyId))) {
    throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
  }
}

export const attachmentsService = {
  async upload(invoiceId, file, user) {
    const { fileType, sizeBytes, originalName } = validateFile(file);
    await requireInvoice(invoiceId, user.company_id);

    const storagePath = await writeAttachment(user.company_id, fileType, file.buffer);
    let attachment;
    try {
      attachment = await attachmentsRepository.create(
        invoiceId,
        user.company_id,
        user.id || null,
        {
          originalName,
          storagePath,
          mimeType: fileType.mimeType,
          sizeBytes,
        }
      );
    } catch (error) {
      try {
        await removeAttachment(storagePath);
      } catch (cleanupError) {
        console.error('Could not remove unreferenced invoice attachment:', cleanupError);
      }
      throw error;
    }

    if (!attachment) {
      await removeAttachment(storagePath);
      throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
    }

    await logActivity({
      entityType: 'attachment',
      entityId: attachment.id,
      action: 'uploaded',
      actor: user,
      companyId: user.company_id,
      metadata: { invoiceId, originalName, sizeBytes },
    });
    return attachment;
  },

  async list(invoiceId, companyId) {
    await requireInvoice(invoiceId, companyId);
    return attachmentsRepository.listForInvoice(invoiceId, companyId);
  },

  async download(id, companyId) {
    const attachment = await attachmentsRepository.findById(id, companyId);
    if (!attachment) {
      throw new AppError(404, 'Pièce jointe introuvable.', 'ATTACHMENT_NOT_FOUND');
    }
    return { attachment, buffer: await readAttachment(attachment.storagePath) };
  },

  async delete(id, user) {
    const attachment = await attachmentsRepository.deleteById(id, user.company_id);
    if (!attachment) {
      throw new AppError(404, 'Pièce jointe introuvable.', 'ATTACHMENT_NOT_FOUND');
    }
    await removeAttachment(attachment.storagePath);
    await logActivity({
      entityType: 'attachment',
      entityId: attachment.id,
      action: 'deleted',
      actor: user,
      companyId: user.company_id,
      metadata: { invoiceId: attachment.invoiceId, originalName: attachment.originalName },
    });
    return { id: attachment.id };
  },
};
