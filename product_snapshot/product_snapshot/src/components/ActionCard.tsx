type ActionCardProps = {
    title: string
    subtitle: string
    onClick: () => void
  }
  
  export default function ActionCard({
    title,
    subtitle,
    onClick,
  }: ActionCardProps) {
    return (
      <button
        onClick={onClick}
        className="w-full rounded-2xl border border-gray-200 bg-white p-6 text-left shadow-sm transition hover:shadow-md hover:border-blue-500"
      >
        <h2 className="text-xl font-semibold text-gray-900">{title}</h2>
        <p className="mt-2 text-sm text-gray-500">{subtitle}</p>
      </button>
    )
  }
  