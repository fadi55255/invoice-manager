import { Clock, LogOut, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function PendingApproval() {
  const { company, logout } = useAuth();

  return (
    <div className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-4">
      <div className="w-full max-w-[440px] bg-white border border-[#E5E7EB] rounded-[12px] p-8 text-center">
        <div className="w-12 h-12 rounded-[12px] bg-[#F28B65]/15 text-[#F28B65] flex items-center justify-center mx-auto mb-4">
          <Clock size={24} />
        </div>
        <h1 className="text-[22px] font-semibold text-[#171717]">Demande en attente</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-[#6B7280]">
          Votre demande d’adhésion à <strong className="text-[#171717]">{company?.name || 'l’entreprise'}</strong>
          {' '}est en attente de validation par un administrateur.
        </p>
        {company?.identifier && (
          <p className="mt-3 text-[12px] font-semibold text-[#897DF9]">Identifiant : {company.identifier}</p>
        )}
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-[40px] rounded-[8px] border border-[#E5E7EB] text-[13px] font-medium text-[#171717] inline-flex items-center justify-center gap-2"
          >
            <RefreshCw size={15} />
            Actualiser
          </button>
          <button
            type="button"
            onClick={logout}
            className="h-[40px] rounded-[8px] border border-[#E57373] text-[13px] font-medium text-[#E57373] inline-flex items-center justify-center gap-2"
          >
            <LogOut size={15} />
            Déconnexion
          </button>
        </div>
      </div>
    </div>
  );
}
