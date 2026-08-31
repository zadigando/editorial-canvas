import { useEffect, useRef, useState, type ElementType, type ReactNode } from "react";
import { motionConfig, prefersReducedMotion } from "@/config/motion";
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
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const node = ref.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
          }
        }
      },
      {
        threshold: motionConfig.revealThreshold,
        rootMargin: motionConfig.revealRootMargin,
      },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag
      ref={ref}
      className={cn("reveal", visible && "reveal-in", className)}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </Tag>
  );
}
