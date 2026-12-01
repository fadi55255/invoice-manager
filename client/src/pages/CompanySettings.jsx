/**
 * CompanySettings.jsx — Company details settings page (/settings).
 * Admins can edit the company name, address, contact details and logo.
 * Other roles see the same information read-only (permission `company.update`).
 */
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Copy,
  ImagePlus,
  Info,
  Loader2,
  Trash2,
} from 'lucide-react';
import { api } from '../api/api';
import { useAuth } from '../context/AuthContext';

const ACCEPTED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_LOGO_FILE_BYTES = 2 * 1024 * 1024; // file picked by the user
const MAX_LOGO_DATA_URL_LENGTH = 700_000; // what the server accepts (~500 KB)
const LOGO_MAX_SIZE_PX = 320; // logos are resized so they stay small

const EMPTY_FORM = {
  name: '',
  taxId: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  postalCode: '',
  country: '',
  logoUrl: null,
};

const FIELD_LIMITS = {
  name: 255,
  taxId: 100,
  email: 255,
  phone: 50,
  address: 500,
  city: 120,
  postalCode: 20,
  country: 120,
};

function toForm(company) {
  if (!company) return EMPTY_FORM;
  return Object.fromEntries(
    Object.keys(EMPTY_FORM).map((key) => [
      key,
      key === 'logoUrl' ? company.logoUrl ?? null : company[key] ?? '',
    ])
  );
}

function validate(values) {
  const errors = {};
  if (!values.name.trim()) {
    errors.name = 'Le nom de l’entreprise est obligatoire.';
  }
  if (values.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
    errors.email = "Le format de l'e-mail est invalide.";
  }
  for (const [key, max] of Object.entries(FIELD_LIMITS)) {
    if (!errors[key] && values[key].trim().length > max) {
      errors[key] = `${max} caractères maximum.`;
    }
  }
  return errors;
}

