import type { ReactNode } from "react";

// Evidence (domains, URLs, codes, references, IBANs, phones, hashes) is always mono and always
// left-to-right, also inside Arabic text. bdi isolates it from the surrounding direction.
export function Ev({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <bdi dir="ltr" className={`b-ev ${className}`.trim()}>
      {children}
    </bdi>
  );
}
