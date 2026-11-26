"use client";

import React, { useRef } from "react";

interface NeoCardProps extends React.HTMLAttributes<HTMLElement> {
  as?: "article" | "button" | "div";
  cardRgb?: string;
  children: React.ReactNode;
}

export function NeoCard({
  as = "article",
  cardRgb,
  className = "",
  style,
  children,
  onPointerMove,
  onPointerLeave,
  onKeyDown,
  onClick,
  ...rest
}: NeoCardProps) {
  const ref = useRef<HTMLElement | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    onPointerMove?.(e);
    if (e.pointerType === "touch" || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rx = (y / rect.height - 0.5) * -9;
    const ry = (x / rect.width - 0.5) * 9;
    ref.current.style.setProperty("--mouse-x", `${x}px`);
    ref.current.style.setProperty("--mouse-y", `${y}px`);
    ref.current.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-4px)`;
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLElement>) => {
    onPointerLeave?.(e);
    if (ref.current) {
      ref.current.style.transform = "";
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    onKeyDown?.(e);
    if (as !== "button" && onClick && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      onClick(e as unknown as React.MouseEvent<HTMLElement>);
    }
  };

  const mergedStyle = {
    ...(cardRgb ? { "--card-rgb": cardRgb } : {}),
    ...style,
  } as React.CSSProperties;

  const Component = as as React.ElementType;

  return (
    <Component
      ref={ref}
      role={as !== "button" && onClick ? "button" : undefined}
      tabIndex={as !== "button" && onClick ? 0 : undefined}
      onClick={onClick}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onKeyDown={handleKeyDown}
      style={mergedStyle}
      className={`neo-card neo-glass-panel ${className}`}
      {...rest}
    >
      {children}
    </Component>
  );
}

