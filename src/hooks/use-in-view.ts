import { useEffect, useRef, useState } from "react";
import { motionConfig, prefersReducedMotion } from "@/config/motion";

/**
 * Detecta quando um elemento entra na viewport (IntersectionObserver).
 * Compartilhado por Reveal e pelo Fio Editorial (ThreadRule): a marcação
 * de "visível" nunca reverte, e respeita prefers-reduced-motion.
 */
export function useInView<T extends HTMLElement = HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const node = ref.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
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

  return { ref, inView };
}
