import React, { useState, useEffect } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  MODEL_OPTIONS,
  describeAiError,
  getApiKey,
  isKeyStoredSecurely,
  getPreferredModel,
  setApiKey,
  setPreferredModel,
  testConnection,
} from "../services/aiService";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TestState = { kind: "idle" } | { kind: "testing" } | { kind: "ok"; message: string } | { kind: "error"; message: string };

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const [keyInput, setKeyInput] = useState("");
  const [model, setModel] = useState(getPreferredModel());
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [test, setTest] = useState<TestState>({ kind: "idle" });

  useEffect(() => {
    if (isOpen) {
      setKeyInput(getApiKey());
      setModel(getPreferredModel());
      setSavedSuccess(false);
      setTest({ kind: "idle" });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const persist = async () => {
    await setApiKey(keyInput);
    setPreferredModel(model);
  };

  const handleSave = async () => {
    await persist();
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 800);
  };

  const handleTest = async () => {
    await persist(); // test, ekrandaki değerlerle yapılsın
    setTest({ kind: "testing" });
    try {
      const result = await testConnection();
      setTest({
        kind: "ok",
        message: result.preferredAvailable
          ? "Bağlantı başarılı. Seçili model kullanılabilir."
          : "Anahtar geçerli, ancak seçili model hesabınızda görünmüyor. Uygulama otomatik olarak yedek modele geçer.",
      });
    } catch (e) {
      setTest({ kind: "error", message: describeAiError(e) });
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog" style={{ maxWidth: "480px", width: "92%" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h4>⚙️ Yapay Zeka Ayarları</h4>
          <button className="modal-close-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>

        <div className="settings-field">
          <label>Groq API Anahtarı</label>
          <input
            type="password"
            className="text-input"
            value={keyInput}
            onChange={(e) => {
              setKeyInput(e.target.value);
              setTest({ kind: "idle" });
            }}
            placeholder="gsk_..."
            autoComplete="off"
          />
          <span className="settings-help">
            Ücretsiz anahtarı{" "}
            <a
              href="#groq"
              onClick={(e) => {
                e.preventDefault();
                void openUrl("https://console.groq.com/keys");
              }}
            >
              console.groq.com/keys
            </a>{" "}
            adresinden alabilirsiniz. {isKeyStoredSecurely()
              ? "Anahtar Windows Kimlik Bilgisi Yöneticisi'nde (güvenli depo) saklanır; düz dosyada tutulmaz. 🔒"
              : "Güvenli depoya ulaşılamadı; anahtar bu bilgisayarın yerel hafızasında saklanıyor."}
          </span>
        </div>

        <div className="settings-field">
          <label>Model</label>
          <select className="text-input" value={model} onChange={(e) => setModel(e.target.value)}>
            {MODEL_OPTIONS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <span className="settings-help">
            Limit dolarsa ya da model yanıt vermezse listedeki diğer modellere otomatik geçilir.
          </span>
        </div>

        {test.kind !== "idle" && (
          <div className={`settings-test settings-test-${test.kind}`}>
            {test.kind === "testing" ? "Bağlantı sınanıyor..." : test.message}
          </div>
        )}

        <div className="modal-actions" style={{ alignItems: "center" }}>
          {savedSuccess && <span className="saved-note">Kaydedildi ✓</span>}
          <button className="btn-cancel" onClick={handleTest} disabled={!keyInput.trim() || test.kind === "testing"}>
            Bağlantıyı Test Et
          </button>
          <button className="btn-cancel" onClick={onClose}>
            İptal
          </button>
          <button onClick={handleSave} className="btn-primary">
            Kaydet
          </button>
        </div>
      </div>
    </div>
  );
};
