import { useStreamContext } from "@/providers/Stream";
import { Message } from "@langchain/langgraph-sdk";
import { useState } from "react";
import { getContentString } from "../utils";
import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import { BranchSwitcher, CommandBar } from "./shared";
import { FileImage, Database } from "lucide-react";

function EditableContent({
                           value,
                           setValue,
                           onSubmit,
                         }: {
  value: string;
  setValue: React.Dispatch<React.SetStateAction<string>>;
  onSubmit: () => void;
}) {
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      onSubmit();
    }
  };

  return (
    <Textarea
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={handleKeyDown}
      className="focus-visible:ring-0"
    />
  );
}

// 辅助组件：显示图片标识和缩略图
function ImageAttachments({ content }: { content: Message["content"] }) {
  if (!Array.isArray(content)) return null;

  const images = content.filter(
    (c) => c.type === "image_url" ,
  );

  if (images.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 mb-2 justify-end">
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
            className="flex flex-col items-end gap-1 bg-white/50 p-2 rounded-lg border border-gray-200"
          >
            <div className="flex items-center gap-1 text-xs text-gray-500 font-medium">
              <FileImage className="w-3 h-3" />
              <span>图片附件</span>
            </div>
            {url && (
              <img
                src={url}
                alt="attachment"
                className="max-h-32 max-w-[200px] rounded-md object-contain bg-black/5"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// 新增组件：显示 State 更新
function StateAttachments({ updates }: { updates: Record<string, any> }) {
  if (!updates || Object.keys(updates).length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 mb-2 justify-end">
      <div className="flex flex-col gap-1 items-end">
        {Object.entries(updates).map(([key, value], idx) => (
          <div
            key={idx}
            className="flex items-center gap-2 bg-blue-50/80 p-2 rounded-md border border-blue-100 text-xs shadow-sm"
          >
            <Database className="w-3 h-3 text-blue-600" />
            <span className="font-semibold text-blue-800">{key}:</span>
            <span className="font-mono text-gray-700 bg-white/50 px-1 rounded truncate max-w-[150px]">
              {typeof value === 'object' ? JSON.stringify(value) : String(value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HumanMessage({
                               message,
                               isLoading,
                             }: {
  message: Message;
  isLoading: boolean;
}) {
  const thread = useStreamContext();
  const meta = thread.getMessagesMetadata(message);
  const parentCheckpoint = meta?.firstSeenState?.parent_checkpoint;

  // 优先从消息元数据快照中获取状态，以确保历史消息显示当时的状态
  const values = (meta?.firstSeenState?.values || thread.values || {}) as Record<string, any>;

  const [isEditing, setIsEditing] = useState(false);
  const contentString = getContentString(message.content);
  const [value, setValue] = useState(contentString);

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

  const handleSubmitEdit = () => {
    setIsEditing(false);

    const newMessage: Message = {
      type: "human",
      content: value,
      id: message.id,
    };

    const payload: Record<string, any> = {
      messages: [newMessage],
      ...stateUpdates, // 编辑时也带上原来的状态
    };

    // 如果有状态，确保 state_dictionary_graph 字段也带上
    if (Object.keys(stateUpdates).length > 0) {
      payload.state_dictionary_graph = Object.keys(stateUpdates);
    }

    thread.submit(
      payload,
      {
        checkpoint: parentCheckpoint,
        streamMode: ["values"],
        // optimisticValues: (prev) => {
        //   if (!prev) return prev;
        //
        //   const prevValues = prev as Record<string, any>;
        //
        //   const optimisticUpdates = { ...stateUpdates };
        //   if (Object.keys(stateUpdates).length > 0) {
        //     optimisticUpdates.state_dictionary_graph = Object.keys(stateUpdates);
        //   }
        //
        //   return {
        //     ...prevValues,
        //     messages: [...(prevValues.messages ?? []), newMessage],
        //     ...optimisticUpdates
        //   };
        // },
      },
    );
  };

  return (
    <div
      className={cn(
        "flex items-center ml-auto gap-2 group",
        isEditing && "w-full max-w-xl",
      )}
    >
      <div className={cn("flex flex-col gap-2", isEditing && "w-full")}>
        {/* 显示图片附件 */}
        {!isEditing && <ImageAttachments content={message.content} />}

        {/* 显示 State 更新附件 */}
        {!isEditing && Object.keys(stateUpdates).length > 0 && <StateAttachments updates={stateUpdates} />}

        {isEditing ? (
          <EditableContent
            value={value}
            setValue={setValue}
            onSubmit={handleSubmitEdit}
          />
        ) : (
          <p className="px-4 py-2 rounded-3xl bg-muted w-fit ml-auto whitespace-pre-wrap">
            {contentString}
          </p>
        )}

        <div
          className={cn(
            "flex gap-2 items-center ml-auto transition-opacity",
            "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
            isEditing && "opacity-100",
          )}
        >
          <BranchSwitcher
            branch={meta?.branch}
            branchOptions={meta?.branchOptions}
            onSelect={(branch) => thread.setBranch(branch)}
            isLoading={isLoading}
          />
          <CommandBar
            isLoading={isLoading}
            content={contentString}
            isEditing={isEditing}
            setIsEditing={(c) => {
              if (c) {
                setValue(contentString);
              }
              setIsEditing(c);
            }}
            handleSubmitEdit={handleSubmitEdit}
            isHumanMessage={true}
          />
        </div>
      </div>
    </div>
  );
}