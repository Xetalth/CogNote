import { useCallback, useRef, useState } from "react";

export type ToastKind = "success" | "error" | "info";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  /** İsteğe bağlı eylem düğmesi (ör. "Geri al") */
  action?: { label: string; onClick: () => void };
}

export type Notify = (kind: ToastKind, message: string, durationMs?: number, action?: Toast["action"]) => void;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify: Notify = useCallback(
    (kind, message, durationMs, action) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-3), { id, kind, message, action }]);
      setTimeout(() => dismiss(id), durationMs ?? (action ? 7000 : kind === "error" ? 6500 : 3500));
    },
    [dismiss],
  );

  return { toasts, notify, dismiss };
}
