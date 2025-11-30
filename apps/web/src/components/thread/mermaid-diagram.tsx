import React, { useEffect, useState } from "react";
import mermaid from "mermaid";

// 确保只初始化一次
if (typeof window !== "undefined") {
  mermaid.initialize({
    startOnLoad: false,
    theme: "default",
    securityLevel: "loose",
    fontFamily: "inherit",
    flowchart: {
      useMaxWidth: false, // Mignon: Fix - 禁用最大宽度限制，防止图表自动缩小，允许滚动查看原始大小
      htmlLabels: true,
      curve: "basis",
    },
  });
}

interface MermaidDiagramProps {
  chart: string;
  className?: string;
}

export function MermaidDiagram({ chart, className }: MermaidDiagramProps) {
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    if (chart) {
      // 使用时间戳+随机数确保ID绝对唯一，防止 React StrictMode 下的冲突
      const id = `mermaid-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      setSvg("");
      setError(null);

      try {
        mermaid.parse(chart).then((valid) => {
          if (!valid) {
            console.error("Invalid Mermaid Syntax");
            if (isMounted) setError("Mermaid 语法无效");
            return;
          }

          mermaid
            .render(id, chart)
            .then(({ svg }) => {
              if (isMounted) setSvg(svg);
            })
            .catch((err) => {
              console.error("Mermaid render error:", err);
              if (isMounted) setError("渲染失败: " + (err.message || "未知错误"));
            });
        }).catch(e => {
          console.error("Mermaid parse error:", e);
          if (isMounted) setError("解析失败");
        });
      } catch (e: any) {
        console.error("Mermaid sync error:", e);
        if (isMounted) setError(e.message || "渲染发生错误");
      }
    }
    return () => {
      isMounted = false;
    };
  }, [chart]);

  if (error) {
    return (
      <div className="text-xs text-red-400 p-2 border border-red-100 rounded bg-red-50">
        流程图错误: {error}
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="text-xs text-muted-foreground animate-pulse p-2">
        正在生成流程图...
      </div>
    );
  }

  return (
    <div
      className={className || "w-full overflow-x-auto flex justify-center p-4 bg-white/50 rounded-lg border border-border/50 my-2"}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}