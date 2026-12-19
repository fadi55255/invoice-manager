const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value) {
  if (!ISO_DATE_RE.test(String(value || ''))) return false;
  const [y, m, d] = String(value).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

export function validateInvoice(body) {
  const errors = {};
  const direction = body?.direction;

  if (direction !== 'vente' && direction !== 'achat') {
    errors.direction = 'La direction doit être "vente" ou "achat".';
  }

  if (!body?.contactId || typeof body.contactId !== 'string') {
    errors.contactId =
      direction === 'achat' ? 'Le fournisseur est obligatoire.' : 'Le client est obligatoire.';
  }

  if (!isValidIsoDate(body?.issueDate)) {
    errors.issueDate = "La date d'émission (YYYY-MM-DD) est obligatoire.";
  }

  if (!isValidIsoDate(body?.dueDate)) {
    errors.dueDate = "La date d'échéance (YYYY-MM-DD) est obligatoire.";
  } else if (isValidIsoDate(body?.issueDate) && body.dueDate < body.issueDate) {
    errors.dueDate = "La date d'échéance ne peut pas précéder la date d'émission.";
  }

  if (body?.supplierReference !== undefined && body?.supplierReference !== null) {
    const ref = String(body.supplierReference).trim();
    if (ref.length > 120) {
      errors.supplierReference = 'La référence fournisseur ne doit pas dépasser 120 caractères.';
    }
    if (direction === 'vente' && ref.length > 0) {
      errors.supplierReference = 'La référence fournisseur est réservée aux factures d’achat.';
    }
  }

  const items = Array.isArray(body?.items) ? body.items : [];
  if (items.length === 0) {
    errors.items = 'Au moins une ligne de facture est requise.';
  } else {
    const itemErrors = {};
    items.forEach((item, idx) => {
      const lineErr = {};
      if (!item || typeof item.description !== 'string' || !item.description.trim()) {
        lineErr.description = 'La désignation est obligatoire.';
      }
      const qty = Number(item?.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        lineErr.quantity = 'La quantité doit être supérieure à 0.';
      }
      const unitPrice = Number(item?.unitPrice);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        lineErr.unitPrice = 'Le prix unitaire doit être supérieur ou égal à 0.';
      }
      const taxRate = Number(item?.taxRate);
      if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
        lineErr.taxRate = 'Le taux de TVA doit être compris entre 0 et 100.';
      }
      if (Object.keys(lineErr).length > 0) {
        itemErrors[idx] = lineErr;
      }
    });
    if (Object.keys(itemErrors).length > 0) {
      errors.itemErrors = itemErrors;
    }
  }

  return {
    errors,
    isValid: Object.keys(errors).length === 0,
  };
}
