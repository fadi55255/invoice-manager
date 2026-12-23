/**
 * UsersPage.jsx — Users screen (/users, admin only: permissions `members.read` / `members.manage`).
 * Lists the company's users, creates accounts, changes roles, approves join
 * requests and deactivates / reactivates accounts.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  Search,
  UserCheck,
  UserPlus,
  Users as UsersIcon,
  UserX,
} from 'lucide-react';
import { api } from '../api/api';
import { useAuth } from '../context/AuthContext';
import { AvatarInitial, RoleBadge, UserStatusBadge } from '../components/Badges';
import EmptyState from '../components/EmptyState';
import { Field, Modal, Notice } from '../components/FormControls';
import {
  destructiveButtonClass,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
} from '../utils/formStyles';
import { formatDateFR, formatDateTimeFR } from '../utils/formatters';
import { ROLE_LABELS } from '../utils/permissions';

const ROLE_OPTIONS = ['admin', 'accountant', 'viewer'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const TABS = [
  { id: 'all', label: 'Tous' },
  { id: 'active', label: 'Actifs' },
  { id: 'pending', label: 'En attente' },
  { id: 'deactivated', label: 'Désactivés' },
];

const smallSelectClass =
  'h-[36px] rounded-[8px] border border-[#E5E7EB] bg-white px-2 text-[13px] text-[#171717] focus:outline-none focus:border-[#897DF9] focus:ring-2 focus:ring-[#897DF9]/15 disabled:opacity-60';
const smallButton =
  'inline-flex items-center gap-1.5 h-[36px] px-3 rounded-[8px] text-[13px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2';

/* ------------------------------------------------------------------ */
/*  Create user modal                                                  */
/* ------------------------------------------------------------------ */

function validateNewUser(values) {
  const errors = {};
  const username = values.username.trim();
  if (username.length < 2) errors.username = "Le nom d'utilisateur doit contenir au moins 2 caractères.";
  else if (username.length > 100) errors.username = '100 caractères maximum.';
  if (!values.email.trim()) errors.email = "L'adresse e-mail est obligatoire.";
  else if (!EMAIL_RE.test(values.email.trim())) errors.email = "Le format de l'e-mail est invalide.";
  if (values.passwordMode === 'custom') {
    if (values.password.length < 8) errors.password = 'Le mot de passe doit contenir au moins 8 caractères.';
    else if (values.password.length > 72) errors.password = '72 caractères maximum.';
  }
  return errors;
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard?.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard unavailable */
        }
      }}
      className={`${smallButton} shrink-0 border border-[#E5E7EB] bg-white text-[#171717] hover:bg-[#F5F5F7] focus-visible:ring-[#897DF9]/40`}
    >
      {copied ? <Check size={14} className="text-[#3C9F91]" /> : <Copy size={14} />}
      {copied ? 'Copié' : 'Copier'}
    </button>
  );
}

