import logoUrl from "../assets/logo.png";
import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { describeAiError, setApiKey, testConnection, AiError } from "../services/aiService";

export const WELCOME_SKIPPED_KEY = "cognote_welcome_skipped";
const KEYS_URL = "https://console.groq.com/keys";

interface WelcomeModalProps {
  isOpen: boolean;
  /** Anahtar kaydedildi (doğrulanmış ya da en azından kaydedilmiş) */
  onDone: (message: { kind: "success" | "info"; text: string }) => void;
  /** Kullanıcı "şimdilik geç" dedi */
  onSkip: () => void;
}

/** İlk açılışta: neden Groq anahtarı gerektiğini, nasıl alınacağını anlatır ve anahtarı ister. */
export function WelcomeModal({ isOpen, onDone, onSkip }: WelcomeModalProps) {
  const [keyInput, setKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!isOpen) return null;

  const openKeysPage = () => {
    void openUrl(KEYS_URL).catch(() => {
      setError(`Tarayıcı açılamadı. Şu adresi elle açın: ${KEYS_URL}`);
    });
  };

  const handleSubmit = async () => {
    const key = keyInput.trim();
    if (!key) {
      setError("Önce anahtarı yukarıdaki kutuya yapıştırın.");
      return;
    }
    setBusy(true);
    setError("");
    await setApiKey(key);
    try {
      await testConnection();
      onDone({ kind: "success", text: "Groq bağlantısı hazır. Yapay zeka özellikleri artık açık." });
    } catch (e) {
      if (e instanceof AiError && e.kind === "auth") {
        // Yanlış anahtarı saklamayalım
        await setApiKey("");
        setError(describeAiError(e));
      } else {
        // İnternet yok / limit gibi geçici durumlarda anahtar büyük olasılıkla doğrudur; kaydedip devam et
        onDone({
          kind: "info",
          text: `Anahtar kaydedildi ancak şu an doğrulanamadı: ${describeAiError(e)}`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-dialog welcome-dialog" role="dialog" aria-label="CogNote'a hoş geldiniz">
        <div className="welcome-head">
          <img src={logoUrl} alt="" className="welcome-logo" />
          <h3>CogNote'a hoş geldiniz</h3>
          <p>
            Soru notlarındaki yapay zeka özetleri ve hatırlatmalardaki akıllı alarm kurma, ücretsiz bir{" "}
            <strong>Groq API anahtarı</strong> ile çalışır. Anahtar olmadan da not alabilirsiniz, ama yapay zeka
            özellikleri kapalı kalır.
          </p>
        </div>

        <div className="welcome-steps-title">Anahtarı nasıl alırım?</div>
        <ol className="welcome-steps">
          <li>
            Aşağıdaki düğmeyle Groq'un anahtar sayfasını açın:{" "}
            <button className="link-btn welcome-link" onClick={openKeysPage}>
              console.groq.com/keys ↗
            </button>
          </li>
          <li>Hesabınızla giriş yapın. Hesabınız yoksa sayfa kayıt olmanızı isteyecektir; ücretsiz planla başlayabilirsiniz.</li>
          <li>Anahtarlar sayfasında yeni bir anahtar oluşturun (örneğin adı "CogNote" olsun).</li>
          <li>
            Oluşan anahtarı kopyalayın. <code>gsk_</code> ile başlar. Sayfayı kapatmadan kopyalayın; anahtarı daha sonra
            tekrar görüntüleyemeyebilirsiniz.
          </li>
          <li>Anahtarı aşağıdaki kutuya yapıştırıp <strong>Doğrula ve Başla</strong>'ya basın.</li>
        </ol>

        <div className="welcome-input-row">
          <input
            className="text-input"
            type={showKey ? "text" : "password"}
            placeholder="gsk_..."
            value={keyInput}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setKeyInput(e.target.value);
              setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !busy) void handleSubmit();
            }}
          />
          <button className="btn-cancel" onClick={() => setShowKey((v) => !v)} type="button">
            {showKey ? "Gizle" : "Göster"}
          </button>
        </div>

        {error && <div className="card-error welcome-error">{error}</div>}

        <div className="settings-help welcome-privacy">
          Anahtar yalnızca bu bilgisayarda saklanır. Yapay zekaya sadece "Çözümle" ya da alarm kurma dediğiniz notların metni gönderilir. Daha sonra{" "}
          <em>Ayarlar → Yapay Zeka (Groq) Ayarları</em> bölümünden değiştirebilirsiniz.
        </div>

        <div className="modal-actions welcome-actions">
          <button className="btn-cancel" onClick={onSkip} disabled={busy}>
            Şimdilik geç
          </button>
          <button className="btn-primary" onClick={() => void handleSubmit()} disabled={busy || !keyInput.trim()}>
            {busy ? "Doğrulanıyor..." : "Doğrula ve Başla"}
          </button>
        </div>
      </div>
    </div>
  );
}
