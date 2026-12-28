export interface ConfirmAction {
  label: string;
  onClick: () => void;
  variant?: "danger" | "primary" | "plain";
}

export interface ConfirmState {
  title: string;
  message: string;
  actions: ConfirmAction[];
  /** Kapat düğmesinin yazısı (varsayılan "Vazgeç") */
  closeLabel?: string;
}

interface ConfirmModalProps {
  state: ConfirmState | null;
  onClose: () => void;
}

/** Tek tip onay penceresi: silme, içe aktarma seçimi, çıkış uyarısı için */
export function ConfirmModal({ state, onClose }: ConfirmModalProps) {
  if (!state) return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog" style={{ width: "min(420px, 92vw)" }} onClick={(e) => e.stopPropagation()}>
        <h4>{state.title}</h4>
        <p>{state.message}</p>
        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>
            {state.closeLabel ?? "Vazgeç"}
          </button>
          {state.actions.map((a) => (
            <button
              key={a.label}
              className={a.variant === "danger" ? "btn-danger" : "btn-primary"}
              onClick={() => {
                onClose();
                a.onClick();
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
