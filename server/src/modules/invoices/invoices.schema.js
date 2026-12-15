import { z } from 'zod';
import { INVOICE_STATUSES } from '../../shared/invoiceStatuses.js';
import { AppError } from '../../shared/errors.js';

function normalizeToken(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');
}

const STATUS_ALIASES = {
  draft: 'draft',
  brouillon: 'draft',
  sent: 'sent',
  envoyee: 'sent',
  envoye: 'sent',
  partially_paid: 'partially_paid',
  partiellement_payee: 'partially_paid',
  partiellement_paye: 'partially_paid',
  partial: 'partially_paid',
  paid: 'paid',
  payee: 'paid',
  paye: 'paid',
  overdue: 'overdue',
  en_retard: 'overdue',
  retard: 'overdue',
  void: 'void',
  cancelled: 'void',
  canceled: 'void',
  annulee: 'void',
  annule: 'void',
  archived: 'void',
  archivee: 'void',
  archive: 'void',
};

const DIRECTION_ALIASES = {
  vente: 'vente',
  ventes: 'vente',
  sales: 'vente',
  sale: 'vente',
  achat: 'achat',
  achats: 'achat',
  purchase: 'achat',
  purchases: 'achat',
};

const DATE_FIELD_ALIASES = {
  issuedate: 'issueDate',
  issue_date: 'issueDate',
  createdat: 'issueDate',
  created_at: 'issueDate',
  duedate: 'dueDate',
  due_date: 'dueDate',
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseStatusList(raw) {
  if (raw === undefined || raw === null) return undefined;

  const rawItems = Array.isArray(raw) ? raw : [raw];
  const parts = rawItems
    .flatMap((entry) => String(entry).split(','))
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length === 0) return undefined;

  const normalized = [];
  for (const part of parts) {
    const token = normalizeToken(part);
    if (token === 'all' || token === 'tous' || token === 'toutes') {
      return undefined;
    }
    const mapped = STATUS_ALIASES[token];
    if (!mapped) {
      throw new AppError(
        400,
        `Statut invalide "${part}". Statuts autorisés : ${INVOICE_STATUSES.join(', ')}.`,
        'VALIDATION_ERROR',
        { status: `Statut invalide "${part}".` }
      );
    }
    if (!normalized.includes(mapped)) {
      normalized.push(mapped);
    }
  }

  return normalized.length > 0 ? normalized : undefined;
}

function parseDirection(rawDirection, rawCategory) {
  const candidate = (rawDirection ?? rawCategory ?? '').trim();
  if (!candidate) return undefined;

  const token = normalizeToken(candidate);
  if (token === 'all' || token === 'tous' || token === 'toutes') {
    return undefined;
  }

  const mapped = DIRECTION_ALIASES[token];
  if (!mapped) {
    throw new AppError(
      400,
      'Direction invalide. Utilisez "vente" (sales) ou "achat" (purchase).',
      'VALIDATION_ERROR',
      { direction: 'Direction invalide.' }
    );
  }
  return mapped;
}

function parseIsoDateParam(raw, fieldName) {
  if (raw === undefined || raw === null) return undefined;
  const value = String(raw).trim();
  if (!value) return undefined;

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw new AppError(
      400,
      `${fieldName} doit être au format YYYY-MM-DD.`,
      'VALIDATION_ERROR',
      { [fieldName]: `${fieldName} doit être au format YYYY-MM-DD.` }
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    throw new AppError(
      400,
      `${fieldName} n'est pas une date valide (${value}).`,
      'VALIDATION_ERROR',
      { [fieldName]: `Date invalide : ${value}.` }
    );
  }

  return value;
}

function parseDateField(raw) {
  if (!raw || !String(raw).trim()) return 'issueDate';
  const token = normalizeToken(raw);
  const mapped = DATE_FIELD_ALIASES[token];
  if (!mapped) {
    throw new AppError(
      400,
      'dateField invalide. Utilisez "issueDate" ou "dueDate".',
      'VALIDATION_ERROR',
      { dateField: 'dateField invalide.' }
    );
  }
  return mapped;
}

