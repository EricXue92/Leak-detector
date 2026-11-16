/** Brand mark: a drop with a sound wave — a leak you can hear. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="7" fill="var(--c-ink)" />
      <path d="M14 5.2c3.4 4.100 5.900 7.100 5.900 10.300a5.900 5.900 0 0 1-11.800 0c0-3.200 2.500-6.200 5.900-10.300Z" fill="var(--c-on-ink)" />
      <path d="M10.600 15.800h1.500l1-2.600 1.700 5 1.100-2.400h1.500" fill="none" stroke="var(--c-ink)" strokeWidth="1.300" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
