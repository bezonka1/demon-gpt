import * as React from "react";

type IndicatorRect = { left: number; top: number; width: number; height: number };

/**
 * Sigue al elemento que cumple `selector` dentro del contenedor y devuelve su caja relativa a él:
 * con eso la burbuja de cristal se desliza entre elementos (Adaptado: "Glass Sidebar", @deepraj21).
 */
export function useActiveIndicator(containerRef: React.RefObject<HTMLElement | null>, selector = '[data-state="active"]') {
  const [rect, setRect] = React.useState<IndicatorRect | null>(null);

  React.useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const update = () => {
      const el = container.querySelector<HTMLElement>(selector);
      if (!el) return setRect(null);
      // offsetTop es relativo al offsetParent: se suma hasta llegar al contenedor (los chats van anidados)
      let top = 0;
      let left = 0;
      for (let n: HTMLElement | null = el; n && n !== container; n = n.offsetParent as HTMLElement | null) {
        top += n.offsetTop;
        left += n.offsetLeft;
      }
      const next = { left, top, width: el.offsetWidth, height: el.offsetHeight };
      setRect((prev) => (prev && prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height ? prev : next));
    };

    update();
    const mo = new MutationObserver(update);
    mo.observe(container, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state", "aria-selected", "aria-current", "class", "style"] });
    const ro = new ResizeObserver(update);
    ro.observe(container);
    return () => {
      mo.disconnect();
      ro.disconnect();
    };
  }, [containerRef, selector]);

  return rect;
}
