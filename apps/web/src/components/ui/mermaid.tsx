"use client";

import React, { useEffect, useRef, useState } from "react";
import mermaid from "mermaid";

mermaid.initialize({
  startOnLoad: false,
  theme: "default",
  securityLevel: "loose",
  fontFamily: "inherit",
});

interface MermaidProps {
  chart: string;
}

export function Mermaid({ chart }: MermaidProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState<string>("");

  useEffect(() => {
    if (ref.current && chart) {
      const id = `mermaid-${Math.random().toString(36).substr(2, 9)}`;
      mermaid.render(id, chart).then(({ svg }) => {
        setSvg(svg);
      }).catch((error) => {
        console.error("Mermaid render error:", error);
        setSvg(`<p class="text-red-500">Failed to render graph</p>`);
      });
    }
  }, [chart]);

  return (
    <div
      ref={ref}
      className="w-full overflow-x-auto flex justify-center p-4"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}