import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { ChevronRight, X, Braces, Clock, Activity, MessageSquare, Database, GitBranch, ArrowDown, ChevronDown, Network, Download } from "lucide-react";
import { useState, useEffect, useRef, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { MarkdownText } from "@/components/thread/markdown-text";
import { MermaidDiagram } from "@/components/thread/mermaid-diagram";
import { useQueryState } from "nuqs";
import { getApiKey } from "@/lib/api-key";
import { createClient } from "@/providers/client";

// 仅过滤 messages，因为我们会单独提取并高亮显示最后一条消息
const FILTERED_KEYS = new Set([
  "messages"
]);

// --- Utils for Graph to Mermaid Conversion ---

// 转义特殊字符，防止破坏 Mermaid 语法
function escapeLabel(text: string): string {
  if (!text) return "";
  return text
    .replace(/"/g, "#quot;")
    .replace(/\n/g, "<br/>")
    .replace(/\\/g, "\\\\");
}

function jsonToMermaid(graph: any): string {
  if (!graph || (!graph.nodes && !graph.edges)) return "";

  let mermaidStr = "graph TD\n";
  mermaidStr += "  %% Styles\n";
  mermaidStr += "  classDef default fill:#fff,stroke:#333,stroke-width:1px,rx:5px,ry:5px;\n";
  // 修复：将 'start' 和 'end' 重命名为 'startNode' 和 'endNode'，因为 'end' 是 Mermaid 的保留关键字
  mermaidStr += "  classDef startNode fill:#e1f5fe,stroke:#01579b,stroke-width:2px;\n";
  mermaidStr += "  classDef endNode fill:#ffebee,stroke:#b71c1c,stroke-width:2px;\n";
  mermaidStr += "  classDef active fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px;\n";

  // ID 只能包含字母、数字、下划线
  const sanitizeId = (id: string) => id.replace(/[^a-zA-Z0-9_]/g, "_");

  // Nodes
  if (Array.isArray(graph.nodes)) {
    graph.nodes.forEach((node: any) => {
      const id = sanitizeId(node.id);
      let label = node.id;
      let className = "default";

      // 优先使用 data.name 作为标签，并进行转义
      if (node.data && node.data.name) {
        label = node.data.name;
      }

      if (node.id === "__start__") {
        label = "Start";
        className = "startNode";
      } else if (node.id === "__end__") {
        label = "End";
        className = "endNode";
      }

      mermaidStr += `  ${id}("${escapeLabel(label)}"):::${className}\n`;
    });
  }

  // Edges
  if (Array.isArray(graph.edges)) {
    graph.edges.forEach((edge: any) => {
      const source = sanitizeId(edge.source);
      const target = sanitizeId(edge.target);

      let arrow = "-->";

      // 检查 conditional 属性 (兼容多种格式)
      if (edge.conditional) {
        arrow = "-.->";
      }
      else if (edge.data && (edge.data === true || edge.data.conditional)) {
        arrow = "-.->";
      }

      mermaidStr += `  ${source} ${arrow} ${target}\n`;
    });
  }

  return mermaidStr;
}

interface StateRendererProps {
  value: any;
  depth?: number;
  label?: string;
}

function StateRenderer({ value, depth = 0, label }: StateRendererProps) {
  const [isExpanded, setIsExpanded] = useState(true);

  if (value === null || value === undefined) {
    return (
      <div className="flex gap-2 text-sm font-mono border-b border-border/10 py-1">
        {label && <span className="text-muted-foreground min-w-[120px] inline-block select-none">{label}:</span>}
        <span className="text-gray-400">null</span>
      </div>
    );
  }

  // 处理数组
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return (
        <div className="flex gap-2 text-sm font-mono border-b border-border/10 py-1">
          {label && <span className="text-muted-foreground min-w-[120px] inline-block select-none">{label}:</span>}
          <span className="text-gray-500">[]</span>
        </div>
      );
    }

    return (
      <div className="flex flex-col text-sm font-mono border-b border-border/10 py-1">
        <div
          className="flex items-center gap-1 cursor-pointer hover:bg-muted/50 rounded px-1 -ml-1 select-none"
          onClick={() => setIsExpanded(!isExpanded)}
        >
          <ChevronRight className={cn("w-3 h-3 transition-transform text-muted-foreground", isExpanded && "rotate-90")} />
          {label && <span className="text-purple-600 font-semibold">{label}</span>}
          <span className="text-muted-foreground text-xs">[{value.length}]</span>
        </div>
        <AnimatePresence>
          {isExpanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="pl-4 border-l-2 border-border/30 ml-1.5 flex flex-col gap-1 overflow-hidden my-1"
            >
              {value.map((item, idx) => (
                <StateRenderer key={idx} value={item} depth={depth + 1} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // 处理对象
  if (typeof value === "object") {
    const entries = Object.entries(value).filter(([k]) => !FILTERED_KEYS.has(k));

    if (entries.length === 0) {
      return (
        <div className="flex gap-2 text-sm font-mono border-b border-border/10 py-1">
          {label && <span className="text-muted-foreground min-w-[120px] inline-block select-none">{label}:</span>}
          <span className="text-gray-500">{"{}"}</span>
        </div>
      );
    }

    // 顶层对象不缩进，且如果没有label则直接展开显示内容
    if (depth === 0 && !label) {
      return (
        <div className="flex flex-col gap-0">
          {entries.map(([k, v]) => (
            <StateRenderer key={k} value={v} label={k} depth={depth + 1} />
          ))}
        </div>
      )
    }

    return (
      <div className="flex flex-col text-sm font-mono border-b border-border/10 py-1">
        <div
          className="flex items-center gap-1 cursor-pointer hover:bg-muted/50 rounded px-1 -ml-1 select-none"
          onClick={() => setIsExpanded(!isExpanded)}
        >
          <ChevronRight className={cn("w-3 h-3 transition-transform text-muted-foreground", isExpanded && "rotate-90")} />
          {label ? (
            <span className="text-blue-700 dark:text-blue-400 font-semibold">{label}</span>
          ) : (
            <span className="text-muted-foreground italic">Object</span>
          )}
        </div>
        <AnimatePresence>
          {isExpanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="pl-4 border-l-2 border-border/30 ml-1.5 flex flex-col gap-1 overflow-hidden my-1"
            >
              {entries.map(([k, v]) => (
                <StateRenderer key={k} value={v} label={k} depth={depth + 1} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // 处理基本类型
  let displayValue = String(value);
  let valueColor = "text-gray-800 dark:text-gray-200";

  if (typeof value === "string") {
    valueColor = "text-green-700 dark:text-green-400 break-all whitespace-pre-wrap";
    displayValue = `"${value}"`;
  } else if (typeof value === "number") {
    valueColor = "text-orange-600 dark:text-orange-400";
  } else if (typeof value === "boolean") {
    valueColor = "text-red-600 dark:text-red-400";
  }

  return (
    <div className="flex gap-2 text-sm font-mono items-start border-b border-border/10 py-1">
      {label && <span className="text-muted-foreground min-w-[120px] shrink-0 inline-block select-none">{label}:</span>}
      <span className={cn(valueColor)}>{displayValue}</span>
    </div>
  );
}

// 辅助函数：从 messages 数组或 message chunk 中提取内容
function extractMessageContent(msg: any): string | null {
  if (!msg) return null;
  // 如果是 chunk 或 message 对象
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content.map((c: any) => c.text || '').join('');
  }
  return null;
}

interface StepHistoryItem {
  id: string; // 唯一标识，通常是 step
  step: number | string;
  node: string;
  next: string[]; // 下一步的节点列表
  state: any; // 完整的状态对象
  messageChunk?: any; // 如果有对应的 message chunk
  timestamp: number;
  createdAt?: string; // 原始 ISO 时间字符串
  durationFromPrev?: number; // 距离上一步的毫秒数
}

// Mignon: 独立的列表项组件，用于管理展开/收起状态
function StepItem({ stepData, isLast }: { stepData: StepHistoryItem; isLast: boolean }) {
  const [isOpen, setIsOpen] = useState(false); // 默认收起

  // 尝试获取要显示的消息内容
  let displayMessage = extractMessageContent(stepData.messageChunk);
  // 如果 chunk 里没内容，看看 state.messages 里有没有
  if (!displayMessage && stepData.state.messages && Array.isArray(stepData.state.messages) && stepData.state.messages.length > 0) {
    // 取最后一条消息
    const lastMsg = stepData.state.messages[stepData.state.messages.length - 1];
    displayMessage = extractMessageContent(lastMsg);
  }

  // 格式化时间差
  const durationText = stepData.durationFromPrev !== undefined
    ? `+${(stepData.durationFromPrev / 1000).toFixed(3)}s`
    : "0.000s";

  return (
    <div className={cn(
      "flex flex-col border-b border-border last:border-0 relative transition-colors",
      isLast ? "bg-white dark:bg-slate-950" : "bg-white/50"
    )}>
      {/* Header - Click to toggle */}
      <div
        className="flex items-center justify-between px-4 py-3 bg-muted/30 text-xs font-medium text-muted-foreground border-b border-border/5 cursor-pointer hover:bg-muted/50 transition-colors select-none"
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="flex items-center gap-3 w-full overflow-hidden">
          {/* 折叠指示器 */}
          <span className={cn("text-muted-foreground/50 transition-transform", isOpen && "rotate-90")}>
              <ChevronRight className="w-3.5 h-3.5" />
            </span>

          <span className="flex items-center gap-2 font-mono text-foreground/80 w-full overflow-hidden">
               <span className={cn(
                 "font-semibold min-w-[32px]",
                 isLast ? "text-primary" : "text-muted-foreground"
               )}>
                   #{stepData.step}
               </span>

            {/* Mignon: Next 左边的时间显示为与上个节点的间隔 */}
            <span className="flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md border border-blue-100 shrink-0">
                   <Clock className="w-3 h-3" />
              {durationText}
               </span>

            {/* Mignon: 修改点 - 直接显示当前节点名称，不再显示 Next: [...] */}
            <span className="ml-2 font-semibold text-gray-700 truncate" title={stepData.node}>
                 {stepData.node}
               </span>
            </span>
        </div>
      </div>

      {/* Content - Collapsible */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="p-4 space-y-4">
              {/* A部分: 消息区域 */}
              {displayMessage && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-primary/80">
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Output Content</span>
                  </div>
                  <div className="bg-background rounded-lg border border-border p-3 text-sm text-foreground/90 leading-relaxed break-words shadow-sm">
                    <MarkdownText>{displayMessage}</MarkdownText>
                  </div>
                </div>
              )}

              {/* B部分: 状态详情区域 */}
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <Database className="w-3.5 h-3.5" />
                  <span>Metadata & State</span>
                </div>
                <div className="bg-muted/10 rounded-lg border border-border/50 overflow-hidden">
                  <StateRenderer value={stepData.state} />
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface StatePanelProps {
  values?: any[]; // 兼容旧接口
  trace?: { items: any[] }; // 新接口：Branch Tree
  onClose?: () => void;
}

export function StatePanel({ values, trace, onClose }: StatePanelProps) {
  const [history, setHistory] = useState<StepHistoryItem[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Graph Modal State
  const [showGraphModal, setShowGraphModal] = useState(false);
  const [graphChart, setGraphChart] = useState<string | null>(null);
  const [loadingGraph, setLoadingGraph] = useState(false);

  const [apiUrl] = useQueryState("apiUrl");
  const [assistantId] = useQueryState("assistantId");

  // 解析 trace 或 values 到 history
  useEffect(() => {
    // 优先使用 trace (experimental_branchTree)
    if (trace && trace.items && Array.isArray(trace.items)) {

      // Mignon: Recursive function to flatten fork/sequence structures
      const flattenTrace = (items: any[]): any[] => {
        let result: any[] = [];
        for (const item of items) {
          if (!item) continue;
          // Recursively flatten 'fork' and 'sequence' types
          if ((item.type === "fork" || item.type === "sequence") && Array.isArray(item.items)) {
            result = result.concat(flattenTrace(item.items));
          } else {
            // Assume it's a node or leaf item
            result.push(item);
          }
        }
        return result;
      };

      // 1. Flatten the potentially nested trace items
      const flatItems = flattenTrace(trace.items);

      // Sort first by step to ensure linear timeline
      flatItems.sort((a, b) => {
        const stepA = typeof a.value?.metadata?.step === 'number' ? a.value.metadata.step : 0;
        const stepB = typeof b.value?.metadata?.step === 'number' ? b.value.metadata.step : 0;
        return stepA - stepB;
      });

      // 2. Process History: Shift and Map
      // 核心逻辑：删除第一项，每一项的 node 名称来自上一项的 next
      const processedHistory: StepHistoryItem[] = [];

      // 从 1 开始遍历（跳过第 0 项）
      for (let i = 1; i < flatItems.length; i++) {
        const curr = flatItems[i];
        const prev = flatItems[i-1];

        if (!curr || !curr.value) continue;

        // Mignon: Node Name comes from PREVIOUS item's next
        // 链表逻辑：上一步的 next 决定了这一步的身份
        const prevNext = prev.value?.next || [];
        let nodeName = prevNext.length > 0 ? prevNext.join(", ") : "Unknown";

        // Mignon: 将所有 Unknown 节点视作 End
        if (nodeName === "Unknown" || nodeName === "unknown") {
          nodeName = "End";
        }

        // Duration Calculation
        let duration = 0;
        if (curr.value?.created_at && prev.value?.created_at) {
          const t1 = new Date(prev.value.created_at).getTime();
          const t2 = new Date(curr.value.created_at).getTime();
          duration = Math.max(0, t2 - t1);
        }

        processedHistory.push({
          id: `step-${curr.value.metadata?.step || i}-${i}`,
          step: curr.value.metadata?.step ?? i,
          node: nodeName, // 显示为当前节点名
          next: curr.value.next || [],
          state: curr.value.values || {},
          timestamp: Date.now(),
          createdAt: curr.value.created_at,
          durationFromPrev: duration,
          messageChunk: null
        });
      }

      // 3. Append Synthetic "End" Node
      if (flatItems.length > 0) {
        const lastItem = flatItems[flatItems.length - 1];
        const lastNext = lastItem.value?.next || [];

        // End 节点的名称来自最后一项的 next
        let endNodeName = lastNext.length > 0 ? lastNext.join(", ") : "__end__";
        // Mignon: 同样的 Unknown -> End 逻辑
        if (endNodeName === "Unknown" || endNodeName === "unknown") {
          endNodeName = "End";
        }

        processedHistory.push({
          id: `step-synthetic-end-${Date.now()}`,
          step: "End",
          node: endNodeName,
          next: [],
          state: lastItem.value?.values || {}, // 继承最后的状态
          timestamp: Date.now(),
          createdAt: lastItem.value?.created_at, // 无额外耗时
          durationFromPrev: 0,
          messageChunk: null
        });
      }

      setHistory(processedHistory);
      return;
    }

    // 回退到旧逻辑 (values)
    if (values && Array.isArray(values)) {
      // console.log("StatePanel using Legacy Values:", values);
      const newHistory = values.map((item, idx) => {
        let meta: any = null;
        let msgChunk: any = null;

        if (Array.isArray(item)) {
          if (item.length >= 2) {
            msgChunk = item[0];
            meta = item[1];
          } else if (item.length === 1) {
            if (item[0] && typeof item[0] === 'object' && ('langgraph_step' in item[0] || 'run_id' in item[0])) {
              meta = item[0];
            } else {
              msgChunk = item[0];
            }
          }
        } else if (item && typeof item === 'object') {
          if ('langgraph_step' in item || 'run_id' in item) {
            meta = item;
          } else {
            msgChunk = item;
          }
        }

        if (!meta && msgChunk) {
          // 尝试推断
          meta = {
            langgraph_node: "Raw Chunk",
            langgraph_step: "?",
            _generated: true,
            raw_chunk: msgChunk
          };
        }

        if (!meta) return null;

        return {
          id: `${meta.langgraph_step ?? 'unknown'}-${idx}`,
          step: meta.langgraph_step ?? '?',
          node: meta.langgraph_node || "Processing",
          next: [], // 旧模式没有 next 信息
          state: meta,
          messageChunk: msgChunk,
          timestamp: Date.now(),
          durationFromPrev: 0 // 旧模式可能没有精确时间戳支持
        };
      }).filter(Boolean) as StepHistoryItem[];

      setHistory(newHistory);
    } else {
      setHistory([]);
    }

  }, [values, trace]);

  // 自动滚动
  useEffect(() => {
    if (scrollRef.current) {
      const scrollElement = scrollRef.current.querySelector('[data-radix-scroll-area-viewport]');
      if (scrollElement) {
        scrollElement.scrollTop = scrollElement.scrollHeight;
      }
    }
  }, [history.length]);

  // 处理查看流程图
  const handleViewGraph = async () => {
    setShowGraphModal(true);
    if (!graphChart && apiUrl && assistantId) {
      setLoadingGraph(true);
      try {
        const apiKey = getApiKey();
        const client = createClient(apiUrl, apiKey ?? undefined);
        const graphData = await client.assistants.getGraph(assistantId);
        const mermaidStr = jsonToMermaid(graphData);
        setGraphChart(mermaidStr);
      } catch (e) {
        console.error("Failed to fetch graph:", e);
      } finally {
        setLoadingGraph(false);
      }
    }
  };

  const handleDownload = () => {
    // 尝试获取 Mermaid SVG 元素
    const svgElement = document.querySelector("#graph-modal-content svg");
    if (!svgElement) return;

    const svgData = new XMLSerializer().serializeToString(svgElement);
    const blob = new Blob([svgData], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = `graph-${assistantId || "diagram"}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 生成 Mermaid 图表 (Trace Graph) - 这里保留用于下方的小图，如果有需要的话
  // 但主要需求是弹出全流程图，这里保留 history 驱动的小图逻辑不冲突
  const mermaidTraceChart = useMemo(() => {
    if (history.length === 0) return "";

    let chart = "graph TD\n";
    chart += "  classDef default fill:#fff,stroke:#333,stroke-width:1px,rx:4px,ry:4px;\n";
    chart += "  classDef active fill:#e0f2fe,stroke:#0284c7,stroke-width:2px;\n";

    history.forEach((item, index) => {
      // 节点 ID
      const nodeId = `node_${index}`;

      // 节点标签
      // 转义双引号
      const nodeName = item.node.replace(/"/g, "'");
      const label = item.step === "End" ? "End" : `#${item.step} ${nodeName}`;

      chart += `  ${nodeId}("${label}"):::default\n`;

      // 连接线逻辑
      if (index < history.length - 1) {
        const nextNodeId = `node_${index + 1}`;

        // Mignon: 检查 End -> Start 这种跨轮对话的情况，取消箭头
        const isCurrentEnd = item.node === "End" || item.node === "__end__";
        const isNextStart = history[index+1].node === "Start" || history[index+1].node === "__start__";

        if (isCurrentEnd && isNextStart) {
          // 不绘制箭头，保证轮次独立性
          return;
        }

        chart += `  ${nodeId} --> ${nextNodeId}\n`;
      }
    });

    return chart;
  }, [history]);

  return (
    <div className="flex flex-col h-full bg-background border-l border-border shadow-xl relative">
      {/* Header 始终显示 */}
      <div className="flex items-center justify-between p-4 border-b shrink-0 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="flex items-center gap-2 font-semibold">
          <Activity className="w-4 h-4 text-primary" />
          <span>脉络追溯</span>
          <span className="text-xs bg-muted px-2 py-0.5 rounded-full text-muted-foreground">{history.length} steps</span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs font-normal"
            onClick={handleViewGraph}
          >
            <Network className="w-3.5 h-3.5" />
            Graph
          </Button>
          {onClose && (
            <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8 ml-1">
              <X className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {history.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-full text-muted-foreground gap-2 bg-background/50 p-4">
          <Braces className="w-8 h-8 opacity-20" />
          <p className="text-sm mt-2">等待 Stream 数据...</p>
          <p className="text-xs opacity-50">如果长时间无响应，请检查连接</p>
        </div>
      ) : (
        <>
          <ScrollArea className="flex-1 p-0 bg-muted/5" ref={scrollRef}>
            <div className="flex flex-col">
              {history.map((stepData, idx) => {
                const isLast = idx === history.length - 1;
                return <StepItem key={stepData.id} stepData={stepData} isLast={isLast} />;
              })}
            </div>
          </ScrollArea>

          {/* 执行图区域 (列表下方) - 这里的图是本次执行的路径，不是完整 Graph */}
          <div className="border-t border-border bg-white p-4 shrink-0">
            <div className="flex items-center gap-2 mb-2 text-xs font-semibold text-gray-600">
              <GitBranch className="w-3.5 h-3.5" />
              <span>Trace Graph</span>
            </div>
            <div className="max-h-[300px] overflow-auto rounded border border-gray-100 bg-gray-50/50">
              <div className="min-w-full w-fit p-2 mx-auto">
                <MermaidDiagram chart={mermaidTraceChart} className="flex justify-center" />
              </div>
            </div>
          </div>
        </>
      )}

      {/* Full Graph Modal */}
      <AnimatePresence>
        {showGraphModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className="w-[90vw] h-[90vh] bg-white rounded-xl shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="flex items-center justify-between p-4 border-b">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  <Network className="w-5 h-5 text-blue-600" />
                  完整流程图
                </h3>
                <div className="flex items-center gap-2">
                  {graphChart && (
                    <Button variant="outline" size="sm" onClick={handleDownload} className="gap-2">
                      <Download className="w-4 h-4" />
                      下载 SVG
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" onClick={() => setShowGraphModal(false)}>
                    <X className="w-5 h-5" />
                  </Button>
                </div>
              </div>

              <div className="flex-1 overflow-auto bg-gray-50 p-4" id="graph-modal-content">
                {loadingGraph ? (
                  <div className="flex items-center justify-center h-full text-muted-foreground animate-pulse">
                    Loading Graph...
                  </div>
                ) : graphChart ? (
                  <MermaidDiagram chart={graphChart} className="w-full flex justify-center min-h-full" />
                ) : (
                  <div className="flex items-center justify-center h-full text-muted-foreground">
                    无法加载流程图，请检查 Assistant ID 设置
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}