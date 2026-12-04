// The Burhan mark: the Arabic letter ba (first letter of Burhan, "proof") as a white stroke on a black
// rounded square, with its dot in lavender. Original artwork. Masters: design/brand/burhan-mark.svg.
export function BurhanLogo({ className = "b-logo" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="19" fill="#121214" />
      <path
        d="M14.5 25.5v3a12.5 12.5 0 0 0 12.5 12.5h10a12.5 12.5 0 0 0 12.5-12.5v-10"
        fill="none"
        stroke="#ffffff"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <circle cx="32" cy="52" r="4.7" fill="#bec8f9" />
    </svg>
  );
}
