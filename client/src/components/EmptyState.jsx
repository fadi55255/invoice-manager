export default function EmptyState({ icon: Icon, title, description, actionLabel, onAction }) {
  return (
    <div className="min-h-[220px] flex flex-col items-center justify-center text-center rounded-[12px] border border-[#E5E7EB] bg-white p-8">
      {Icon && (
        <div className="w-11 h-11 rounded-[10px] bg-[#EDECFC] text-[#897DF9] flex items-center justify-center mb-4">
          <Icon size={22} />
        </div>
      )}
      <h2 className="text-[18px] font-semibold text-[#171717]">{title}</h2>
      {description && <p className="mt-1 max-w-[420px] text-[14px] text-[#6B7280]">{description}</p>}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 h-[40px] px-4 rounded-[8px] bg-[#897DF9] hover:bg-[#7769E8] text-white text-[14px] font-medium"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
