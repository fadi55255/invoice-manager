import multer from 'multer';
import { AppError } from '../../shared/errors.js';
import { MAX_ATTACHMENT_SIZE } from './attachments.storage.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_SIZE, files: 1 },
});

export function uploadAttachmentFile(req, res, next) {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return next(
        new AppError(413, 'Le fichier ne peut pas dépasser 5 Mo.', 'FILE_TOO_LARGE')
      );
    }
    if (error instanceof multer.MulterError) {
      return next(
        new AppError(400, 'Un seul fichier nommé "file" est accepté.', 'NO_FILE_PROVIDED')
      );
    }
    return next(error);
  });
}
