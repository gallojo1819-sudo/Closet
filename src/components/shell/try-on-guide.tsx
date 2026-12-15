/** Full-body guide: head near the top, feet near the bottom, arms slightly away. */
export function TryOnGuide() {
  return (
    <div
      className="pointer-events-none absolute inset-0"
      data-try-on-guide=""
      aria-hidden
    >
      <svg
        viewBox="0 0 300 400"
        className="h-full w-full text-ink"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      >
        <ellipse cx="150" cy="36" rx="16" ry="20" opacity="0.55" />
        <path d="M142 54 L142 68 M158 54 L158 68" opacity="0.55" />
        <path d="M142 68 L108 84 M158 68 L192 84" opacity="0.55" />
        <path d="M108 84 L96 168 M96 168 L104 176" opacity="0.55" />
        <path d="M192 84 L204 168 M204 168 L196 176" opacity="0.55" />
        <path d="M118 86 L112 188 M182 86 L188 188" opacity="0.55" />
        <path d="M112 188 L108 210 M188 188 L192 210" opacity="0.45" />
        <path d="M108 210 L118 360 M192 210 L182 360" opacity="0.55" />
        <path d="M118 360 L118 376 L136 376 L132 360" opacity="0.55" />
        <path d="M182 360 L182 376 L164 376 L168 360" opacity="0.55" />
      </svg>
    </div>
  );
}
