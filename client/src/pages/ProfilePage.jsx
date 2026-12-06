/**
 * ProfilePage.jsx — "Mon profil" (/profile). Every logged-in user can view and
 * update their OWN information (name, e-mail, phone) and change their password.
 * The API has no user id in the URL (/api/profile), so nobody can reach
 * another user's profile from this page.
 */
import { useEffect, useMemo, useState } from 'react';
import { Building2, CalendarDays, Clock, KeyRound, Loader2, Mail, Phone, Save, ShieldCheck } from 'lucide-react';
import { api } from '../api/api';
import { useAuth } from '../context/AuthContext';
import { AvatarInitial, RoleBadge } from '../components/Badges';
import { Card, Field, Notice } from '../components/FormControls';
import { inputClass, primaryButtonClass, secondaryButtonClass } from '../utils/formStyles';
import { formatDateFR, formatDateTimeFR } from '../utils/formatters';
import { validatePassword, validateProfile } from '../utils/profileValidation';


const toForm = (profile) => ({
  username: profile?.username || '',
  email: profile?.email || '',
  phone: profile?.phone || '',
});

function InfoRow({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start gap-3">
      <div className="w-8 h-8 shrink-0 rounded-[8px] bg-[#F5F5F7] flex items-center justify-center text-[#6B7280]">
        <Icon size={16} />
      </div>
      <div className="min-w-0">
        <p className="text-[12px] text-[#6B7280]">{label}</p>
        <p className="text-[14px] text-[#171717] break-words">{value}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Personal information                                               */
/* ------------------------------------------------------------------ */

function PersonalInfoCard({ profile, onSaved }) {
  const [values, setValues] = useState(() => toForm(profile));
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const initial = useMemo(() => toForm(profile), [profile]);
  const changed = useMemo(() => {
    const diff = {};
    for (const key of Object.keys(initial)) {
      if (values[key].trim() !== initial[key]) diff[key] = values[key].trim();
    }
    return diff;
  }, [values, initial]);
  const dirty = Object.keys(changed).length > 0;

  const setField = (key) => (event) => {
    const next = { ...values, [key]: event.target.value };
    setValues(next);
    if (submitted) setErrors(validateProfile(next));
  };

  const handleCancel = () => {
    setValues(initial);
    setErrors({});
    setSubmitted(false);
    setNotice(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitted(true);
    const nextErrors = validateProfile(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setNotice({ type: 'error', message: 'Corrigez les champs en rouge avant d’enregistrer.' });
      return;
    }
    if (!dirty) return;

    setSaving(true);
    setNotice(null);
    try {
      const updated = await api.updateProfile(changed);
      onSaved(updated);
      setValues(toForm(updated));
      setSubmitted(false);
      setNotice({ type: 'success', message: 'Vos informations ont été mises à jour.' });
    } catch (err) {
      if (err.details && typeof err.details === 'object') setErrors(err.details);
      setNotice({ type: 'error', message: err.message || 'Impossible d’enregistrer vos informations.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Informations personnelles" description="Ces informations sont visibles par les membres de votre entreprise.">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Notice notice={notice} onClose={() => setNotice(null)} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field id="profile-username" label="Nom d'utilisateur" required error={errors.username} className="md:col-span-2">
            <input
              id="profile-username"
              value={values.username}
              onChange={setField('username')}
              autoComplete="name"
              className={inputClass(errors.username)}
            />
          </Field>
          <Field id="profile-email" label="E-mail" required error={errors.email} helper="Utilisé pour vous connecter.">
            <input
              id="profile-email"
              type="email"
              value={values.email}
              onChange={setField('email')}
              autoComplete="email"
              className={inputClass(errors.email)}
            />
          </Field>
          <Field id="profile-phone" label="Téléphone" error={errors.phone} helper="Facultatif. Ex. : +213 555 12 34 56">
            <input
              id="profile-phone"
              type="tel"
              value={values.phone}
              onChange={setField('phone')}
              autoComplete="tel"
              placeholder="+213 …"
              className={inputClass(errors.phone)}
            />
          </Field>
        </div>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
          <button type="button" onClick={handleCancel} disabled={!dirty || saving} className={secondaryButtonClass}>
            Annuler
          </button>
          <button type="submit" disabled={!dirty || saving} className={primaryButtonClass}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Password                                                           */
/* ------------------------------------------------------------------ */

const EMPTY_PASSWORDS = { currentPassword: '', newPassword: '', confirmPassword: '' };

function SecurityCard() {
  const [values, setValues] = useState(EMPTY_PASSWORDS);
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const setField = (key) => (event) => {
    const next = { ...values, [key]: event.target.value };
    setValues(next);
    if (submitted) setErrors(validatePassword(next));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitted(true);
    const nextErrors = validatePassword(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    setNotice(null);
    try {
      const result = await api.changePassword(values.currentPassword, values.newPassword);
      setValues(EMPTY_PASSWORDS);
      setSubmitted(false);
      setNotice({ type: 'success', message: result?.message || 'Mot de passe mis à jour.' });
    } catch (err) {
      if (err.details && typeof err.details === 'object') setErrors(err.details);
      setNotice({ type: 'error', message: err.message || 'Impossible de changer le mot de passe.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Sécurité" description="Changez le mot de passe utilisé pour vous connecter.">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Notice notice={notice} onClose={() => setNotice(null)} />
        <Field id="current-password" label="Mot de passe actuel" required error={errors.currentPassword}>
          <input
            id="current-password"
            type="password"
            autoComplete="current-password"
            value={values.currentPassword}
            onChange={setField('currentPassword')}
            className={inputClass(errors.currentPassword)}
          />
        </Field>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field id="new-password" label="Nouveau mot de passe" required error={errors.newPassword} helper="8 caractères minimum.">
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={values.newPassword}
              onChange={setField('newPassword')}
              className={inputClass(errors.newPassword)}
            />
          </Field>
          <Field id="confirm-password" label="Confirmer le mot de passe" required error={errors.confirmPassword}>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={values.confirmPassword}
              onChange={setField('confirmPassword')}
              className={inputClass(errors.confirmPassword)}
            />
          </Field>
        </div>
        <div className="flex justify-end pt-2">
          <button type="submit" disabled={saving} className={`${primaryButtonClass} w-full sm:w-auto`}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
            {saving ? 'Mise à jour…' : 'Changer le mot de passe'}
          </button>
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function ProfilePage() {
  const { setUser } = useAuth();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getProfile()
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch((err) => {
        if (!cancelled) setLoadError({ type: 'error', message: err.message || 'Impossible de charger votre profil.' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaved = (updated) => {
    setProfile(updated);
    // Keep the sidebar (name / e-mail) in sync without reloading.
    setUser?.((prev) => (prev ? { ...prev, username: updated.username, email: updated.email, phone: updated.phone } : prev));
  };

  return (
    <div>
      <div>
        <h1 className="text-[24px] font-semibold text-[#171717]">Mon profil</h1>
        <p className="mt-1 text-[14px] text-[#6B7280]">Consultez et mettez à jour vos informations personnelles.</p>
      </div>

      {loading ? (
        <div className="mt-6 p-8 flex items-center justify-center gap-2 text-[14px] text-[#6B7280] bg-white border border-[#E5E7EB] rounded-[12px]">
          <Loader2 size={16} className="animate-spin" />
          Chargement…
        </div>
      ) : loadError ? (
        <Notice notice={loadError} className="mt-6" />
      ) : (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-6 items-start">
          {/* Summary */}
          <section className="bg-white border border-[#E5E7EB] rounded-[12px] shadow-[0_1px_3px_rgba(0,0,0,0.05)] overflow-hidden">
            <div className="h-[72px] bg-[#EDECFC]" />
            <div className="px-6 pb-6 -mt-9">
              <div className="w-[72px] h-[72px] rounded-full ring-4 ring-white bg-white flex items-center justify-center">
                <AvatarInitial name={profile.username} size="lg" />
              </div>
              <h2 className="mt-3 text-[18px] font-semibold text-[#171717] break-words">{profile.username}</h2>
              <p className="text-[13px] text-[#6B7280] break-words">{profile.email}</p>
              {profile.role && (
                <div className="mt-3">
                  <RoleBadge role={profile.role} />
                </div>
              )}
              <div className="mt-5 pt-5 border-t border-[#E5E7EB] space-y-4">
                <InfoRow icon={Building2} label="Entreprise" value={profile.company?.name || '—'} />
                <InfoRow icon={Mail} label="E-mail" value={profile.email} />
                <InfoRow icon={Phone} label="Téléphone" value={profile.phone || 'Non renseigné'} />
                <InfoRow icon={CalendarDays} label="Membre depuis" value={formatDateFR(profile.created_at)} />
                <InfoRow icon={Clock} label="Dernière connexion" value={formatDateTimeFR(profile.last_login_at, 'Jamais')} />
              </div>
              <p className="mt-5 flex items-start gap-2 text-[12px] text-[#6B7280]">
                <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[#3C9F91]" />
                Votre rôle est géré par l’administrateur de l’entreprise.
              </p>
            </div>
          </section>

          <div className="space-y-6 min-w-0">
            <PersonalInfoCard profile={profile} onSaved={handleSaved} />
            <SecurityCard />
          </div>
        </div>
      )}
    </div>
  );
}