/** Reads an image file and returns a resized data URL (keeps transparency). */
function resizeLogo(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire le fichier.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Ce fichier n’est pas une image valide.'));
      img.onload = () => {
        const scale = Math.min(1, LOGO_MAX_SIZE_PX / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        const output = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        resolve(canvas.toDataURL(output, 0.9));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ------------------------------------------------------------------ */
/*  Small shared-style pieces (design system: inputs, labels, cards)   */
/* ------------------------------------------------------------------ */

const inputClass = (hasError, readOnly) =>
  `w-full h-[40px] px-3 border rounded-[8px] text-[14px] placeholder-[#9CA3AF] focus:outline-none focus:ring-2 transition-colors ${
    hasError
      ? 'border-[#E57373] focus:border-[#E57373] focus:ring-[#E57373]/15'
      : 'border-[#E5E7EB] focus:border-[#897DF9] focus:ring-[#897DF9]/15'
  } ${readOnly ? 'bg-[#F5F5F7] text-[#6B7280] cursor-default' : 'bg-white text-[#171717]'}`;

function Field({ id, label, required, error, helper, className = '', children }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-[13px] font-medium text-[#171717] mb-1.5">
        {label}
        {required && <span className="text-[#E57373]"> *</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 flex items-center gap-1 text-[12px] text-[#E57373]" role="alert">
          <AlertCircle size={12} className="shrink-0" />
          <span>{error}</span>
        </p>
      ) : (
        helper && <p className="mt-1.5 text-[12px] text-[#6B7280]">{helper}</p>
      )}
    </div>
  );
}

function Card({ title, description, children }) {
  return (
    <section className="bg-white border border-[#E5E7EB] rounded-[12px] shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
      <div className="px-6 pt-5 pb-4 border-b border-[#E5E7EB]">
        <h2 className="text-[18px] font-semibold text-[#171717]">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-[#6B7280]">{description}</p>}
      </div>
      <div className="p-6">{children}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function CompanySettings() {
  const { company, setCompany, can } = useAuth();
  const canEdit = can('company.update');

  const [saved, setSaved] = useState(company);
  const [values, setValues] = useState(() => toForm(company));
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null); // { type: 'success' | 'error', message }
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef(null);

  // Always load the latest details from the server.
  useEffect(() => {
    let cancelled = false;
    api
      .getBusiness()
      .then((data) => {
        if (cancelled) return;
        setSaved(data);
        setValues(toForm(data));
      })
      .catch((err) => {
        if (!cancelled) {
          setNotice({
            type: 'error',
            message: err.message || 'Impossible de charger les informations de l’entreprise.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const initial = toForm(saved);
  const changedFields = Object.keys(EMPTY_FORM).filter((key) =>
    key === 'logoUrl'
      ? (values.logoUrl || null) !== (initial.logoUrl || null)
      : values[key].trim() !== initial[key].trim()
  );
  const isDirty = changedFields.length > 0;

  const setField = (key) => (event) => {
    const next = { ...values, [key]: event.target.value };
    setValues(next);
    setNotice(null);
    if (errors[key]) setErrors(validate(next));
  };

  const handleLogoPicked = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow picking the same file again
    if (!file) return;
    setNotice(null);

    if (!ACCEPTED_LOGO_TYPES.includes(file.type)) {
      setErrors((prev) => ({ ...prev, logoUrl: 'Formats acceptés : PNG, JPEG ou WebP.' }));
      return;
    }
    if (file.size > MAX_LOGO_FILE_BYTES) {
      setErrors((prev) => ({ ...prev, logoUrl: 'Le fichier ne doit pas dépasser 2 Mo.' }));
      return;
    }
    try {
      const dataUrl = await resizeLogo(file);
      if (dataUrl.length > MAX_LOGO_DATA_URL_LENGTH) {
        setErrors((prev) => ({ ...prev, logoUrl: 'Ce logo est trop lourd, essayez une image plus simple.' }));
        return;
      }
      setErrors((prev) => ({ ...prev, logoUrl: undefined }));
      setValues((prev) => ({ ...prev, logoUrl: dataUrl }));
    } catch (err) {
      setErrors((prev) => ({ ...prev, logoUrl: err.message }));
    }
  };

  const handleRemoveLogo = () => {
    setNotice(null);
    setErrors((prev) => ({ ...prev, logoUrl: undefined }));
    setValues((prev) => ({ ...prev, logoUrl: null }));
  };

  const handleCancel = () => {
    setValues(toForm(saved));
    setErrors({});
    setNotice(null);
  };

  const handleCopyIdentifier = async () => {
    try {
      await navigator.clipboard?.writeText(saved?.identifier || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable: nothing to do */
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!canEdit || !isDirty) return;

    const nextErrors = validate(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).some((key) => nextErrors[key])) return;

    // Send only what changed.
    const payload = Object.fromEntries(
      changedFields.map((key) => [key, key === 'logoUrl' ? values.logoUrl : values[key].trim()])
    );

    setSaving(true);
    setNotice(null);
    try {
      const updated = await api.updateBusiness(payload);
      setSaved(updated);
      setValues(toForm(updated));
      setCompany((prev) => ({ ...prev, ...updated })); // sidebar shows the new name/logo
      setNotice({ type: 'success', message: 'Les informations de l’entreprise ont été enregistrées.' });
    } catch (err) {
      if (err.details && typeof err.details === 'object') setErrors(err.details);
      setNotice({ type: 'error', message: err.message || 'Erreur lors de l’enregistrement.' });
    } finally {
      setSaving(false);
    }
  };

  const disabled = !canEdit || saving;

  return (
    <div className="max-w-[880px]">
      <h1 className="text-[24px] font-semibold text-[#171717]">Paramètres de l’entreprise</h1>
      <p className="mt-1 text-[14px] text-[#6B7280]">
        Ces informations apparaissent sur vos factures et dans votre espace.
      </p>

      {!canEdit && !loading && (
        <div className="mt-5 flex items-start gap-2.5 px-4 py-3 rounded-[8px] bg-[#EDECFC] text-[13px] text-[#4B3FD1]">
          <Info size={16} className="mt-0.5 shrink-0" />
          <span>Seuls les administrateurs peuvent modifier les informations de l’entreprise.</span>
        </div>
      )}

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`mt-5 flex items-center gap-2.5 px-4 py-3 rounded-[8px] border text-[13px] ${
            notice.type === 'success'
              ? 'bg-[#3C9F91]/10 border-[#3C9F91]/40 text-[#2B7A6F]'
              : 'bg-[#E57373]/10 border-[#E57373] text-[#B91C1C]'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 size={16} className="shrink-0" />
          ) : (
            <AlertCircle size={16} className="shrink-0" />
          )}
          <span>{notice.message}</span>
        </div>
      )}

      {loading ? (
        <div className="mt-6 flex items-center gap-2 text-[14px] text-[#6B7280]">
          <Loader2 size={16} className="animate-spin" />
          Chargement…
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-6">
          {/* Logo */}
          <Card title="Logo" description="Affiché dans la barre latérale et sur vos factures.">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              <div className="w-[88px] h-[88px] shrink-0 rounded-[12px] border border-[#E5E7EB] bg-[#F5F5F7] flex items-center justify-center overflow-hidden">
                {values.logoUrl ? (
                  <img
                    src={values.logoUrl}
                    alt={`Logo de ${values.name || 'l’entreprise'}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <Building2 size={32} className="text-[#9CA3AF]" />
                )}
              </div>

              <div className="min-w-0">
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={ACCEPTED_LOGO_TYPES.join(',')}
                      onChange={handleLogoPicked}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={disabled}
                      className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] bg-white border border-[#E5E7EB] text-[14px] font-medium text-[#171717] hover:bg-[#F5F5F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#897DF9]/40 disabled:opacity-60 transition-colors"
                    >
                      <ImagePlus size={16} />
                      {values.logoUrl ? 'Changer le logo' : 'Importer un logo'}
                    </button>
                    {values.logoUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        disabled={disabled}
                        className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] bg-white border border-[#E57373] text-[14px] font-medium text-[#E57373] hover:bg-[#E57373]/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E57373]/40 disabled:opacity-60 transition-colors"
                      >
                        <Trash2 size={16} />
                        Supprimer
                      </button>
                    )}
                  </div>
                )}
                {errors.logoUrl ? (
                  <p className="mt-2 flex items-center gap-1 text-[12px] text-[#E57373]" role="alert">
                    <AlertCircle size={12} className="shrink-0" />
                    <span>{errors.logoUrl}</span>
                  </p>
                ) : canEdit ? (
                  <p className="mt-2 text-[12px] text-[#6B7280]">
                    PNG, JPEG ou WebP · 2 Mo maximum · format carré recommandé.
                  </p>
                ) : (
                  !values.logoUrl && (
                    <p className="text-[13px] text-[#6B7280]">Aucun logo pour le moment.</p>
                  )
                )}
              </div>
            </div>
          </Card>

          {/* General information */}
          <Card title="Informations générales">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
              <Field id="company-name" label="Nom de l’entreprise" required={canEdit} error={errors.name} className="sm:col-span-2">
                <input
                  id="company-name"
                  value={values.name}
                  onChange={setField('name')}
                  disabled={disabled}
                  placeholder="Ma société SARL"
                  className={inputClass(errors.name, !canEdit)}
                />
              </Field>

              <Field
                id="company-identifier"
                label="Identifiant de l’entreprise"
                helper="Partagez-le pour que vos collègues rejoignent l’entreprise."
              >
                <div className="flex gap-2">
                  <input
                    id="company-identifier"
                    value={saved?.identifier || ''}
                    readOnly
                    className={`${inputClass(false, true)} font-medium tabular-nums`}
                  />
                  <button
                    type="button"
                    onClick={handleCopyIdentifier}
                    title="Copier l’identifiant"
                    className="shrink-0 inline-flex items-center gap-1.5 h-[40px] px-3 rounded-[8px] bg-white border border-[#E5E7EB] text-[13px] font-medium text-[#171717] hover:bg-[#F5F5F7] transition-colors"
                  >
                    {copied ? <CheckCircle2 size={15} className="text-[#3C9F91]" /> : <Copy size={15} />}
                    <span>{copied ? 'Copié' : 'Copier'}</span>
                  </button>
                </div>
              </Field>

              <Field id="company-tax-id" label="NIF / RC" error={errors.taxId}>
                <input
                  id="company-tax-id"
                  value={values.taxId}
                  onChange={setField('taxId')}
                  disabled={disabled}
                  placeholder="001216098765432"
                  className={inputClass(errors.taxId, !canEdit)}
                />
              </Field>

              <Field id="company-email" label="E-mail" error={errors.email}>
                <input
                  id="company-email"
                  type="email"
                  value={values.email}
                  onChange={setField('email')}
                  disabled={disabled}
                  placeholder="contact@masociete.dz"
                  className={inputClass(errors.email, !canEdit)}
                />
              </Field>

              <Field id="company-phone" label="Téléphone" error={errors.phone}>
                <input
                  id="company-phone"
                  type="tel"
                  value={values.phone}
                  onChange={setField('phone')}
                  disabled={disabled}
                  placeholder="023 45 67 89"
                  className={inputClass(errors.phone, !canEdit)}
                />
              </Field>
            </div>
          </Card>

          {/* Address */}
          <Card title="Adresse">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
              <Field id="company-address" label="Adresse" error={errors.address} className="sm:col-span-2">
                <input
                  id="company-address"
                  value={values.address}
                  onChange={setField('address')}
                  disabled={disabled}
                  placeholder="14 Rue Didouche Mourad"
                  className={inputClass(errors.address, !canEdit)}
                />
              </Field>

              <Field id="company-city" label="Ville" error={errors.city}>
                <input
                  id="company-city"
                  value={values.city}
                  onChange={setField('city')}
                  disabled={disabled}
                  placeholder="Alger"
                  className={inputClass(errors.city, !canEdit)}
                />
              </Field>

              <Field id="company-postal-code" label="Code postal" error={errors.postalCode}>
                <input
                  id="company-postal-code"
                  value={values.postalCode}
                  onChange={setField('postalCode')}
                  disabled={disabled}
                  placeholder="16000"
                  className={inputClass(errors.postalCode, !canEdit)}
                />
              </Field>

              <Field id="company-country" label="Pays" error={errors.country}>
                <input
                  id="company-country"
                  value={values.country}
                  onChange={setField('country')}
                  disabled={disabled}
                  placeholder="Algérie"
                  className={inputClass(errors.country, !canEdit)}
                />
              </Field>
            </div>
          </Card>

          {canEdit && (
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={handleCancel}
                disabled={!isDirty || saving}
                className="h-[40px] px-4 rounded-[8px] bg-white border border-[#E5E7EB] text-[14px] font-medium text-[#171717] hover:bg-[#F5F5F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#897DF9]/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={!isDirty || saving}
                className="inline-flex items-center justify-center gap-2 h-[40px] px-4 rounded-[8px] bg-[#897DF9] hover:bg-[#7769E8] text-white text-[14px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-[#897DF9]/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {saving && <Loader2 size={16} className="animate-spin" />}
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
