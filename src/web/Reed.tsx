// The 24px mark and favicon share Reed's simplified lower stroke.
export function ReedTile() {
  return (
    <span className="brand-tile">
      <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
        <path d="M2 28C14 9 32 2 53 8Q79 17 99 12L95 23C70 29 55 15 37 15Q20 15 2 28Z" />
        <path
          fillRule="evenodd"
          d="M1 51C17 32 26 24 41 24C62 24 76 40 97 32L93 44C84 46 79 45 74 43Q45 67 10 48ZM15 43Q40 56 65 40Q39 20 15 43Z"
        />
        <circle cx="40" cy="39" r="11" />
        <path d="M31 53L42 53L35 95Q30 77 16 68Q30 65 31 53Z" />
        <path d="M44 54L56 51C64 65 70 76 80 76C90 76 90 61 78 66C78 54 97 53 97 69C97 88 74 91 61 76Z" />
      </svg>
    </span>
  );
}

export function Reed() {
  return (
    <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
      <path d="M3 32C15 16 25 8 41 8C61 8 78 21 98 16L95 26C76 30 58 15 39 15C25 15 14 23 3 32Z" />
      <path
        fillRule="evenodd"
        d="M2 50C15 35 25 23 41 23C62 23 74 40 95 33L91 44C82 46 77 44 71 42C51 58 30 57 9 46ZM14 43Q38 56 65 39Q39 20 14 43Z"
      />
      <circle cx="40" cy="38" r="11.8" />
      <path d="M34 52L42 52L36 95Q30 73 18 67Q32 65 34 52Z" />
      <path d="M43 52L54 49C61 65 69 77 79 77C91 77 92 62 82 62C77 62 74 68 80 71C70 70 72 56 83 56C100 56 99 83 80 83C65 83 58 69 43 52Z" />
    </svg>
  );
}
