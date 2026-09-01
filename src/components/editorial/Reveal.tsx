import type { ElementType, ReactNode } from "react";
import { useInView } from "@/hooks/use-in-view";
import { cn } from "@/lib/utils";

type RevealProps = {
  children: ReactNode;
  className?: string;
  as?: ElementType;
  /** atraso em ms — usar com parcimônia */
  delay?: number;
};

/**
 * Revelação sutil ao entrar na viewport (IntersectionObserver + transição CSS).
 * Com "movimento reduzido", o estado final aparece imediatamente.
 */
export function Reveal({ children, className, as, delay = 0 }: RevealProps) {
  const Tag = (as ?? "div") as ElementType;
  const { ref, inView } = useInView<HTMLElement>();

  return (
    <Tag
      ref={ref}
      className={cn("reveal", inView && "reveal-in", className)}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </Tag>
  );
}
