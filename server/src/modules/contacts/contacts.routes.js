import { Router } from 'express';
import {
  authenticate,
  requireCompany,
  requirePermission,
} from '../../middleware/auth.js';
import {
  createContactSchema,
  listContactsQuerySchema,
  updateContactPatchSchema,
  updateContactPutSchema,
  uuidParamSchema,
} from './contacts.schema.js';
import { contactsService } from './contacts.service.js';

export const contactsRouter = Router();

// Every contact route: logged in + active member of a company.
contactsRouter.use(authenticate, requireCompany);

contactsRouter.get(
  '/',
  requirePermission('contacts.read'),
  async (req, res, next) => {
    try {
      const filters = listContactsQuerySchema.parse(req.query);
      const result = await contactsService.listContacts(
        req.user.company_id,
        filters
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

contactsRouter.get(
  '/:id',
  requirePermission('contacts.read'),
  async (req, res, next) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const contact = await contactsService.getContactById(
        req.user.company_id,
        id
      );
      res.json({ data: contact });
    } catch (err) {
      next(err);
    }
  }
);

contactsRouter.post(
  '/',
  requirePermission('contacts.create'),
  async (req, res, next) => {
    try {
      const input = createContactSchema.parse(req.body);
      const created = await contactsService.createContact(input, req.user);
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  }
);

contactsRouter.put(
  '/:id',
  requirePermission('contacts.update'),
  async (req, res, next) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const input = updateContactPutSchema.parse(req.body);
      const updated = await contactsService.updateContact(id, input, req.user);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  }
);

contactsRouter.patch(
  '/:id',
  requirePermission('contacts.update'),
  async (req, res, next) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const input = updateContactPatchSchema.parse(req.body);
      const updated = await contactsService.updateContact(id, input, req.user);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  }
);

contactsRouter.patch(
  '/:id/archive',
  requirePermission('contacts.archive'),
  async (req, res, next) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const archived = await contactsService.archiveContact(id, req.user);
      res.json({ data: archived });
    } catch (err) {
      next(err);
    }
  }
);

contactsRouter.patch(
  '/:id/restore',
  requirePermission('contacts.archive'),
  async (req, res, next) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const restored = await contactsService.restoreContact(id, req.user);
      res.json({ data: restored });
    } catch (err) {
      next(err);
    }
  }
);

contactsRouter.delete(
  '/:id',
  requirePermission('contacts.archive'),
  async (req, res, next) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const archived = await contactsService.archiveContact(id, req.user);
      res.json({ data: archived });
    } catch (err) {
      next(err);
    }
  }
);