function parseOptionalUuid(raw, fieldName) {
  if (raw === undefined || raw === null) return undefined;
  const value = String(raw).trim();
  if (!value) return undefined;
  if (!UUID_REGEX.test(value)) {
    throw new AppError(
      400,
      `${fieldName} invalide.`,
      'VALIDATION_ERROR',
      { [fieldName]: `${fieldName} invalide.` }
    );
  }
  return value;
}

export const invoiceIdParamSchema = z.object({
  id: z.string().uuid('Identifiant de facture invalide.'),
});

export const resendInvoiceSchema = z.object({
  to: z.string().trim().email('Adresse e-mail invalide.').optional(),
  message: z
    .string()
    .trim()
    .max(2000, 'Le message ne peut pas dépasser 2000 caractères.')
    .optional(),
});

export const voidRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, 'Le motif d’annulation doit contenir au moins 5 caractères.'),
});

export const voidApproveSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, 'Le motif d’annulation doit contenir au moins 5 caractères.')
    .optional(),
});

export const voidRejectSchema = z.object({
  rejection_reason: z
    .string()
    .trim()
    .optional(),
});

export const listInvoicesQuerySchema = z
  .object({
    status: z.union([z.string(), z.array(z.string())]).optional(),
    direction: z.string().optional(),
    category: z.string().optional(),
    contactId: z.string().optional(),
    q: z.string().optional(),
    search: z.string().optional(),
    dateFrom: z.string().optional(),
    dateTo: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    dateField: z.string().optional(),
    period: z.string().optional(),
    sortBy: z.string().optional(),
    sortOrder: z.string().optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(10),
  })
  .transform((raw) => {
    const statuses = parseStatusList(raw.status);
    const direction = parseDirection(raw.direction, raw.category);
    const contactId = parseOptionalUuid(raw.contactId, 'contactId');

    const dateFrom = parseIsoDateParam(
      raw.dateFrom !== undefined && raw.dateFrom !== '' ? raw.dateFrom : raw.startDate,
      'dateFrom'
    );
    const dateTo = parseIsoDateParam(
      raw.dateTo !== undefined && raw.dateTo !== '' ? raw.dateTo : raw.endDate,
      'dateTo'
    );

    if (dateFrom && dateTo && dateFrom > dateTo) {
      throw new AppError(
        400,
        'La date de début ne peut pas être postérieure à la date de fin.',
        'VALIDATION_ERROR',
        { dateRange: 'La date de début doit être antérieure ou égale à la date de fin.' }
      );
    }

    const dateField = parseDateField(raw.dateField);

    const periodRaw = (raw.period || '').trim().toLowerCase();
    const validPeriods = ['all', 'this_month', 'last_month', 'quarter'];
    const period = periodRaw || 'all';
    if (!validPeriods.includes(period)) {
      throw new AppError(
        400,
        `Période invalide "${period}". Valeurs autorisées : ${validPeriods.join(', ')}.`,
        'VALIDATION_ERROR',
        { period: 'Période invalide.' }
      );
    }

    const validSortBy = ['createdAt', 'dueDate', 'total', 'balance', 'number'];
    const sortBy = (raw.sortBy || '').trim() || 'createdAt';
    if (!validSortBy.includes(sortBy)) {
      throw new AppError(
        400,
        `Tri invalide "${sortBy}". Valeurs autorisées : ${validSortBy.join(', ')}.`,
        'VALIDATION_ERROR',
        { sortBy: 'Champ de tri invalide.' }
      );
    }

    const sortOrder = ((raw.sortOrder || '').trim().toLowerCase()) || 'desc';
    if (sortOrder !== 'asc' && sortOrder !== 'desc') {
      throw new AppError(
        400,
        'Ordre de tri invalide. Utilisez "asc" ou "desc".',
        'VALIDATION_ERROR',
        { sortOrder: 'Ordre de tri invalide.' }
      );
    }

    const q = (raw.q ?? raw.search ?? '').trim() || undefined;

    return {
      statuses,
      direction,
      contactId,
      q,
      dateFrom,
      dateTo,
      dateField,
      period,
      sortBy,
      sortOrder,
      page: raw.page,
      limit: raw.limit,
    };
  });
