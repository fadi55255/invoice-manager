import { Router } from 'express';
import { authenticate, requireCompany, requirePermission } from '../../middleware/auth.js';
import { attachmentsService } from './attachments.service.js';
import { attachmentIdParamSchema } from './attachments.schema.js';

export const attachmentsRouter = Router();

attachmentsRouter.use(authenticate, requireCompany);

attachmentsRouter.get(
  '/:id/download',
  requirePermission('invoices.read'),
  async (req, res, next) => {
    try {
      const { id } = attachmentIdParamSchema.parse(req.params);
      const { attachment, buffer } = await attachmentsService.download(
        id,
        req.user.company_id
      );
      const asciiName = attachment.originalName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
      res.setHeader('Content-Type', attachment.mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`
      );
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }
);

attachmentsRouter.delete(
  '/:id',
  requirePermission('invoices.update'),
  async (req, res, next) => {
    try {
      const { id } = attachmentIdParamSchema.parse(req.params);
      res.json({ data: await attachmentsService.delete(id, req.user) });
    } catch (error) {
      next(error);
    }
  }
);
