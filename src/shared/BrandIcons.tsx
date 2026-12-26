export function UnmumbleGirlIcon({ size = 20 }: { readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g transform="translate(0.55 0.55) scale(0.4914)">
        <g strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path
            fill="#242322"
            d="M19 48C9 46 8 30 20 27C18 16 28 8 39 10C50 1 71 1 86 9C105 18 109 34 111 53C112 70 123 73 123 87C123 95 120 100 115 104C116 116 102 124 90 119C78 128 54 122 45 113C29 118 16 114 14 100L12 87C4 83 1 78 7 70C15 61 16 57 19 48Z"
            stroke="#fff6e8"
            strokeWidth="6.4"
            paintOrder="stroke fill"
          />
          <path
            fill="#fff6e8"
            d="M24 48C35 49 43 41 47 34C48 44 57 50 66 50L66 82C60 94 48 104 31 106C19 108 21 94 19 86C18 81 10 82 10 77C10 74 20 70 24 48Z"
          />
          <path d="M28 60Q33 69 43 63" stroke="#242322" strokeWidth="6.7" />
          <ellipse cx="42" cy="78" rx="9" ry="6.2" fill="#ffad93" />
          <path
            d="M34 17C64 -4 96 10 94 53C90 50 85 48 80 48C82 17 61 8 34 17Z"
            fill="#fc513b"
            stroke="#fc513b"
            strokeWidth="4.4"
          />
          <g transform="rotate(12 80 71)">
            <rect
              x="56"
              y="43"
              width="50"
              height="57"
              rx="24"
              fill="#fc513b"
              stroke="#242322"
              strokeWidth="5"
            />
            <path d="M69 68v7M81 57v29M93 67v9" stroke="#fff6e8" strokeWidth="7" />
          </g>
        </g>
      </g>
    </svg>
  );
}

/** Dictionary / book with plus icon for saving to Unmumble vocabulary */
export function BookPlusSaveIcon({ size = 18 }: { readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
      <path d="M12 7.5v5M9.5 10h5" />
    </svg>
  );
}

/** Crisp checkmark icon for saved state */
export function SavedCheckIcon({ size = 18 }: { readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export function RemoveCardIcon({ size = 18 }: { readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7" />
    </svg>
  );
}

/** Speaker / pronunciation icon for voicing the selected subtitle word or phrase */
export function SpeakerIcon({ size = 16 }: { readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

/** Languages / translate icon for one-click full subtitle line lookup */
export function TranslateLineIcon({ size = 16 }: { readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.95"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m5 8 6 6" />
      <path d="m4 14 6-6 2-3" />
      <path d="M2 5h12" />
      <path d="M7 2h1" />
      <path d="m22 22-5-10-5 10" />
      <path d="M14 18h6" />
    </svg>
  );
}
