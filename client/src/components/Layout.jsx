import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Menu } from 'lucide-react';
import Sidebar from './Sidebar';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../utils/permissions';

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user } = useAuth();

  return (
    <div className="flex min-h-screen w-full min-w-0 bg-[#F5F5F7]">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex w-0 min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="h-16 min-w-0 bg-white border-b border-[#E5E7EB] px-4 sm:px-6 flex items-center justify-between gap-3 lg:justify-end">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden p-2 -ml-2 text-[#171717] hover:bg-[#F5F5F7] rounded-[8px]"
            aria-label="Ouvrir le menu"
          >
            <Menu size={20} />
          </button>

          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <span className="shrink-0 text-[12px] font-medium px-2.5 py-1 rounded-[6px] bg-[#EDECFC] text-[#897DF9]">
              {ROLE_LABELS[user?.role] || user?.role}
            </span>
            <span className="max-w-[42vw] truncate text-[14px] font-medium text-[#171717] sm:max-w-none">
              {user?.email}
            </span>
          </div>
        </header>

        {/* Main Content Area (24px–28px padding per design system) */}
        <main className="w-full min-w-0 flex-1 p-4 sm:p-6 lg:p-7">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
