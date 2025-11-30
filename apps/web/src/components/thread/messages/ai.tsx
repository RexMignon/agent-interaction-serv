import { parsePartialJson } from "@langchain/core/output_parsers";
import { useStreamContext } from "@/providers/Stream";
import { AIMessage, Checkpoint, Message } from "@langchain/langgraph-sdk";
import { getContentString } from "../utils";
import { BranchSwitcher, CommandBar } from "./shared";
import { MarkdownText } from "../markdown-text";
import { LoadExternalComponent } from "@langchain/langgraph-sdk/react-ui";
import { cn } from "@/lib/utils";
import { ToolCalls, ToolResult } from "./tool-calls";
import { MessageContentComplex } from "@langchain/core/messages";
import { Fragment } from "react";
import { isAgentInboxInterruptSchema } from "@/lib/agent-inbox-interrupt";
import { ThreadView } from "../agent-inbox";
import { useQueryState, parseAsBoolean } from "nuqs";
import { GenericInterruptView } from "./generic-interrupt";
import { FileImage, Database } from "lucide-react";

// --- Components ---

function CustomComponent({
                           message,
                           thread,
                         }: {
  message: Message;
  thread: ReturnType<typeof useStreamContext>;
}) {
  const { values } = useStreamContext();
  const customComponents = values.ui?.filter(
    (ui) => ui.metadata?.message_id === message.id,
  );

  if (!customComponents?.length) return null;
  return (
    <Fragment key={message.id}>
      {customComponents.map((customComponent) => (
        <LoadExternalComponent
          key={customComponent.id}
          stream={thread}
          message={customComponent}
          meta={{ ui: customComponent }}
        />
      ))}
    </Fragment>
  );
}

