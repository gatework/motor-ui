/** Local, deterministic Motor mark. No remote image dependency. */
export default function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label="Motor"
    >
      <rect width="40" height="40" rx="10" fill="#1677ff" />
      <path d="M9 28V12h5l6 9 6-9h5v16h-5V20l-6 8-6-8v8Z" fill="white" />
    </svg>
  );
}
