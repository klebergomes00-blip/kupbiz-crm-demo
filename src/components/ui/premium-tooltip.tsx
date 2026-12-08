"use client";
import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
export function PremiumTooltip({
  children,
  content,
}: {
  children: React.ReactNode;
  content: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const show = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (rect)
      setPosition({
        left: Math.max(12, Math.min(rect.left, window.innerWidth - 264)),
        top: rect.bottom + 8,
      });
  }, []);
  useEffect(() => {
    if (!position) return;
    const update = () => {
      if (trigger.current?.contains(document.activeElement)) show();
      else setPosition(null);
    };
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [position, show]);
  const child = isValidElement<{ "aria-describedby"?: string }>(children)
    ? cloneElement(children, {
        "aria-describedby": position
          ? [children.props["aria-describedby"], id].filter(Boolean).join(" ")
          : children.props["aria-describedby"],
      })
    : children;
  return (
    <span
      ref={trigger}
      className="tooltip-trigger"
      onPointerEnter={show}
      onPointerLeave={() => setPosition(null)}
      onFocus={show}
      onBlur={() => setPosition(null)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setPosition(null);
      }}
    >
      {child}
      {position &&
        createPortal(
          <span
            role="tooltip"
            id={id}
            className="premium-tooltip"
            style={position}
          >
            {content}
          </span>,
          document.body,
        )}
    </span>
  );
}
