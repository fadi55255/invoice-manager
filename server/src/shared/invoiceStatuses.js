import { AppError } from './errors.js';

export const INVOICE_STATUSES = [
  'draft',
  'sent',
  'partially_paid',
  'paid',
  'overdue',
  'void',
];

export const INVOICE_STATUS_METADATA = {
  draft: {
    code: 'draft',
    labelFr: 'Brouillon',
    labelEn: 'Draft',
    description: 'Editable and deletable before sending.',
    editable: true,
    deletable: true,
    allowsPayment: false,
  },
  sent: {
    code: 'sent',
    labelFr: 'Envoyée',
    labelEn: 'Sent',
    description: 'Issued to contact; awaiting payment.',
    editable: false,
    deletable: false,
    allowsPayment: true,
  },
  partially_paid: {
    code: 'partially_paid',
    labelFr: 'Partiellement payée',
    labelEn: 'Partially paid',
    description: 'Partial payment received; remaining balance > 0.',
    editable: false,
    deletable: false,
    allowsPayment: true,
  },
  paid: {
    code: 'paid',
    labelFr: 'Payée',
    labelEn: 'Paid',
    description: 'Paid in full; balance is 0.',
    editable: false,
    deletable: false,
    allowsPayment: false,
  },
  overdue: {
    code: 'overdue',
    labelFr: 'En retard',
    labelEn: 'Overdue',
    description: 'Not fully paid and due date has passed.',
    editable: false,
    deletable: false,
    allowsPayment: true,
  },
  void: {
    code: 'void',
    labelFr: 'Annulée',
    labelEn: 'Void',
    description: 'Cancelled with reason; kept for audit history.',
    editable: false,
    deletable: false,
    allowsPayment: false,
  },
};

export const ALLOWED_TRANSITIONS = {
  draft: ['sent', 'void'],
  sent: ['partially_paid', 'paid', 'overdue', 'void'],
  partially_paid: ['paid', 'overdue', 'void'],
  overdue: ['partially_paid', 'paid', 'void'],
  paid: [],
  void: [],
};

export function assertCanTransition(currentStatus, nextStatus) {
  if (!ALLOWED_TRANSITIONS[currentStatus]?.includes(nextStatus)) {
    throw new AppError(
      400,
      'Transition de statut de facture invalide.',
      'INVALID_STATUS_TRANSITION',
      { currentStatus, nextStatus }
    );
  }
}
