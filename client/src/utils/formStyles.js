/**
 * formStyles.js — Tailwind class helpers for inputs and buttons (UI design system).
 * Components using them live in components/FormControls.jsx.
 */

export const inputClass = (hasError, readOnly) =>
  `w-full h-[40px] px-3 border rounded-[8px] text-[14px] placeholder-[#9CA3AF] focus:outline-none focus:ring-2 transition-colors ${
    hasError
      ? 'border-[#E57373] focus:border-[#E57373] focus:ring-[#E57373]/15'
      : 'border-[#E5E7EB] focus:border-[#897DF9] focus:ring-[#897DF9]/15'
  } ${readOnly ? 'bg-[#F5F5F7] text-[#6B7280] cursor-default' : 'bg-white text-[#171717]'}`;

const buttonBase =
  'inline-flex items-center justify-center gap-2 h-[40px] px-4 rounded-[8px] text-[14px] font-medium focus:outline-none focus-visible:ring-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors';

export const primaryButtonClass = `${buttonBase} bg-[#897DF9] hover:bg-[#7769E8] text-white focus-visible:ring-[#897DF9]/40`;
export const secondaryButtonClass = `${buttonBase} bg-white border border-[#E5E7EB] text-[#171717] hover:bg-[#F5F5F7] focus-visible:ring-[#897DF9]/40`;
export const destructiveButtonClass = `${buttonBase} bg-[#E57373] hover:bg-[#D85F5F] text-white focus-visible:ring-[#E57373]/40`;
export const destructiveOutlineButtonClass = `${buttonBase} bg-white border border-[#E57373] text-[#E57373] hover:bg-[#E57373]/10 focus-visible:ring-[#E57373]/40`;

