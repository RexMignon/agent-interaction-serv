import { v4 as uuidv4 } from "uuid";
import { ReactNode, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { useStreamContext } from "@/providers/Stream";
import { useState, FormEvent } from "react";
import { Button } from "../ui/button";
import { Checkpoint, Message } from "@langchain/langgraph-sdk";
import { AssistantMessage, AssistantMessageLoading } from "./messages/ai";
import { HumanMessage } from "./messages/human";
import {
  DO_NOT_RENDER_ID_PREFIX,
  ensureToolCallsHaveResponses,
} from "@/lib/ensure-tool-responses";
import { LangGraphLogoSVG } from "../icons/langgraph";
import { TooltipIconButton } from "./tooltip-icon-button";
import {
  ArrowDown,
  LoaderCircle,
  PanelLeftOpen,
  PanelLeftClose,
  PanelRightOpen,
  PanelRightClose,
  SquarePen,
  Paperclip,
  X,
  FileAudio,
  FileImage,
  UploadCloud,
  Database,
  Plus,
  Trash2,
  ListPlus,
  Settings2,
  Import,
} from "lucide-react";
import { useQueryState, parseAsBoolean } from "nuqs";
import { StickToBottom, useStickToBottomContext } from "use-stick-to-bottom";
import ThreadHistory from "./history";
import { toast } from "sonner";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";
import { GitHubSVG } from "../icons/github";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { StatePanel } from "./state-panel";

// 类型定义
type StateValueType = "string" | "number" | "boolean" | "json";

interface StateRow {
  id: string;
  key: string;
  value: string;
  type: StateValueType;
}

// Mignon: 递归平展 Trace 树的辅助函数
// 将嵌套的 fork/sequence 结构展开为线性列表，以便正确计算 step 数量
const flattenTrace = (items: any[]): any[] => {
  let result: any[] = [];
  if (!items || !Array.isArray(items)) return result;

  for (const item of items) {
    if (!item) continue;
    // 如果是容器类型 (fork, sequence)，递归提取内部的 items
    if ((item.type === "fork" || item.type === "sequence") && Array.isArray(item.items)) {
      result = result.concat(flattenTrace(item.items));
    } else {
      // 否则视为叶子节点 (type="node")，直接保留
      result.push(item);
    }
  }
  return result;
};

function StickyToBottomContent(props: {
  content: ReactNode;
  footer?: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  const context = useStickToBottomContext();
  return (
    <div
      ref={context.scrollRef}
      style={{ width: "100%", height: "100%" }}
      className={props.className}
    >
      <div ref={context.contentRef} className={props.contentClassName}>
        {props.content}
      </div>

      {props.footer}
    </div>
  );
}

function ScrollToBottom(props: { className?: string }) {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();

  if (isAtBottom) return null;
  return (
    <Button
      variant="outline"
      className={props.className}
      onClick={() => scrollToBottom()}
    >
      <ArrowDown className="w-4 h-4" />
      <span>滚动到底部</span>
    </Button>
  );
}

function OpenGitHubRepo() {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <a
            href="https://github.com/langchain-ai/agent-chat-ui"
            target="_blank"
            className="flex items-center justify-center"
          >
            <GitHubSVG width="24" height="24" />
          </a>
        </TooltipTrigger>
        <TooltipContent side="left">
          <p>打开 GitHub 仓库</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// Helper to convert file to base64
const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

export function Thread() {
  const [threadId, setThreadId] = useQueryState("threadId");
  const [apiUrl] = useQueryState("apiUrl");

  // 左侧历史记录栏状态
  const [chatHistoryOpen, setChatHistoryOpen] = useQueryState(
    "chatHistoryOpen",
    parseAsBoolean.withDefault(false),
  );

  // 右侧状态栏状态
  const [statePanelOpen, setStatePanelOpen] = useQueryState(
    "statePanelOpen",
    parseAsBoolean.withDefault(true)
  );

  const [hideToolCalls, setHideToolCalls] = useQueryState(
    "hideToolCalls",
    parseAsBoolean.withDefault(false),
  );

  const [input, setInput] = useState("");
  const [firstTokenReceived, setFirstTokenReceived] = useState(false);
  const isLargeScreen = useMediaQuery("(min-width: 1024px)");

  // Attachment state
  const [showAttachments, setShowAttachments] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Add State state
  const [showAddState, setShowAddState] = useState(false);
  const [stateRows, setStateRows] = useState<StateRow[]>([
    { id: uuidv4(), key: "", value: "", type: "string" },
  ]);
  const [jsonPasteContent, setJsonPasteContent] = useState("");

  const stream = useStreamContext();
  const messages = stream.messages;
  const isLoading = stream.isLoading;

  // 获取 Experimental Branch Tree

  // Mignon: 新增状态 - 记录当前 Trace 的起始索引
  const [traceStartIndex, setTraceStartIndex] = useState(0);

  // Mignon: 切换 Thread 时重置 Trace 起始索引，以便查看该 Thread 的完整历史
  useEffect(() => {
    setTraceStartIndex(0);
  }, [threadId]);

  // Mignon: Fix - 使用平展后的 Trace 计算切片
  // 1. 获取所有原始 Items
  const allTraceItemsRaw = (stream as any).experimental_branchTree?.items || [];
  // 2. 平展树结构，获取真实的线性步骤列表
  const flatTraceItems = flattenTrace(allTraceItemsRaw);
  // 3. 基于平展后的列表进行切片
  const currentTraceSlice = {
    items: flatTraceItems.slice(traceStartIndex)
  };

  const lastError = useRef<string | undefined>(undefined);

  // ----------------------------------------------------------------------
  // 监听消息变化，从最新的 stream.values 中同步 stateRows
  // ----------------------------------------------------------------------
  useEffect(() => {
    // 当消息列表有内容时（即加载完毕或有新消息），尝试同步状态
    if (messages.length > 0) {
      const lastMessage = messages[messages.length - 1];

      // 防止发送消息后立即被旧的 stream.values 覆盖：
      // 只有当最后一条消息是 AI (assistant) 或 Tool 消息时，才视为后端状态有了新更新，需要同步到 UI。
      if (lastMessage?.type === "human") {
        return;
      }

      // Mignon: Fix - 优先从最后一条消息的 Metadata 中获取状态
      // 解决刷新后 stream.values 可能未包含 state_dictionary_graph 的问题
      let currentValues = stream.values as Record<string, any>;
      if (lastMessage) {
        // stream.getMessagesMetadata 是 SDK 提供的方法，可以获取该消息对应的状态快照
        const meta = stream.getMessagesMetadata(lastMessage);
        if (meta?.firstSeenState?.values) {
          currentValues = meta.firstSeenState.values;
        }
      }

      if (currentValues && Array.isArray(currentValues.state_dictionary_graph)) {
        const keys = currentValues.state_dictionary_graph;

        // 只有当存在需要映射的 key 时才更新
        if (keys.length > 0) {
          const newRows = keys.map((key: string) => {
            const val = currentValues[key];
            let type: StateValueType = "string";
            let sVal = "";

            if (typeof val === "number") {
              type = "number";
              sVal = String(val);
            } else if (typeof val === "boolean") {
              type = "boolean";
              sVal = String(val);
            } else if (typeof val === "object" && val !== null) {
              type = "json";
              sVal = JSON.stringify(val);
            } else {
              sVal = String(val ?? "");
            }

            return {
              id: uuidv4(),
              key,
              value: sVal,
              type
            };
          });

          setStateRows(newRows);
        }
      }
    }
  }, [messages.length, stream.values, stream]);

  useEffect(() => {
    if (!stream.error) {
      lastError.current = undefined;
      return;
    }
    try {
      const message = (stream.error as any).message;
      if (!message || lastError.current === message) {
        return;
      }

      lastError.current = message;
      toast.error("发生错误。请重试。", {
        description: (
          <p>
            <strong>错误：</strong> <code>{message}</code>
          </p>
        ),
        richColors: true,
        closeButton: true,
      });
    } catch {
      // no-op
    }
  }, [stream.error]);

  const prevMessageLength = useRef(0);
  useEffect(() => {
    if (
      messages.length !== prevMessageLength.current &&
      messages?.length &&
      messages[messages.length - 1].type === "ai"
    ) {
      setFirstTokenReceived(true);
    }

    prevMessageLength.current = messages.length;
  }, [messages]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    // Mignon: 在发送新消息前，记录当前【平展后】的 branchTree 长度作为新的起始点
    // 这样可以准确地从当前的最后一步开始显示新的 Trace
    const currentFlatLength = flattenTrace((stream as any).experimental_branchTree?.items || []).length;
    setTraceStartIndex(currentFlatLength);

    setFirstTokenReceived(false);

    let content: string | Array<any> = input;

    if (selectedFiles.length > 0) {
      const contentParts = [];
      if (input.trim()) {
        contentParts.push({
          type: "text",
          text: input
        });
      }

      for (const file of selectedFiles) {
        try {
          const base64Data = await fileToBase64(file);
          contentParts.push({
            type: "image_url",
            image_url: {
              url: base64Data
            }
          });
        } catch (err) {
          console.error("Error converting file to base64", err);
          toast.error(`处理文件 ${file.name} 失败`);
          return;
        }
      }
      content = contentParts;
    }

    // 处理 State 更新
    const stateUpdates: Record<string, any> = {};
    for (const row of stateRows) {
      if (!row.key.trim()) continue;

      let val: any = row.value;
      if (row.type === "number") {
        val = Number(row.value);
        if (isNaN(val)) {
          toast.error(`Key "${row.key}" 的值必须是数字`);
          return;
        }
      } else if (row.type === "boolean") {
        val = row.value.toLowerCase() === "true";
      } else if (row.type === "json") {
        try {
          val = JSON.parse(row.value);
        } catch {
          toast.error(`Key "${row.key}" 的值不是有效的JSON`);
          return;
        }
      }
      stateUpdates[row.key] = val;
    }

    // 计算当前有效的 Keys (UI上保留的)
    const newKeys = stateRows.map(r => r.key).filter(k => k.trim());

    // Mignon: Fix - 找出被移除的 key，并显式设置为 null 以通知后端删除
    // 1. 获取当前流中的旧状态
    const currentValues = (stream.values || {}) as Record<string, any>;
    // 2. 获取旧的 key 列表
    const oldKeys = Array.isArray(currentValues.state_dictionary_graph)
      ? currentValues.state_dictionary_graph
      : [];
    // 3. 找出存在于旧列表但不存在于新列表的 key
    const deletedKeys = oldKeys.filter((k: string) => !newKeys.includes(k));

    // 4. 将被删除的 key 的值设为 null，强制后端执行删除操作
    deletedKeys.forEach((key: string) => {
      stateUpdates[key] = null;
    });

    const newHumanMessage: Message = {
      id: uuidv4(),
      type: "human",
      content: content,
    };

    const toolMessages = ensureToolCallsHaveResponses(stream.messages);

    // 构造 Payload
    const payload: Record<string, any> = {
      messages: [...toolMessages, newHumanMessage],
      ...stateUpdates,
    };

    // 按照要求：state_dictionary_graph 存放本次更新后应该存在的 Key 列表
    if (newKeys.length > 0) {
      payload.state_dictionary_graph = newKeys;
    } else {
      payload.state_dictionary_graph = [];
    }

    stream.submit(
      payload,
      {
        streamMode: ["values"],
        optimisticValues: (prev) => {
          const prevValues = (prev || {}) as Record<string, any>;

          // 1. 创建新状态的副本
          const nextValues = { ...prevValues };

          // 2. 应用新的更新 (包含 null 值，虽然在前端显示上可能需要 delete)
          Object.assign(nextValues, stateUpdates);

          // 3. 更新图字典
          nextValues.state_dictionary_graph = newKeys;

          // 4. Mignon: 在前端乐观更新中，显式 delete 掉那些被移除的键
          // 直接从对象中删除，而不是设为 null，以便 UI 立即反应
          deletedKeys.forEach((key: string) => {
            delete nextValues[key];
          });

          return {
            ...nextValues,
            messages: [
              ...(prevValues.messages ?? []),
              ...toolMessages,
              newHumanMessage,
            ],
          };
        },
      },
    );

    setInput("");
    setSelectedFiles([]);
  };

  const handleRegenerate = (
    parentCheckpoint: Checkpoint | null | undefined,
  ) => {
    // Mignon: 重新生成时，也重置 StatePanel 视图 (使用平展后的长度)
    const currentFlatLength = flattenTrace((stream as any).experimental_branchTree?.items || []).length;
    setTraceStartIndex(currentFlatLength);

    prevMessageLength.current = prevMessageLength.current - 1;
    setFirstTokenReceived(false);
    stream.submit(undefined, {
      checkpoint: parentCheckpoint,
      streamMode: ["values"],
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      setSelectedFiles((prev) => [
        ...prev,
        ...Array.from(e.target.files || []),
      ]);
    }
  };

  const removeFile = (indexToRemove: number) => {
    setSelectedFiles((prev) => prev.filter((_, index) => index !== indexToRemove));
  };

  const addStateRow = () => {
    setStateRows((prev) => [...prev, { id: uuidv4(), key: "", value: "", type: "string" }]);
  };

  const removeStateRow = (id: string) => {
    setStateRows((prev) => prev.filter((row) => row.id !== id));
  };

  const updateStateRow = (id: string, field: keyof StateRow, value: string) => {
    setStateRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleConfirmStateInput = () => {
    const validCount = stateRows.filter(r => r.key.trim()).length;
    if (validCount > 0) {
      toast.info(`已保存 ${validCount} 个状态配置，将随每次消息发送`);
    }
    setShowAddState(false);
  };

  // Mignon: JSON 导入功能
  const handleImportJson = () => {
    try {
      if (!jsonPasteContent.trim()) return;

      const parsed = JSON.parse(jsonPasteContent);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        toast.error("请输入有效的 JSON 对象 (Object)");
        return;
      }

      const newRows: StateRow[] = Object.entries(parsed).map(([key, val]) => {
        let type: StateValueType = "string";
        let sVal = "";

        if (typeof val === "number") {
          type = "number";
          sVal = String(val);
        } else if (typeof val === "boolean") {
          type = "boolean";
          sVal = String(val);
        } else if (typeof val === "object" && val !== null) {
          type = "json";
          sVal = JSON.stringify(val);
        } else {
          sVal = String(val ?? "");
        }

        return {
          id: uuidv4(),
          key,
          value: sVal,
          type,
        };
      });

      setStateRows((prev) => {
        // 保留已有且有内容的行，移除空行，然后追加新行
        const cleanPrev = prev.filter(r => r.key.trim() !== "");
        return [...cleanPrev, ...newRows];
      });

      setJsonPasteContent("");
      toast.success(`成功导入 ${newRows.length} 个状态`);
    } catch (e) {
      toast.error("JSON 解析失败，请检查格式");
    }
  };

  const chatStarted = !!threadId || !!messages.length;
  const hasNoAIOrToolMessages = !messages.find(
    (m) => m.type === "ai" || m.type === "tool",
  );

  const validStateRowsCount = stateRows.filter(r => r.key.trim()).length;

  return (
    <div className="flex w-full h-screen overflow-hidden relative">
      {/* Left Sidebar */}
      <div className="relative lg:flex hidden">
        <motion.div
          className="absolute h-full border-r bg-white overflow-hidden z-20"
          style={{ width: 300 }}
          animate={
            isLargeScreen
              ? { x: chatHistoryOpen ? 0 : -300 }
              : { x: chatHistoryOpen ? 0 : -300 }
          }
          initial={{ x: -300 }}
          transition={
            isLargeScreen
              ? { type: "spring", stiffness: 300, damping: 30 }
              : { duration: 0 }
          }
        >
          <div className="relative h-full" style={{ width: 300 }}>
            <ThreadHistory />
          </div>
        </motion.div>
      </div>

      {/* Main Content */}
      <motion.div
        className={cn(
          "flex-1 flex flex-col min-w-0 overflow-hidden relative",
          !chatStarted && "grid-rows-[1fr]",
        )}
        layout={isLargeScreen}
        animate={{
          marginLeft: chatHistoryOpen ? (isLargeScreen ? 300 : 0) : 0,
          marginRight: statePanelOpen ? (isLargeScreen ? 500 : 0) : 0, // 调整右侧留空
        }}
        transition={
          isLargeScreen
            ? { type: "spring", stiffness: 300, damping: 30 }
            : { duration: 0 }
        }
      >
        {!chatStarted && (
          <div className="absolute top-0 left-0 w-full flex items-center justify-between gap-3 p-2 pl-4 z-10">
            <div>
              {(!chatHistoryOpen || !isLargeScreen) && (
                <Button
                  className="hover:bg-gray-100"
                  variant="ghost"
                  onClick={() => setChatHistoryOpen((p) => !p)}
                >
                  {chatHistoryOpen ? (
                    <PanelLeftOpen className="size-5" />
                  ) : (
                    <PanelLeftClose className="size-5" />
                  )}
                </Button>
              )}
            </div>
            {/* Right Panel Toggle when no chat started */}
            <div className="absolute top-2 right-4 flex items-center">
              {(!statePanelOpen || !isLargeScreen) && (
                <Button
                  className="hover:bg-gray-100"
                  variant="ghost"
                  onClick={() => setStatePanelOpen((p) => !p)}
                >
                  {statePanelOpen ? (
                    <PanelRightClose className="size-5" />
                  ) : (
                    <PanelRightOpen className="size-5" />
                  )}
                </Button>
              )}
            </div>
          </div>
        )}
        {chatStarted && (
          <div className="flex items-center justify-between gap-3 p-2 z-10 relative">
            <div className="flex items-center justify-start gap-2 relative">
              <div className="absolute left-0 z-10">
                {(!chatHistoryOpen || !isLargeScreen) && (
                  <Button
                    className="hover:bg-gray-100"
                    variant="ghost"
                    onClick={() => setChatHistoryOpen((p) => !p)}
                  >
                    {chatHistoryOpen ? (
                      <PanelLeftOpen className="size-5" />
                    ) : (
                      <PanelLeftClose className="size-5" />
                    )}
                  </Button>
                )}
              </div>
              <motion.button
                className="flex gap-2 items-center cursor-pointer"
                onClick={() => setThreadId(null)}
                animate={{
                  marginLeft: !chatHistoryOpen ? 48 : 0,
                }}
                transition={{
                  type: "spring",
                  stiffness: 300,
                  damping: 30,
                }}
              >
                <LangGraphLogoSVG width={32} height={32} />
                <span className="text-xl font-semibold tracking-tight">
                  Agent Chat
                </span>
              </motion.button>
            </div>

            <div className="flex items-center gap-4">
              <TooltipIconButton
                size="lg"
                className="p-4"
                tooltip="新线程"
                variant="ghost"
                onClick={() => setThreadId(null)}
              >
                <SquarePen className="size-5" />
              </TooltipIconButton>

              {/* Right Sidebar Toggle */}
              {(!statePanelOpen || !isLargeScreen) && (
                <Button
                  className="hover:bg-gray-100"
                  variant="ghost"
                  onClick={() => setStatePanelOpen((p) => !p)}
                >
                  {statePanelOpen ? (
                    <PanelRightClose className="size-5" />
                  ) : (
                    <PanelRightOpen className="size-5" />
                  )}
                </Button>
              )}
            </div>

            <div className="absolute inset-x-0 top-full h-5 bg-gradient-to-b from-background to-background/0" />
          </div>
        )}

        <StickToBottom className="relative flex-1 overflow-hidden">
          <StickyToBottomContent
            className={cn(
              "absolute px-4 inset-0 overflow-y-scroll [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-300 [&::-webkit-scrollbar-track]:bg-transparent",
              !chatStarted && "flex flex-col items-stretch mt-[25vh]",
              chatStarted && "grid grid-rows-[1fr_auto]",
            )}
            contentClassName="pt-8 pb-16  max-w-3xl mx-auto flex flex-col gap-4 w-full"
            content={
              <>
                {messages
                  .filter((m) => !m.id?.startsWith(DO_NOT_RENDER_ID_PREFIX))
                  .map((message, index) =>
                    message.type === "human" ? (
                      <HumanMessage
                        key={message.id || `${message.type}-${index}`}
                        message={message}
                        isLoading={isLoading}
                      />
                    ) : (
                      <AssistantMessage
                        key={message.id || `${message.type}-${index}`}
                        message={message}
                        isLoading={isLoading}
                        handleRegenerate={handleRegenerate}
                      />
                    ),
                  )}
                {hasNoAIOrToolMessages && !!stream.interrupt && (
                  <AssistantMessage
                    key="interrupt-msg"
                    message={undefined}
                    isLoading={isLoading}
                    handleRegenerate={handleRegenerate}
                  />
                )}
                {isLoading && !firstTokenReceived && (
                  <AssistantMessageLoading />
                )}
              </>
            }
            footer={
              <div className="sticky flex flex-col items-center gap-8 bottom-0 bg-white">
                {!chatStarted && (
                  <div className="flex gap-3 items-center">
                    <LangGraphLogoSVG className="flex-shrink-0 h-8" />
                    <h1 className="text-2xl font-semibold tracking-tight">
                      Agent Chat
                    </h1>
                  </div>
                )}

                <ScrollToBottom className="absolute bottom-full left-1/2 -translate-x-1/2 mb-4 animate-in fade-in-0 zoom-in-95" />

                <div className="bg-muted rounded-2xl border shadow-xs mx-auto mb-8 w-full max-w-3xl relative z-10">
                  <form
                    onSubmit={handleSubmit}
                    className="grid grid-rows-[1fr_auto] gap-2 max-w-3xl mx-auto"
                  >
                    {validStateRowsCount > 0 && (
                      <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
                        <div
                          className="flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-md p-2 text-xs text-blue-700 cursor-pointer hover:bg-blue-100 transition-colors"
                          onClick={() => setShowAddState(true)}
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span className="font-medium">State ({validStateRowsCount})</span>
                          <span className="opacity-75 ml-1">
                            {stateRows.filter(r => r.key.trim()).map(r => r.key).join(", ")}
                          </span>
                          <Settings2 className="w-3 h-3 ml-1 opacity-50" />
                        </div>
                      </div>
                    )}

                    {selectedFiles.length > 0 && (
                      <div className="flex flex-wrap gap-2 px-3 pt-3">
                        {selectedFiles.map((file, index) => (
                          <div
                            key={index}
                            className="relative flex items-center gap-2 bg-background border rounded-md p-2 pr-8 text-xs max-w-[200px]"
                          >
                            {file.type.startsWith("image") ? (
                              <FileImage className="w-4 h-4 text-blue-500 shrink-0" />
                            ) : (
                              <FileAudio className="w-4 h-4 text-orange-500 shrink-0" />
                            )}
                            <span className="truncate">{file.name}</span>
                            <button
                              type="button"
                              onClick={() => removeFile(index)}
                              className="absolute right-1 top-1/2 -translate-y-1/2 p-1 hover:bg-muted-foreground/10 rounded-full"
                            >
                              <X className="w-3 h-3 text-muted-foreground" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <textarea
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.metaKey &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          const el = e.target as HTMLElement | undefined;
                          const form = el?.closest("form");
                          form?.requestSubmit();
                        }
                      }}
                      placeholder="输入您的消息..."
                      className="p-3.5 pb-0 border-none bg-transparent field-sizing-content shadow-none ring-0 outline-none focus:outline-none focus:ring-0 resize-none"
                    />

                    <div className="flex items-center justify-between p-2 pt-4">
                      <div>
                        <div className="flex items-center space-x-4">
                          <div className="flex items-center space-x-2">
                            <Switch
                              id="render-tool-calls"
                              checked={hideToolCalls ?? false}
                              onCheckedChange={setHideToolCalls}
                            />
                            <Label
                              htmlFor="render-tool-calls"
                              className="text-sm text-gray-600"
                            >
                              隐藏工具调用
                            </Label>
                          </div>

                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 gap-2 text-gray-600"
                            onClick={() => setShowAttachments(true)}
                          >
                            <Paperclip className="w-4 h-4" />
                            <span className="text-sm">附件</span>
                            {selectedFiles.length > 0 && (
                              <span className="bg-primary text-primary-foreground text-[10px] rounded-full px-1.5 h-4 flex items-center justify-center">
                                  {selectedFiles.length}
                                </span>
                            )}
                          </Button>

                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 gap-2 text-gray-600"
                            onClick={() => setShowAddState(true)}
                          >
                            <Database className="w-4 h-4" />
                            <span className="text-sm">添加State</span>
                            {validStateRowsCount > 0 && (
                              <span className="bg-primary text-primary-foreground text-[10px] rounded-full px-1.5 h-4 flex items-center justify-center">
                                  {validStateRowsCount}
                                </span>
                            )}
                          </Button>
                        </div>
                      </div>
                      {stream.isLoading ? (
                        <Button key="stop" onClick={() => stream.stop()}>
                          <LoaderCircle className="w-4 h-4 animate-spin" />
                          取消
                        </Button>
                      ) : (
                        <Button
                          type="submit"
                          className="transition-all shadow-md"
                          disabled={isLoading}
                        >
                          发送
                        </Button>
                      )}
                    </div>
                  </form>
                </div>
              </div>
            }
          />
        </StickToBottom>
      </motion.div>

      {/* Right Sidebar */}
      <div className="relative lg:flex hidden">
        <motion.div
          className="absolute right-0 h-full border-l bg-white overflow-hidden z-20"
          style={{ width: 500 }}
          animate={
            isLargeScreen
              ? { x: statePanelOpen ? 0 : 500 }
              : { x: statePanelOpen ? 0 : 500 }
          }
          initial={{ x: 500 }}
          transition={
            isLargeScreen
              ? { type: "spring", stiffness: 300, damping: 30 }
              : { duration: 0 }
          }
        >
          <div className="relative h-full" style={{ width: 500 }}>
            <StatePanel
              // 移除 values，只传递切片后的 trace
              trace={currentTraceSlice}
              onClose={() => setStatePanelOpen(false)}
            />
          </div>
        </motion.div>
      </div>

      {/* Attachment Modal */}
      <AnimatePresence>
        {showAttachments && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className="w-full max-w-md"
            >
              <Card className="w-full relative shadow-xl">
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-2 top-2 h-8 w-8 z-10"
                  onClick={() => setShowAttachments(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
                <CardHeader>
                  <CardTitle className="text-lg">上传附件</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div
                    className="border-2 border-dashed border-gray-200 rounded-lg p-8 flex flex-col items-center justify-center gap-4 hover:bg-gray-50/50 transition-colors cursor-pointer"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <div className="bg-primary/10 p-4 rounded-full">
                      <UploadCloud className="w-8 h-8 text-primary" />
                    </div>
                    <div className="text-center space-y-1">
                      <p className="font-medium text-sm">点击选择文件</p>
                      <p className="text-xs text-muted-foreground">支持图片和音频格式 (可多选)</p>
                    </div>
                    <Input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      accept="image/*,audio/*"
                      multiple
                      onChange={handleFileChange}
                    />
                  </div>

                  {selectedFiles.length > 0 && (
                    <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1">
                      <p className="text-xs font-medium text-muted-foreground">已选文件 ({selectedFiles.length})</p>
                      {selectedFiles.map((file, index) => (
                        <div key={index} className="flex items-center justify-between p-2 border rounded-md bg-white text-sm">
                          <div className="flex items-center gap-3 overflow-hidden">
                            {file.type.startsWith("image") ? (
                              <FileImage className="w-4 h-4 text-blue-500 shrink-0" />
                            ) : (
                              <FileAudio className="w-4 h-4 text-orange-500 shrink-0" />
                            )}
                            <span className="truncate max-w-[200px]">{file.name}</span>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => removeFile(index)}
                          >
                            <X className="w-3 h-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <Button onClick={() => setShowAttachments(false)}>
                      确认 ({selectedFiles.length})
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add State Modal */}
      <AnimatePresence>
        {showAddState && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className="w-full max-w-2xl"
            >
              <Card className="w-full relative shadow-xl max-h-[80vh] flex flex-col">
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-2 top-2 h-8 w-8 z-10"
                  onClick={() => setShowAddState(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
                <CardHeader>
                  <CardTitle className="text-lg">配置持久化状态 (Persistent State)</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 flex-1 overflow-y-auto">
                  <div className="text-xs text-muted-foreground bg-secondary/30 p-2 rounded-md mb-2">
                    在此配置的状态将随每条消息一同发送给 Agent，并持久化保存。
                  </div>
                  <div className="grid grid-cols-12 gap-2 text-sm font-medium text-muted-foreground px-1">
                    <div className="col-span-4">Key</div>
                    <div className="col-span-5">Value</div>
                    <div className="col-span-2">Type</div>
                    <div className="col-span-1"></div>
                  </div>

                  {stateRows.map((row) => (
                    <div key={row.id} className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-4">
                        <Input
                          placeholder="key"
                          value={row.key}
                          onChange={(e) => updateStateRow(row.id, "key", e.target.value)}
                          className="h-8"
                        />
                      </div>
                      <div className="col-span-5">
                        <Input
                          placeholder="value"
                          value={row.value}
                          onChange={(e) => updateStateRow(row.id, "value", e.target.value)}
                          className="h-8"
                        />
                      </div>
                      <div className="col-span-2">
                        <select
                          className="w-full h-8 rounded-md border border-input bg-transparent px-2 py-1 text-xs"
                          value={row.type}
                          onChange={(e) => updateStateRow(row.id, "type", e.target.value as StateValueType)}
                        >
                          <option value="string">String</option>
                          <option value="number">Number</option>
                          <option value="boolean">Boolean</option>
                          <option value="json">JSON</option>
                        </select>
                      </div>
                      <div className="col-span-1 flex justify-center">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => removeStateRow(row.id)}
                          // 移除 disabled 限制，允许删除所有行
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={addStateRow}
                    className="w-full border-dashed gap-2"
                  >
                    <Plus className="w-4 h-4" /> 添加一行
                  </Button>

                  {/* Mignon: JSON 批量导入区域 */}
                  <div className="pt-4 border-t mt-4">
                    <Label className="text-sm mb-2 block font-medium">批量导入 (JSON)</Label>
                    <div className="space-y-2">
                      <textarea
                        className="flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                        placeholder={'例如: {"userId": "123", "debug": true, "context": {"theme": "dark"}}'}
                        value={jsonPasteContent}
                        onChange={(e) => setJsonPasteContent(e.target.value)}
                      />
                      <div className="flex justify-end">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="gap-2"
                          onClick={handleImportJson}
                          disabled={!jsonPasteContent.trim()}
                        >
                          <Import className="w-4 h-4" /> 导入
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end pt-4 border-t">
                    <Button onClick={handleConfirmStateInput}>
                      确认并保存配置 ({validStateRowsCount})
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}