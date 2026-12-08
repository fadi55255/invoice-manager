// Mounted from invoices.routes.js (right after `invoicesRouter.use(authenticate);`):
//   import { invoiceDraftRouter } from './invoices.draft.routes.js';
//   invoicesRouter.use('/', invoiceDraftRouter);
import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.js';
import { draftIdParamSchema, updateDraftSchema } from './invoices.draft.schema.js';
import { updateDraft, deleteDraft, getDraftEditorData } from './invoices.draft.service.js';
import { generateInvoicePdf } from '../../shared/pdf/pdf.service.js';

export const invoiceDraftRouter = Router();

invoiceDraftRouter.get('/:id/editor', requirePermission('invoices.read'), async (req, res, next) => {
  try {
    const { id } = draftIdParamSchema.parse(req.params);
    res.json({ data: await getDraftEditorData(id, req.user.company_id) });
  } catch (err) { next(err); }
});

invoiceDraftRouter.put('/:id/draft', requirePermission('invoices.update'), async (req, res, next) => {
  try {
    const { id } = draftIdParamSchema.parse(req.params);
    const body = updateDraftSchema.parse(req.body);
    res.json({ data: await updateDraft(id, body, req.user) });
  } catch (err) { next(err); }
});

invoiceDraftRouter.delete('/:id/draft', requirePermission('invoices.update'), async (req, res, next) => {
  try {
    const { id } = draftIdParamSchema.parse(req.params);
    await deleteDraft(id, req.user);
    res.status(204).end();
  } catch (err) { next(err); }
});

invoiceDraftRouter.get('/:id/pdf', requirePermission('invoices.read'), async (req, res, next) => {
  try {
    const { id } = draftIdParamSchema.parse(req.params);
    const { buffer, filename } = await generateInvoicePdf(id, req.user.company_id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${filename}"`);
    res.send(buffer);
  } catch (err) { next(err); }
});