import { useEffect, useState } from 'react';
import { Building2, Copy, Users as UsersIcon } from 'lucide-react';
import { api } from '../api/api';
import { useAuth } from '../context/AuthContext';
import EmptyState from '../components/EmptyState';

export default function TeamPage() {
  const { user, can } = useAuth();
  const [business, setBusiness] = useState(null);
  const [members, setMembers] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const isAdmin = can('members.manage');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [businessData, memberData] = await Promise.all([
        api.getBusiness(),
        isAdmin ? api.listMembers() : Promise.resolve([]),
      ]);
      setBusiness(businessData);
      setMembers(memberData);
    } catch (err) {
      setError(err.message || 'Impossible de charger les informations de l’entreprise.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      try {
        const [businessData, memberData] = await Promise.all([
          api.getBusiness(),
          isAdmin ? api.listMembers() : Promise.resolve([]),
        ]);
        if (!cancelled) {
          setBusiness(businessData);
          setMembers(memberData);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Impossible de charger les informations de l’entreprise.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadInitial();
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  async function updateRole(member, role) {
    try {
      await api.changeMemberRole(member.id, role);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeMember(member) {
    if (!window.confirm(`Retirer ${member.username} de l’entreprise ?`)) return;
    try {
      await api.removeMember(member.id);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function approve(member, role) {
    try {
      await api.approveMembership(member.id, role);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function reject(member) {
    if (!window.confirm(`Refuser la demande de ${member.username} ?`)) return;
    try {
      await api.rejectMembership(member.id);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  const activeMembers = members.filter((member) => member.membership_status === 'active');
  const pendingMembers = members.filter((member) => member.membership_status === 'pending');

  return (
    <div>
      <h1 className="text-[24px] font-semibold text-[#171717]">Entreprise & Équipe</h1>
      <p className="mt-1 text-[14px] text-[#6B7280]">Gérez l’entreprise et les membres de votre espace.</p>

      {error && <div className="mt-4 rounded-[8px] border border-[#E57373] bg-[#E57373]/10 px-4 py-3 text-[13px] text-[#B91C1C]">{error}</div>}

      {loading ? (
        <div className="mt-6 text-[14px] text-[#6B7280]">Chargement…</div>
      ) : (
        <>
          {business && (
            <div className="mt-6 flex flex-col items-start justify-between gap-3 rounded-[12px] border border-[#E5E7EB] bg-white p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[#EDECFC] text-[#897DF9] flex items-center justify-center">
                  <Building2 size={20} />
                </div>
                <div>
                  <p className="text-[16px] font-semibold text-[#171717]">{business.name}</p>
                  <p className="mt-0.5 text-[12px] text-[#6B7280]">Identifiant d’entreprise</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(business.identifier)}
                className="h-[40px] px-3 rounded-[8px] border border-[#E5E7EB] text-[13px] font-medium inline-flex items-center gap-2"
              >
                <Copy size={15} />
                {business.identifier}
              </button>
            </div>
          )}

          {isAdmin && (
            <div className="mt-6 grid gap-6">
              <section className="rounded-[12px] border border-[#E5E7EB] bg-white overflow-hidden">
                <div className="border-b border-[#E5E7EB] px-5 py-4">
                  <h2 className="text-[18px] font-semibold">Demandes en attente</h2>
                </div>
                {pendingMembers.length === 0 ? (
                  <div className="p-5"><EmptyState icon={UsersIcon} title="Aucune demande" description="Les nouvelles demandes d’adhésion apparaîtront ici." /></div>
                ) : pendingMembers.map((member) => (
                  <div key={member.id} className="flex flex-col items-start justify-between gap-3 border-t border-[#E5E7EB] px-4 py-4 first:border-t-0 sm:flex-row sm:items-center sm:px-5">
                    <div><p className="text-[14px] font-medium">{member.username}</p><p className="text-[12px] text-[#6B7280]">{member.email}</p></div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select id={`role-${member.id}`} defaultValue="viewer" className="h-[36px] rounded-[8px] border border-[#E5E7EB] px-2 text-[13px]" aria-label="Rôle">
                        <option value="admin">Admin</option><option value="accountant">Comptable</option><option value="viewer">Observateur</option>
                      </select>
                      <button onClick={() => approve(member, document.getElementById(`role-${member.id}`).value)} className="h-[36px] px-3 rounded-[8px] bg-[#897DF9] text-white text-[13px]">Approuver</button>
                      <button onClick={() => reject(member)} className="h-[36px] px-3 rounded-[8px] border border-[#E57373] text-[#E57373] text-[13px]">Refuser</button>
                    </div>
                  </div>
                ))}
              </section>

              <section className="rounded-[12px] border border-[#E5E7EB] bg-white overflow-hidden">
                <div className="border-b border-[#E5E7EB] px-5 py-4"><h2 className="text-[18px] font-semibold">Membres actifs</h2></div>
                {activeMembers.length === 0 ? (
                  <div className="p-5"><EmptyState icon={UsersIcon} title="Aucun membre" description="Aucun membre actif dans cette entreprise." /></div>
                ) : activeMembers.map((member) => (
                  <div key={member.id} className="flex flex-col items-start justify-between gap-3 border-t border-[#E5E7EB] px-4 py-4 first:border-t-0 sm:flex-row sm:items-center sm:px-5">
                    <div><p className="text-[14px] font-medium">{member.username}</p><p className="text-[12px] text-[#6B7280]">{member.email}</p></div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select value={member.role || 'viewer'} onChange={(event) => updateRole(member, event.target.value)} className="h-[36px] rounded-[8px] border border-[#E5E7EB] px-2 text-[13px]">
                        <option value="admin">Admin</option><option value="accountant">Comptable</option><option value="viewer">Observateur</option>
                      </select>
                      {member.id !== user.id && <button onClick={() => removeMember(member)} className="h-[36px] px-3 rounded-[8px] border border-[#E57373] text-[#E57373] text-[13px]">Retirer</button>}
                    </div>
                  </div>
                ))}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
