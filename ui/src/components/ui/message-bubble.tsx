// Adaptado del "AI Message Bubble" (@elements-): avatar, cursor de streaming y copiar al pasar el ratón.
// Sin logos de proveedores: el asistente es siempre el demonio.
import * as React from "react";
import { Check, Copy, User } from "lucide-react";
import { cn } from "@/lib/utils";

type MessageRole = "user" | "assistant";

interface AiMessageBubbleProps {
  role: MessageRole;
  /** Texto plano: lo que se copia (y lo que se muestra si no hay children). */
  content?: string;
  avatar?: React.ReactNode;
  isStreaming?: boolean;
  /** Pie bajo la burbuja (tiempo, modelo…). */
  footer?: React.ReactNode;
  className?: string;
  bubbleClassName?: string;
  children?: React.ReactNode;
}

export function AiMessageBubble({ role, content = "", avatar, isStreaming = false, footer, className, bubbleClassName, children }: AiMessageBubbleProps) {
  const [copied, setCopied] = React.useState(false);
  const isUser = role === "user";

  const handleCopy = React.useCallback(async () => {
    await navigator.clipboard?.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [content]);

  const defaultAvatar = isUser ? (
    <div className="flex size-8 items-center justify-center rounded-full border border-neutral-800 bg-neutral-900 text-neutral-400">
      <User className="size-3.5" />
    </div>
  ) : (
    <img src="/static/logo.jpg" alt="" className="size-8 rounded-full border border-red-900/60 object-cover shadow-[0_0_12px_rgba(220,38,38,0.25)]" />
  );

  return (
    <div data-slot="ai-message-bubble" role="article" aria-label={isUser ? "Tu mensaje" : "Respuesta de Demon"} className={cn("group flex gap-3", isUser && "flex-row-reverse", className)}>
      <div className="shrink-0 pt-0.5">{avatar ?? defaultAvatar}</div>

      <div className={cn("flex min-w-0 flex-col", isUser ? "items-end" : "items-start")}>
        <div className={cn("relative min-w-0", bubbleClassName)}>
          <div aria-live={isStreaming ? "polite" : undefined}>
            {children ?? <p className="m-0 whitespace-pre-wrap text-sm leading-relaxed">{content}</p>}
            {isStreaming && <span className="ml-0.5 inline-block h-3.5 w-[2px] translate-y-0.5 animate-pulse bg-red-500" />}
          </div>

          {!isStreaming && content && (
            <button
              type="button"
              onClick={handleCopy}
              className={cn(
                "absolute top-1 flex size-6 items-center justify-center rounded-md border border-neutral-800 bg-[#121212] text-neutral-500 opacity-0 transition-opacity hover:text-white focus-visible:opacity-100 group-hover:opacity-100",
                isUser ? "-left-8" : "-right-8",
              )}
            >
              {copied ? <Check className="size-3 text-green-500" /> : <Copy className="size-3" />}
              <span className="sr-only">Copiar mensaje</span>
            </button>
          )}
        </div>
        {footer}
      </div>
    </div>
  );
}

export type { AiMessageBubbleProps, MessageRole };
export default AiMessageBubble;