function CreateUserModal({ onClose, onCreated }) {
  const [values, setValues] = useState({
    username: '',
    email: '',
    role: 'viewer',
    passwordMode: 'generate',
    password: '',
  });
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState(null);
  const [result, setResult] = useState(null); // { user, temporaryPassword }

  const setField = (key) => (event) => {
    const next = { ...values, [key]: event.target.value };
    setValues(next);
    if (submitted) setErrors(validateNewUser(next));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitted(true);
    const nextErrors = validateNewUser(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    setServerError(null);
    try {
      const response = await api.createUser({
        username: values.username.trim(),
        email: values.email.trim(),
        role: values.role,
        ...(values.passwordMode === 'custom' ? { password: values.password } : {}),
      });
      onCreated(response.data);
      setResult({ user: response.data, temporaryPassword: response.temporaryPassword });
    } catch (err) {
      if (err.details && typeof err.details === 'object') setErrors(err.details);
      setServerError({ type: 'error', message: err.message || 'Impossible de créer l’utilisateur.' });
    } finally {
      setSaving(false);
    }
  };

  if (result) {
    return (
      <Modal
        title="Utilisateur créé"
        onClose={onClose}
        footer={
          <button type="button" onClick={onClose} className={primaryButtonClass}>
            Terminé
          </button>
        }
      >
        <Notice
          notice={{
            type: 'success',
            message: `${result.user.username} peut maintenant se connecter en tant que ${ROLE_LABELS[result.user.role].toLowerCase()}.`,
          }}
        />
        <dl className="mt-4 space-y-3">
          <div>
            <dt className="text-[12px] font-medium text-[#6B7280]">E-mail de connexion</dt>
            <dd className="mt-1 flex items-center gap-2">
              <span className="flex-1 min-w-0 truncate h-[36px] leading-[36px] px-3 rounded-[8px] bg-[#F5F5F7] text-[14px] text-[#171717]">
                {result.user.email}
              </span>
              <CopyButton text={result.user.email} />
            </dd>
          </div>
          {result.temporaryPassword && (
            <div>
              <dt className="text-[12px] font-medium text-[#6B7280]">Mot de passe temporaire</dt>
              <dd className="mt-1 flex items-center gap-2">
                <span className="flex-1 min-w-0 h-[36px] leading-[36px] px-3 rounded-[8px] bg-[#F5F5F7] text-[14px] font-medium tracking-wide text-[#171717] tabular-nums">
                  {result.temporaryPassword}
                </span>
                <CopyButton text={result.temporaryPassword} />
              </dd>
            </div>
          )}
        </dl>
        {result.temporaryPassword && (
          <p className="mt-4 text-[12px] text-[#6B7280]">
            Ce mot de passe ne sera plus affiché. Communiquez-le à l’utilisateur : il pourra le
            changer depuis sa page « Mon profil ».
          </p>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      title="Ajouter un utilisateur"
      description="Le compte est créé directement dans votre entreprise."
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass} disabled={saving}>
            Annuler
          </button>
          <button type="submit" form="create-user-form" className={primaryButtonClass} disabled={saving}>
            {saving && <Loader2 size={16} className="animate-spin" />}
            {saving ? 'Création…' : 'Créer l’utilisateur'}
          </button>
        </>
      }
    >
      <form id="create-user-form" onSubmit={handleSubmit} noValidate className="space-y-4">
        <Notice notice={serverError} />
        <Field id="new-user-name" label="Nom d'utilisateur" required error={errors.username}>
          <input
            id="new-user-name"
            value={values.username}
            onChange={setField('username')}
            placeholder="Karim Benali"
            autoFocus
            className={inputClass(errors.username)}
          />
        </Field>
        <Field id="new-user-email" label="E-mail" required error={errors.email}>
          <input
            id="new-user-email"
            type="email"
            value={values.email}
            onChange={setField('email')}
            placeholder="karim@entreprise.dz"
            className={inputClass(errors.email)}
          />
        </Field>
        <Field id="new-user-role" label="Rôle" required error={errors.role}>
          <select id="new-user-role" value={values.role} onChange={setField('role')} className={inputClass(errors.role)}>
            {ROLE_OPTIONS.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </Field>

        <fieldset>
          <legend className="block text-[13px] font-medium text-[#171717] mb-1.5">Mot de passe</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {[
              { id: 'generate', label: 'Générer un mot de passe temporaire' },
              { id: 'custom', label: 'Choisir un mot de passe' },
            ].map((option) => (
              <label
                key={option.id}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-[8px] border text-[13px] cursor-pointer transition-colors ${
                  values.passwordMode === option.id
                    ? 'border-[#897DF9] bg-[#EDECFC] text-[#171717]'
                    : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F5F5F7]'
                }`}
              >
                <input
                  type="radio"
                  name="passwordMode"
                  value={option.id}
                  checked={values.passwordMode === option.id}
                  onChange={setField('passwordMode')}
                  className="accent-[#897DF9]"
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>

        {values.passwordMode === 'custom' && (
          <Field
            id="new-user-password"
            label="Mot de passe initial"
            required
            error={errors.password}
            helper="8 caractères minimum. L’utilisateur pourra le changer depuis son profil."
          >
            <input
              id="new-user-password"
              type="password"
              autoComplete="new-password"
              value={values.password}
              onChange={setField('password')}
              className={inputClass(errors.password)}
            />
          </Field>
        )}
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function UsersPage() {
  const { user: currentUser, can } = useAuth();
  const canManage = can('members.manage');

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [confirmUser, setConfirmUser] = useState(null); // user to deactivate
  const [pendingRoles, setPendingRoles] = useState({}); // userId -> role chosen before approval

  useEffect(() => {
    let cancelled = false;
    api
      .listUsers()
      .then((data) => {
        if (!cancelled) setUsers(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setNotice({ type: 'error', message: err.message || 'Impossible de charger les utilisateurs.' });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const counts = useMemo(
    () => ({
      all: users.length,
      active: users.filter((u) => u.membership_status === 'active').length,
      pending: users.filter((u) => u.membership_status === 'pending').length,
      deactivated: users.filter((u) => u.membership_status === 'deactivated').length,
    }),
    [users]
  );

  const visibleUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (tab !== 'all' && u.membership_status !== tab) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (ROLE_LABELS[u.role] || '').toLowerCase().includes(q)
      );
    });
  }, [users, tab, search]);

  const replaceUser = (updated) =>
    setUsers((prev) => prev.map((u) => (u.id === updated.id ? { ...u, ...updated } : u)));

  /** Runs one action on a row and shows the success / error message. */
  async function runAction(userId, action, successMessage) {
    setBusyId(userId);
    setNotice(null);
    try {
      const updated = await action();
      if (updated) replaceUser(updated);
      setNotice({ type: 'success', message: successMessage });
      return true;
    } catch (err) {
      setNotice({ type: 'error', message: err.message || 'L’action a échoué.' });
      return false;
    } finally {
      setBusyId(null);
    }
  }

  const handleRoleChange = (target, role) =>
    runAction(
      target.id,
      () => api.changeUserRole(target.id, role),
      `${target.username} est maintenant ${ROLE_LABELS[role].toLowerCase()}.`
    );

  const handleApprove = (target) => {
    const role = pendingRoles[target.id] || 'viewer';
    return runAction(
      target.id,
      () => api.approveMembership(target.id, role),
      `La demande de ${target.username} a été approuvée (${ROLE_LABELS[role].toLowerCase()}).`
    );
  };

  const handleReject = async (target) => {
    setBusyId(target.id);
    setNotice(null);
    try {
      await api.rejectMembership(target.id);
      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      setNotice({ type: 'success', message: `La demande de ${target.username} a été refusée.` });
    } catch (err) {
      setNotice({ type: 'error', message: err.message || 'L’action a échoué.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeactivate = async () => {
    const target = confirmUser;
    const ok = await runAction(
      target.id,
      () => api.deactivateUser(target.id),
      `Le compte de ${target.username} a été désactivé.`
    );
    if (ok) setConfirmUser(null);
  };

  const handleReactivate = (target) =>
    runAction(
      target.id,
      () => api.reactivateUser(target.id),
      `Le compte de ${target.username} a été réactivé.`
    );

  const stats = [
    { label: 'Utilisateurs actifs', value: counts.active, icon: UserCheck, tone: 'bg-[#E3F8EC] text-[#3C9F91]' },
    { label: 'Demandes en attente', value: counts.pending, icon: UserPlus, tone: 'bg-[#FEF1EC] text-[#F28B65]' },
    { label: 'Comptes désactivés', value: counts.deactivated, icon: UserX, tone: 'bg-[#F3F4F6] text-[#9CA3AF]' },
  ];

  return (
    <div className="w-full min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold text-[#171717]">Utilisateurs</h1>
          <p className="mt-1 text-[14px] text-[#6B7280]">
            Gérez les comptes, les rôles et les accès de votre entreprise.
          </p>
        </div>
        {canManage && (
          <button type="button" onClick={() => setShowCreate(true)} className={`${primaryButtonClass} shrink-0`}>
            <UserPlus size={16} />
            Ajouter un utilisateur
          </button>
        )}
      </div>

      {/* KPI cards */}
      <div className="mt-6 grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
        {stats.map(({ label, value, icon: Icon, tone }) => (
          <div
            key={label}
            className="flex min-w-0 items-center gap-4 rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.05)]"
          >
            <div className={`w-10 h-10 rounded-[10px] flex items-center justify-center ${tone}`}>
              <Icon size={20} />
            </div>
            <div>
              <p className="text-[13px] text-[#6B7280]">{label}</p>
              <p className="text-[28px] leading-tight font-semibold text-[#171717] tabular-nums">
                {loading ? '–' : value}
              </p>
            </div>
          </div>
        ))}
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} className="mt-5" />

      {/* Tabs + search */}
      <div className="mt-6 flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex max-w-full min-w-0 items-center self-start overflow-x-auto rounded-[10px] bg-[#EFF1F5] p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 rounded-[8px] text-[13px] font-medium whitespace-nowrap transition-all ${
                tab === t.id ? 'bg-white text-[#171717] shadow-xs' : 'text-[#6B7280] hover:text-[#171717]'
              }`}
            >
              {t.label} ({counts[t.id]})
            </button>
          ))}
        </div>
        <div className="relative w-full min-w-0 lg:w-[260px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7280] pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher un utilisateur"
            aria-label="Rechercher un utilisateur"
            className={`${inputClass(false)} pl-9`}
          />
        </div>
      </div>

      {/* Table */}
      <div className="mt-4 w-full max-w-full min-w-0 overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-[14px] text-[#6B7280]">
            <Loader2 size={16} className="animate-spin" />
            Chargement…
          </div>
        ) : visibleUsers.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={UsersIcon}
              title="Aucun utilisateur"
              description={search ? 'Aucun utilisateur ne correspond à votre recherche.' : 'Aucun utilisateur dans cette catégorie.'}
            />
          </div>
        ) : (
          <div className="w-full max-w-full min-w-0 overflow-x-auto">
            <table className="w-full min-w-[860px] text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F5F7] text-[12px] font-medium text-[#6B7280]">
                  <th className="py-3 px-5 font-medium">Utilisateur</th>
                  <th className="py-3 px-4 font-medium">Rôle</th>
                  <th className="py-3 px-4 font-medium">Statut</th>
                  <th className="py-3 px-4 font-medium">Dernière connexion</th>
                  <th className="py-3 px-4 font-medium">Ajouté le</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-[13px]">
                {visibleUsers.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  const busy = busyId === u.id;
                  return (
                    <tr key={u.id} className={`h-[60px] ${u.membership_status === 'deactivated' ? 'bg-[#FAFAFB]' : ''}`}>
                      <td className="py-2.5 px-5">
                        <div className="flex items-center gap-3 min-w-0">
                          <AvatarInitial name={u.username} size="md" />
                          <div className="min-w-0">
                            <p className="flex items-center gap-2 font-medium text-[14px] text-[#171717] truncate">
                              {u.username}
                              {isSelf && (
                                <span className="px-1.5 py-0.5 rounded-[6px] bg-[#EDECFC] text-[11px] font-medium text-[#6050E6]">
                                  Vous
                                </span>
                              )}
                            </p>
                            <p className="text-[12px] text-[#6B7280] truncate">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        {canManage && !isSelf && u.membership_status === 'active' ? (
                          <select
                            value={u.role || 'viewer'}
                            onChange={(event) => handleRoleChange(u, event.target.value)}
                            disabled={busy}
                            aria-label={`Rôle de ${u.username}`}
                            className={smallSelectClass}
                          >
                            {ROLE_OPTIONS.map((role) => (
                              <option key={role} value={role}>
                                {ROLE_LABELS[role]}
                              </option>
                            ))}
                          </select>
                        ) : canManage && u.membership_status === 'pending' ? (
                          <select
                            value={pendingRoles[u.id] || 'viewer'}
                            onChange={(event) => setPendingRoles((prev) => ({ ...prev, [u.id]: event.target.value }))}
                            disabled={busy}
                            aria-label={`Rôle à attribuer à ${u.username}`}
                            className={smallSelectClass}
                          >
                            {ROLE_OPTIONS.map((role) => (
                              <option key={role} value={role}>
                                {ROLE_LABELS[role]}
                              </option>
                            ))}
                          </select>
                        ) : u.role ? (
                          <RoleBadge role={u.role} />
                        ) : (
                          <span className="text-[#9CA3AF]">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <UserStatusBadge status={u.membership_status} />
                      </td>
                      <td className="py-2.5 px-4 text-[#4B5563] whitespace-nowrap">
                        {formatDateTimeFR(u.last_login_at, 'Jamais')}
                      </td>
                      <td className="py-2.5 px-4 text-[#4B5563] whitespace-nowrap">{formatDateFR(u.created_at)}</td>
                      <td className="py-2.5 px-5">
                        <div className="flex items-center justify-end gap-2">
                          {busy && <Loader2 size={16} className="animate-spin text-[#6B7280]" />}
                          {canManage && u.membership_status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApprove(u)}
                                disabled={busy}
                                className={`${smallButton} bg-[#897DF9] hover:bg-[#7769E8] text-white focus-visible:ring-[#897DF9]/40`}
                              >
                                <Check size={14} />
                                Approuver
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReject(u)}
                                disabled={busy}
                                className={`${smallButton} border border-[#E57373] bg-white text-[#E57373] hover:bg-[#E57373]/10 focus-visible:ring-[#E57373]/40`}
                              >
                                Refuser
                              </button>
                            </>
                          )}
                          {canManage && !isSelf && u.membership_status === 'active' && (
                            <button
                              type="button"
                              onClick={() => setConfirmUser(u)}
                              disabled={busy}
                              className={`${smallButton} border border-[#E57373] bg-white text-[#E57373] hover:bg-[#E57373]/10 focus-visible:ring-[#E57373]/40`}
                            >
                              <UserX size={14} />
                              Désactiver
                            </button>
                          )}
                          {canManage && u.membership_status === 'deactivated' && (
                            <button
                              type="button"
                              onClick={() => handleReactivate(u)}
                              disabled={busy}
                              className={`${smallButton} border border-[#E5E7EB] bg-white text-[#171717] hover:bg-[#F5F5F7] focus-visible:ring-[#897DF9]/40`}
                            >
                              <UserCheck size={14} />
                              Réactiver
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!loading && visibleUsers.length > 0 && (
          <div className="px-5 py-3 bg-[#F5F5F7] border-t border-[#E5E7EB] text-[12px] text-[#6B7280]">
            {visibleUsers.length} utilisateur{visibleUsers.length > 1 ? 's' : ''} affiché
            {visibleUsers.length > 1 ? 's' : ''} sur {users.length}
          </div>
        )}
      </div>

      {showCreate && (
        <CreateUserModal
          onClose={() => setShowCreate(false)}
          onCreated={(created) => {
            setUsers((prev) => [...prev, created]);
            setNotice({ type: 'success', message: `Le compte de ${created.username} a été créé.` });
          }}
        />
      )}

      {confirmUser && (
        <Modal
          title={`Désactiver ${confirmUser.username} ?`}
          onClose={() => setConfirmUser(null)}
          footer={
            <>
              <button type="button" onClick={() => setConfirmUser(null)} className={secondaryButtonClass}>
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmDeactivate}
                disabled={busyId === confirmUser.id}
                className={destructiveButtonClass}
              >
                {busyId === confirmUser.id && <Loader2 size={16} className="animate-spin" />}
                Désactiver le compte
              </button>
            </>
          }
        >
          <p className="text-[14px] text-[#4B5563]">
            <span className="font-medium text-[#171717]">{confirmUser.email}</span> ne pourra plus se connecter
            et sera déconnecté immédiatement. Ses factures et son historique sont conservés, et vous pourrez
            réactiver ce compte à tout moment.
          </p>
        </Modal>
      )}
    </div>
  );
}