// 辅助组件：显示图片标识和缩略图 (AI 侧)
function ImageAttachments({ content }: { content: Message["content"] }) {
  if (!Array.isArray(content)) return null;

  const images = content.filter(
    (c) => c.type === "image_url",
  );

  if (images.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 mb-2 w-full">
      {images.map((img, idx) => {
        const url =
          img.type === "image_url"
            ? typeof img.image_url === "string"
              ? img.image_url
              : img.image_url?.url
            : (img as any).source?.data;

        return (
          <div
            key={idx}
            className="flex flex-col items-start gap-1 bg-gray-50 p-2 rounded-lg border border-gray-200"
          >
            <div className="flex items-center gap-1 text-xs text-gray-500 font-medium">
              <FileImage className="w-3 h-3" />
              <span>Generated Image</span>
            </div>
            {url && (
              <img
                src={url}
                alt="ai-attachment"
                className="max-h-64 max-w-full rounded-md object-contain bg-white"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// 新增组件：显示 State 更新 (AI 侧，虽然通常AI不直接发 State Update，但为了完整性)
function StateAttachments({ updates }: { updates: Record<string, any> }) {
  if (!updates || Object.keys(updates).length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 mb-2 w-full">
      {Object.entries(updates).map(([key, value], idx) => (
        <div
          key={idx}
          className="flex items-center gap-2 bg-blue-50/80 p-2 rounded-md border border-blue-100 text-xs shadow-sm"
        >
          <Database className="w-3 h-3 text-blue-600" />
          <span className="font-semibold text-blue-800">{key}:</span>
          <span className="font-mono text-gray-700 bg-white/50 px-1 rounded truncate max-w-[200px]">
            {typeof value === 'object' ? JSON.stringify(value) : String(value)}
          </span>
        </div>
      ))}
    </div>
  );
}

function parseAnthropicStreamedToolCalls(
  content: MessageContentComplex[],
): AIMessage["tool_calls"] {
  const toolCallContents = content.filter((c) => c.type === "tool_use" && c.id);

  return toolCallContents.map((tc) => {
    const toolCall = tc as Record<string, any>;
    let json: Record<string, any> = {};
    if (toolCall?.input) {
      try {
        json = parsePartialJson(toolCall.input) ?? {};
      } catch {
        // Pass
      }
    }
    return {
      name: toolCall.name ?? "",
      id: toolCall.id ?? "",
      args: json,
      type: "tool_call",
    };
  });
}

export function AssistantMessage({
                                   message,
                                   isLoading,
                                   handleRegenerate,
                                 }: {
  message: Message | undefined;
  isLoading: boolean;
  handleRegenerate: (parentCheckpoint: Checkpoint | null | undefined) => void;
}) {
  const content = message?.content ?? [];
  const contentString = getContentString(content);
  const [hideToolCalls] = useQueryState(
    "hideToolCalls",
    parseAsBoolean.withDefault(false),
  );

  const thread = useStreamContext();
  const meta = message ? thread.getMessagesMetadata(message) : undefined;

  // 优先从消息元数据快照中获取状态，以确保历史消息显示当时的状态
  const values = (meta?.firstSeenState?.values || thread.values || {}) as Record<string, any>;

  const hasNoAIOrToolMessages = !thread.messages.find(
    (m) => m.type === "ai" || m.type === "tool",
  );
  const threadInterrupt = thread.interrupt;

  const parentCheckpoint = meta?.firstSeenState?.parent_checkpoint;
  const anthropicStreamedToolCalls = Array.isArray(content)
    ? parseAnthropicStreamedToolCalls(content)
    : undefined;

  const hasToolCalls =
    message &&
    "tool_calls" in message &&
    message.tool_calls &&
    message.tool_calls.length > 0;
  const toolCallsHaveContents =
    hasToolCalls &&
    message.tool_calls?.some(
      (tc) => tc.args && Object.keys(tc.args).length > 0,
    );
  const hasAnthropicToolCalls = !!anthropicStreamedToolCalls?.length;
  const isToolResult = message?.type === "tool";

  const isLastMessage = thread.messages[thread.messages.length - 1].id === message?.id;

  if (isToolResult && hideToolCalls) {
    return null;
  }

  // Mignon: 尝试获取 state_dictionary_graph，预期是一个包含 key 的数组
  const stateKeys = values.state_dictionary_graph;
  const stateUpdates: Record<string, any> = {};

  // 如果非空且是数组，遍历取出实际值
  if (Array.isArray(stateKeys) && stateKeys.length > 0) {
    stateKeys.forEach((key: string) => {
      if (key in values) {
        stateUpdates[key] = values[key];
      }
    });
  }

  return (
    <div className="flex items-start mr-auto gap-2 group w-full max-w-4xl">
      {isToolResult ? (
        <ToolResult message={message} />
      ) : (
        <div className="flex flex-col gap-2 w-full">
          {/* 显示图片标识/缩略图 (如果是多模态输出) - 只有当 message 存在时才显示 */}
          {message && <ImageAttachments content={content} />}

          {/* 显示 State 更新 (如果是多模态输出) - 只有当 message 存在时才显示，避免 interrupt 占位符渲染 */}
          {message && Object.keys(stateUpdates).length > 0 && <StateAttachments updates={stateUpdates} />}

          {contentString.length > 0 && (
            <div className="py-1">
              <MarkdownText>{contentString}</MarkdownText>
            </div>
          )}

          {!hideToolCalls && (
            <>
              {(hasToolCalls && toolCallsHaveContents && (
                  <ToolCalls toolCalls={message.tool_calls} />
                )) ||
                (hasAnthropicToolCalls && (
                  <ToolCalls toolCalls={anthropicStreamedToolCalls} />
                )) ||
                (hasToolCalls && <ToolCalls toolCalls={message.tool_calls} />)}
            </>
          )}

          {message && <CustomComponent message={message} thread={thread} />}

          {isAgentInboxInterruptSchema(threadInterrupt?.value) &&
            (isLastMessage || hasNoAIOrToolMessages) && (
              <ThreadView interrupt={threadInterrupt.value} />
            )}
          {threadInterrupt?.value &&
          !isAgentInboxInterruptSchema(threadInterrupt.value) &&
          isLastMessage ? (
            <GenericInterruptView interrupt={threadInterrupt.value} />
          ) : null}
          <div
            className={cn(
              "flex gap-2 items-center mr-auto transition-opacity",
              "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
            )}
          >
            <BranchSwitcher
              branch={meta?.branch}
              branchOptions={meta?.branchOptions}
              onSelect={(branch) => thread.setBranch(branch)}
              isLoading={isLoading}
            />
            <CommandBar
              content={contentString}
              isLoading={isLoading}
              isAiMessage={true}
              handleRegenerate={() => handleRegenerate(parentCheckpoint)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function AssistantMessageLoading() {
  return (
    <div className="flex items-start mr-auto gap-2">
      <div className="flex items-center gap-1 rounded-2xl bg-muted px-4 py-2 h-8">
        <div className="w-1.5 h-1.5 rounded-full bg-foreground/50 animate-[pulse_1.5s_ease-in-out_infinite]"></div>
        <div className="w-1.5 h-1.5 rounded-full bg-foreground/50 animate-[pulse_1.5s_ease-in-out_0.5s_infinite]"></div>
        <div className="w-1.5 h-1.5 rounded-full bg-foreground/50 animate-[pulse_1.5s_ease-in-out_1s_infinite]"></div>
      </div>
    </div>
  );
}